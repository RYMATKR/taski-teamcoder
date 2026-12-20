/**
 * Fork feature: writes a thread out as Markdown, either to download or as the project's
 * `.ai/HANDOFF.md`, so the work can continue in an agent outside T3.
 */
import {
  type OrchestrationV2TurnItem,
  ThreadExportError,
  type ThreadId,
  type ThreadHandoffWritten,
  type ThreadMarkdownExport,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ProjectService from "./ProjectService.ts";

const MAX_TOOL_OUTPUT_CHARS = 2000;

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}\n…`;
}

/** A fence longer than any backtick run in the text, so the text cannot close it. */
function fenced(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}\n${text}\n${fence}`;
}

export interface ThreadMarkdownInput {
  readonly title: string;
  readonly projectTitle: string;
  readonly workspace: string;
  readonly agent: string;
  readonly exportedAt: string;
  readonly items: ReadonlyArray<OrchestrationV2TurnItem>;
}

/** The thread as Markdown: header, conversation, changed files, then unfinished steps. */
export function threadMarkdown(input: ThreadMarkdownInput): string {
  const lines: Array<string> = [
    `# ${input.title}`,
    "",
    `- Project: ${input.projectTitle} (\`${input.workspace}\`)`,
    `- Agent: ${input.agent}`,
    `- Exported: ${input.exportedAt}`,
    "",
    "## Conversation",
    "",
  ];
  const changedFiles = new Map<string, { additions: number; deletions: number }>();
  let latestTodo: Extract<OrchestrationV2TurnItem, { type: "todo_list" }> | undefined;
  let latestPlan: string | undefined;
  for (const item of input.items) {
    switch (item.type) {
      case "user_message":
        lines.push("### User", "", item.text.trim(), "");
        break;
      case "assistant_message":
        if (item.text.trim() !== "") lines.push("### Agent", "", item.text.trim(), "");
        break;
      case "command_execution": {
        lines.push(
          `<details><summary>Ran: ${item.input.split("\n")[0]?.slice(0, 120)}</summary>`,
          "",
        );
        lines.push(fenced(item.input));
        if (item.output !== undefined && item.output.trim() !== "") {
          lines.push("", fenced(clip(item.output.trim(), MAX_TOOL_OUTPUT_CHARS)));
        }
        lines.push("", "</details>", "");
        break;
      }
      case "file_change": {
        const current = changedFiles.get(item.fileName) ?? { additions: 0, deletions: 0 };
        changedFiles.set(item.fileName, {
          additions: current.additions + (item.additions ?? 0),
          deletions: current.deletions + (item.deletions ?? 0),
        });
        break;
      }
      case "todo_list":
        latestTodo = item;
        break;
      case "proposed_plan":
        latestPlan = item.markdown;
        break;
      default:
        break;
    }
  }
  if (changedFiles.size > 0) {
    lines.push("## Changed files", "");
    for (const [fileName, { additions, deletions }] of changedFiles) {
      lines.push(`- \`${fileName}\` (+${additions} −${deletions})`);
    }
    lines.push("");
  }
  const unfinished = latestTodo?.steps.filter((step) => step.status !== "completed") ?? [];
  if (unfinished.length > 0) {
    lines.push("## Unfinished steps", "");
    for (const step of unfinished) lines.push(`- [ ] ${step.text}`);
    lines.push("");
  }
  if (latestPlan !== undefined && latestPlan.trim() !== "") {
    lines.push("## Latest plan", "", latestPlan.trim(), "");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

function fileNameFor(title: string): string {
  const safe = title
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return `${safe === "" ? "thread" : safe}.md`;
}

export class ThreadExportService extends Context.Service<
  ThreadExportService,
  {
    readonly markdown: (
      threadId: ThreadId,
    ) => Effect.Effect<ThreadMarkdownExport, ThreadExportError>;
    readonly writeHandoff: (
      threadId: ThreadId,
    ) => Effect.Effect<ThreadHandoffWritten, ThreadExportError>;
  }
>()("t3/project/ThreadExportService") {}

const make = Effect.gen(function* () {
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const projects = yield* ProjectService.ProjectService;
  const providerRegistry = yield* ProviderRegistry.ProviderRegistry;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const render = Effect.fn("ThreadExportService.render")(function* (threadId: ThreadId) {
    const { thread, turnItems } = yield* orchestrator.getThreadRecords(threadId, ["turnItems"]);
    const project = yield* projects.getById(thread.projectId);
    const workspaceRoot = Option.match(project, {
      onNone: () => "",
      onSome: (value) => value.workspaceRoot,
    });
    const workspace = thread.worktreePath ?? workspaceRoot;
    const provider = (yield* providerRegistry.getProviders).find(
      (candidate) => candidate.instanceId === thread.modelSelection.instanceId,
    );
    const markdown = threadMarkdown({
      title: thread.title,
      projectTitle: Option.match(project, { onNone: () => "", onSome: (value) => value.title }),
      workspace,
      agent: `${provider?.displayName ?? thread.modelSelection.instanceId} / ${thread.modelSelection.model}`,
      exportedAt: DateTime.formatIso(yield* DateTime.now),
      items: turnItems,
    });
    return { thread, workspace, markdown };
  });

  const failWith = (message: string) => (cause: unknown) =>
    Effect.logWarning("thread-export.failed", { message, cause }).pipe(
      Effect.andThen(Effect.fail(new ThreadExportError({ message }))),
    );

  return ThreadExportService.of({
    markdown: Effect.fn("ThreadExportService.markdown")(
      function* (threadId: ThreadId) {
        const { thread, markdown } = yield* render(threadId);
        return { fileName: fileNameFor(thread.title), markdown };
      },
      Effect.catchCause(failWith("Could not export this thread.")),
    ),
    writeHandoff: Effect.fn("ThreadExportService.writeHandoff")(
      function* (threadId: ThreadId) {
        const { workspace, markdown } = yield* render(threadId);
        if (workspace === "") {
          return yield* new ThreadExportError({ message: "This thread has no project folder." });
        }
        const directory = path.join(workspace, ".ai");
        const filePath = path.join(directory, "HANDOFF.md");
        yield* fs.makeDirectory(directory, { recursive: true });
        yield* fs.writeFileString(filePath, markdown);
        return { path: filePath };
      },
      Effect.catchCause(failWith("Could not write the handoff file.")),
    ),
  });
});

export const layer = Layer.effect(ThreadExportService, make);
