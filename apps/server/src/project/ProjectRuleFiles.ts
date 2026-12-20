/**
 * Fork feature: creates the project's shared rule files. Files the user wrote are never
 * rewritten; only the block between the taski markers in `AGENTS.md` belongs to this app.
 */
import {
  type AgentTeamSettings,
  type OrchestratorMcpTaskRole,
  type ProjectId,
  type ProjectRuleFile,
  ProjectRuleFilesError,
  type ProjectRuleFilesStatus,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import * as ProjectService from "./ProjectService.ts";

const MANAGED_BEGIN = "<!-- taski:begin -->";
const MANAGED_END = "<!-- taski:end -->";
const CLAUDE_LINK = "@AGENTS.md";
const isRuleFilesError = Schema.is(ProjectRuleFilesError);

// The files are for agents working for this fork's Japanese-speaking user, so they are in Japanese.
const ROLE_LABELS: Record<OrchestratorMcpTaskRole, string> = {
  implementation: "実装",
  research: "調査",
  review: "レビュー",
  design: "設計",
  test: "テスト",
  general: "その他",
};

export interface ManagedBlockInput {
  readonly team: AgentTeamSettings;
  readonly agentName: (instanceId: string) => string;
}

/** The part of `AGENTS.md` this app owns, markers included. */
export function managedBlock({ team, agentName }: ManagedBlockInput): string {
  const roles = team.assignments.filter((assignment) => assignment.agents.length > 0);
  const lines = [
    MANAGED_BEGIN,
    "<!-- ここは Taski TeamCoder が設定から書き換えます。自分のルールはこのブロックの外に書いてください。 -->",
    "",
    "## 言語",
    "",
    "- ユーザーへの返答・説明・進捗報告は日本語で書く。",
    "",
    "## 引き継ぎ",
    "",
    "- 作業を始めるとき、`.ai/HANDOFF.md` があれば最初に読み、その続きから進める。",
    "- 作業を終える前や利用上限が近いときは、`.ai/HANDOFF.md` に「やったこと・残っていること・次の一歩」を書く。",
    "",
    "## チームの役割",
    "",
    ...(roles.length === 0
      ? ["- まだ決まっていません（Taski TeamCoder の設定 → チーム）。"]
      : roles.map(
          (assignment) =>
            `- ${ROLE_LABELS[assignment.role]}: ${assignment.agents
              .map((agent) => `${agentName(agent.instanceId)} / ${agent.model}`)
              .join(" → ")}`,
        )),
  ];
  const rules = team.rules.trim();
  if (rules !== "") lines.push("", "## チームのルール", "", rules);
  lines.push(MANAGED_END);
  return lines.join("\n");
}

export function newAgentsFile(block: string): string {
  return [
    "# エージェント向けルール",
    "",
    block,
    "",
    "## このプロジェクトのルール",
    "",
    "<!-- このプロジェクト固有のルールをここに書いてください。 -->",
    "",
  ].join("\n");
}

/** Replaces the managed block, keeping the file's own line endings; undefined without markers. */
export function replaceManagedBlock(content: string, block: string): string | undefined {
  const begin = content.indexOf(MANAGED_BEGIN);
  const end = content.indexOf(MANAGED_END, begin);
  if (begin === -1 || end === -1) return undefined;
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  return (
    content.slice(0, begin) + block.replaceAll("\n", eol) + content.slice(end + MANAGED_END.length)
  );
}

export function agentsState(content: string | undefined): ProjectRuleFilesStatus["agents"] {
  if (content === undefined) return "missing";
  return replaceManagedBlock(content, "") === undefined ? "custom" : "managed";
}

export function claudeState(content: string | undefined): ProjectRuleFilesStatus["claude"] {
  if (content === undefined) return "missing";
  return /^@AGENTS\.md[ \t]*$/m.test(content) ? "linked" : "custom";
}

/** Puts the link first, leaving everything the user wrote below it untouched. */
export function linkClaudeFile(content: string): string {
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  return `${CLAUDE_LINK}${eol}${eol}${content}`;
}

export class ProjectRuleFiles extends Context.Service<
  ProjectRuleFiles,
  {
    readonly status: (
      projectId: ProjectId,
    ) => Effect.Effect<ProjectRuleFilesStatus, ProjectRuleFilesError>;
    readonly write: (
      projectId: ProjectId,
      file: ProjectRuleFile,
    ) => Effect.Effect<ProjectRuleFilesStatus, ProjectRuleFilesError>;
  }
>()("t3/project/ProjectRuleFiles") {}

const make = Effect.gen(function* () {
  const projects = yield* ProjectService.ProjectService;
  const settingsService = yield* ServerSettingsService;
  const providerRegistry = yield* ProviderRegistry.ProviderRegistry;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const readIfPresent = (filePath: string) =>
    fs
      .exists(filePath)
      .pipe(Effect.flatMap((exists) => (exists ? fs.readFileString(filePath) : Effect.undefined)));

  const read = Effect.fn("ProjectRuleFiles.read")(function* (projectId: ProjectId) {
    const project = yield* projects.getById(projectId);
    if (Option.isNone(project)) {
      return yield* new ProjectRuleFilesError({ message: "This project was not found." });
    }
    const workspace = project.value.workspaceRoot;
    const agentsPath = path.join(workspace, "AGENTS.md");
    const claudePath = path.join(workspace, "CLAUDE.md");
    return {
      workspace,
      agentsPath,
      claudePath,
      agents: yield* readIfPresent(agentsPath),
      claude: yield* readIfPresent(claudePath),
    };
  });

  const toStatus = (files: {
    readonly workspace: string;
    readonly agents: string | undefined;
    readonly claude: string | undefined;
  }): ProjectRuleFilesStatus => ({
    workspace: files.workspace,
    agents: agentsState(files.agents),
    claude: claudeState(files.claude),
  });

  const currentBlock = Effect.gen(function* () {
    const settings = yield* settingsService.getSettings;
    const providers = yield* providerRegistry.getProviders;
    return managedBlock({
      team: settings.agentTeam,
      agentName: (instanceId) =>
        providers.find((provider) => provider.instanceId === instanceId)?.displayName ?? instanceId,
    });
  });

  const failWith = (message: string) => (error: unknown) =>
    isRuleFilesError(error)
      ? Effect.fail(error)
      : Effect.logWarning("project-rule-files.failed", { message, error }).pipe(
          Effect.andThen(Effect.fail(new ProjectRuleFilesError({ message }))),
        );

  return ProjectRuleFiles.of({
    status: Effect.fn("ProjectRuleFiles.status")(
      function* (projectId: ProjectId) {
        return toStatus(yield* read(projectId));
      },
      Effect.catch(failWith("Could not read the rule files.")),
    ),
    write: Effect.fn("ProjectRuleFiles.write")(
      function* (projectId: ProjectId, file: ProjectRuleFile) {
        const files = yield* read(projectId);
        if (file === "agents") {
          const block = yield* currentBlock;
          const next =
            files.agents === undefined
              ? newAgentsFile(block)
              : replaceManagedBlock(files.agents, block);
          if (next !== undefined && next !== files.agents) {
            yield* fs.writeFileString(files.agentsPath, next);
          }
          return toStatus({ ...files, agents: next ?? files.agents });
        }
        const state = claudeState(files.claude);
        if (state === "linked") return toStatus(files);
        const next = files.claude === undefined ? `${CLAUDE_LINK}\n` : linkClaudeFile(files.claude);
        yield* fs.writeFileString(files.claudePath, next);
        return toStatus({ ...files, claude: next });
      },
      Effect.catch(failWith("Could not write the rule file.")),
    ),
  });
});

export const layer = Layer.effect(ProjectRuleFiles, make);
