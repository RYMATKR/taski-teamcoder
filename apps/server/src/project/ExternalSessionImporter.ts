/**
 * Fork feature: imports OpenCode (its CLI's session export) and Antigravity (`agy acp` replay of
 * the user's own profile) conversations. T3 runs agy in a separate profile, so Antigravity
 * threads continue with the history as context, not in the original session.
 */
import {
  CommandId,
  type ProjectId,
  ProviderDriverKind,
  type ProviderInstanceId,
  ThreadId,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { normalizeProjectPathForComparison } from "@t3tools/shared/path";
import { resolveSpawnCommand } from "@t3tools/shared/shell";
import * as EffectAcpClient from "effect-acp/client";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import { OpenCodeSettings } from "@t3tools/provider-opencode/settings";
import * as OpenCodeRuntime from "@t3tools/provider-opencode/server/OpenCodeRuntime";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import type { ImportedHistoryMessage } from "../orchestration-v2/importedHistory.ts";
import * as ThreadLaunchService from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import { importedThreadId } from "../provider/AcpRegistrySessions.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerRuntimeStartup from "../serverRuntimeStartup.ts";
import * as ServerSettings from "../serverSettings.ts";
import { ServerConfig } from "../config.ts";
import * as AgentSessionImporter from "./AgentSessionImporter.ts";
import * as ProjectService from "./ProjectService.ts";

const OPENCODE = ProviderDriverKind.make("opencode");
const ANTIGRAVITY = ProviderDriverKind.make("antigravity");
const ImportedStore = Schema.fromJsonString(
  Schema.Struct({ antigravity: Schema.Record(Schema.String, Schema.String) }),
);
const decodeImportedStore = Schema.decodeUnknownOption(ImportedStore);
const encodeImportedStore = Schema.encodeEffect(ImportedStore);
const MAX_OPENCODE_SESSIONS = 1000;
const MAX_LIGHT_MESSAGES = 200;
const MAX_TOOL_OUTPUT_CHARS = 8000;

const OpenCodeSessionSummary = Schema.Struct({
  id: Schema.String,
  title: Schema.optional(Schema.String),
  updated: Schema.optional(Schema.Number),
  created: Schema.optional(Schema.Number),
});
const decodeSessionList = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Array(OpenCodeSessionSummary)),
);

const OpenCodePart = Schema.Struct({
  type: Schema.optional(Schema.String),
  text: Schema.optional(Schema.String),
  name: Schema.optional(Schema.String),
  state: Schema.optional(
    Schema.Struct({
      status: Schema.optional(Schema.String),
      input: Schema.optional(Schema.Unknown),
      output: Schema.optional(Schema.Unknown),
      error: Schema.optional(Schema.Unknown),
    }),
  ),
});
const OpenCodeExport = Schema.Struct({
  messages: Schema.Array(
    Schema.Struct({
      type: Schema.optional(Schema.String),
      text: Schema.optional(Schema.String),
      time: Schema.optional(Schema.Struct({ created: Schema.optional(Schema.Number) })),
      content: Schema.optional(Schema.Array(OpenCodePart)),
    }),
  ),
});
const decodeExport = Schema.decodeUnknownOption(Schema.fromJsonString(OpenCodeExport));
const decodeOpenCodeSettings = Schema.decodeUnknownOption(OpenCodeSettings);

function valueText(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return "";
  }
}

function clip(text: string): string {
  if (text.length <= MAX_TOOL_OUTPUT_CHARS) return text;
  const half = MAX_TOOL_OUTPUT_CHARS / 2;
  return `${text.slice(0, half)}\n…\n${text.slice(-half)}`;
}

function describeTool(name: string, input: unknown): string {
  const fields =
    input !== null && typeof input === "object" ? (input as Record<string, unknown>) : {};
  if (typeof fields.command === "string") return fields.command;
  const target = fields.filePath ?? fields.file_path ?? fields.path ?? fields.pattern ?? fields.url;
  if (typeof target === "string") return `${name}: ${target}`;
  const text = valueText(input);
  return text === "" || text === "{}" ? name : `${name}: ${text.slice(0, 500)}`;
}

/** The conversation an OpenCode export holds, in the shape the importer writes. */
export function openCodeHistory(
  contents: string,
  mode: "light" | "complete",
): ReadonlyArray<ImportedHistoryMessage> | null {
  const exported = decodeExport(contents);
  if (Option.isNone(exported)) return null;
  const history: Array<ImportedHistoryMessage> = [];
  for (const message of exported.value.messages) {
    const createdAt = DateTime.formatIso(DateTime.makeUnsafe(message.time?.created ?? 0));
    if (message.type === "user") {
      const text = message.text?.trim() ?? "";
      if (text !== "") history.push({ role: "user", text, createdAt });
      continue;
    }
    for (const part of message.content ?? []) {
      if (part.type === "text" && part.text?.trim()) {
        history.push({ role: "assistant", text: part.text.trim(), createdAt });
      } else if (mode === "complete" && part.type === "reasoning" && part.text?.trim()) {
        history.push({ role: "reasoning", text: part.text.trim(), createdAt });
      } else if (mode === "complete" && part.type === "tool" && part.name) {
        const output = valueText(part.state?.output ?? part.state?.error);
        history.push({
          role: "tool",
          text: describeTool(part.name, part.state?.input),
          ...(output === "" ? {} : { output: clip(output) }),
          createdAt,
        });
      }
    }
  }
  return finishHistory(history, mode);
}

/** Light keeps the first request and the latest messages, like the upstream import. */
function finishHistory(
  history: ReadonlyArray<ImportedHistoryMessage>,
  mode: "light" | "complete",
): ReadonlyArray<ImportedHistoryMessage> {
  if (mode === "complete") return history;
  const conversation = history.filter(
    (entry) => entry.role !== "tool" && entry.role !== "reasoning",
  );
  return conversation.length <= MAX_LIGHT_MESSAGES
    ? conversation
    : [conversation[0]!, ...conversation.slice(-(MAX_LIGHT_MESSAGES - 1))];
}

const ReplayUpdate = Schema.Struct({
  sessionUpdate: Schema.String,
  content: Schema.optional(Schema.Unknown),
  title: Schema.optional(Schema.NullOr(Schema.String)),
  rawInput: Schema.optional(Schema.Unknown),
  rawOutput: Schema.optional(Schema.Unknown),
  toolCallId: Schema.optional(Schema.String),
});
const decodeReplayUpdate = Schema.decodeUnknownOption(ReplayUpdate);

/** Text of an ACP content block, or of a tool call's content list. */
function acpContentText(content: unknown): string {
  if (content === undefined || content === null) return "";
  if (Array.isArray(content)) return content.map(acpContentText).filter(Boolean).join("\n");
  if (typeof content !== "object") return "";
  const block = content as Record<string, unknown>;
  if (typeof block.text === "string") return block.text;
  return acpContentText(block.content);
}

const REPLAY_ROLES: Record<string, "user" | "assistant" | "reasoning"> = {
  user_message: "user",
  user_message_chunk: "user",
  agent_message: "assistant",
  agent_message_chunk: "assistant",
  agent_thought: "reasoning",
  agent_thought_chunk: "reasoning",
};

/**
 * The conversation an ACP `session/load` replays. Replayed chunks carry no times, so every
 * entry takes the session's last update time; their order is the conversation's order.
 */
export function antigravityHistory(
  updates: ReadonlyArray<unknown>,
  mode: "light" | "complete",
  createdAt: string,
): ReadonlyArray<ImportedHistoryMessage> {
  const history: Array<ImportedHistoryMessage> = [];
  const tools = new Map<string, number>();
  let previousKind: string | undefined;
  for (const raw of updates) {
    const decoded = decodeReplayUpdate(raw);
    if (Option.isNone(decoded)) continue;
    const update = decoded.value;
    const role = REPLAY_ROLES[update.sessionUpdate];
    if (role !== undefined) {
      const text = acpContentText(update.content);
      const last = history.at(-1);
      // Consecutive chunks of one kind are one message.
      if (last !== undefined && last.role === role && previousKind === update.sessionUpdate) {
        history[history.length - 1] = { ...last, text: last.text + text };
      } else if (text !== "") {
        history.push({ role, text, createdAt });
      }
      previousKind = update.sessionUpdate;
      continue;
    }
    previousKind = undefined;
    if (update.sessionUpdate !== "tool_call" && update.sessionUpdate !== "tool_call_update") {
      continue;
    }
    const output = valueText(update.rawOutput) || acpContentText(update.content);
    const known = update.toolCallId === undefined ? undefined : tools.get(update.toolCallId);
    if (known !== undefined) {
      const tool = history[known]!;
      history[known] = {
        ...tool,
        ...(update.title ? { text: update.title } : {}),
        ...(output === "" ? {} : { output: clip(output) }),
      };
      continue;
    }
    if (update.toolCallId !== undefined) tools.set(update.toolCallId, history.length);
    history.push({
      role: "tool",
      text: update.title || describeTool("tool", update.rawInput),
      ...(output === "" ? {} : { output: clip(output) }),
      createdAt,
    });
  }
  return finishHistory(
    history.map((entry) => (entry.role === "tool" ? entry : { ...entry, text: entry.text.trim() })),
    mode,
  ).filter((entry) => entry.text !== "");
}

/** ACP reports a Windows cwd as `/c%3A/Users/...`; turn it back into a path. */
export function acpSessionPath(cwd: string): string {
  let decoded = cwd;
  try {
    decoded = decodeURIComponent(cwd);
  } catch {}
  return /^\/[A-Za-z]:/.test(decoded) ? decoded.slice(1) : decoded;
}

export class ExternalSessionImporter extends Context.Service<
  ExternalSessionImporter,
  {
    /** Imports the project's conversations from other agents; failures skip that agent. */
    readonly importProject: (
      projectId: ProjectId,
    ) => Effect.Effect<{ readonly importedCount: number; readonly skippedCount: number }>;
  }
>()("t3/project/ExternalSessionImporter") {}

const make = Effect.gen(function* () {
  const projects = yield* ProjectService.ProjectService;
  const settingsService = yield* ServerSettings.ServerSettingsService;
  const providerRegistry = yield* ProviderRegistry.ProviderRegistry;
  // Optional so connection layers built without provider runtimes (tests) still build.
  const openCode = Option.getOrUndefined(
    yield* Effect.serviceOption(OpenCodeRuntime.OpenCodeRuntime),
  );
  const threadManagement = yield* ThreadManagementService.ThreadManagementService;
  const threadLaunch = yield* ThreadLaunchService.ThreadLaunchService;
  const startup = yield* ServerRuntimeStartup.ServerRuntimeStartup;
  const agentSessionImporter = yield* AgentSessionImporter.AgentSessionImporter;
  const random = yield* SecureRandom.SecureRandom;
  const config = yield* ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const homeDirectory = yield* HostProcess.HomeDirectory;
  const spawner = Option.getOrUndefined(
    yield* Effect.serviceOption(ChildProcessSpawner.ChildProcessSpawner),
  );

  const importOpenCodeSession = Effect.fn("ExternalSessionImporter.importOpenCodeSession")(
    function* (input: {
      readonly projectId: ProjectId;
      readonly workspaceRoot: string;
      readonly instanceId: ProviderInstanceId;
      readonly binaryPath: string;
      readonly model: string;
      readonly mode: "light" | "complete";
      readonly session: typeof OpenCodeSessionSummary.Type;
      readonly openCode: OpenCodeRuntime.OpenCodeRuntime["Service"];
    }) {
      const sessionKey = {
        driver: OPENCODE,
        instanceId: input.instanceId,
        sessionId: input.session.id,
      };
      if ((yield* threadManagement.getThreadShell(importedThreadId(sessionKey))) !== null)
        return false;
      const exported = yield* input.openCode.runOpenCodeCommand({
        binaryPath: input.binaryPath,
        args: ["session", "export", input.session.id],
        cwd: input.workspaceRoot,
      });
      if (exported.code !== 0) return false;
      const history = openCodeHistory(exported.stdout, input.mode);
      if (history === null || !history.some((entry) => entry.role === "user")) return false;
      const updatedAt =
        input.session.updated === undefined
          ? undefined
          : DateTime.formatIso(DateTime.makeUnsafe(input.session.updated));
      const title = input.session.title?.trim() || "Imported OpenCode session";
      const launched = yield* startup.enqueueCommand(
        threadLaunch.launch({
          commandId: CommandId.make(yield* random.uuidV4()),
          projectId: input.projectId,
          title,
          modelSelection: { instanceId: input.instanceId, model: input.model },
          runtimeMode: "approval-required",
          interactionMode: "default",
          workspaceStrategy: { type: "root" },
          importedNativeThread: {
            ref: { driver: OPENCODE, nativeId: input.session.id, strength: "strong" },
            metadata: {
              itemIdentityVersion: 2,
              title,
              ...(updatedAt === undefined ? {} : { updatedAt }),
            },
          },
          createdBy: "user",
          creationSource: "web",
        }),
      );
      const threadId: ThreadId = launched.threadId;
      yield* agentSessionImporter.commitImportedHistory(threadId, history);
      return true;
    },
  );

  const importOpenCode = Effect.fn("ExternalSessionImporter.importOpenCode")(function* (
    projectId: ProjectId,
    workspaceRoot: string,
  ) {
    const settings = yield* settingsService.getSettings;
    const provider = (yield* providerRegistry.getProviders).find(
      (candidate) => candidate.driver === OPENCODE && candidate.enabled && candidate.installed,
    );
    if (provider === undefined || openCode === undefined)
      return { importedCount: 0, skippedCount: 0 };
    const config = decodeOpenCodeSettings(
      settings.providerInstances[provider.instanceId]?.config ?? {},
    );
    const binaryPath = Option.match(config, {
      onNone: () => "opencode",
      onSome: (value) => value.binaryPath,
    });
    const model =
      provider.models.find((candidate) => candidate.isDefault)?.slug ??
      provider.models[0]?.slug ??
      "default";
    const listed = yield* openCode.runOpenCodeCommand({
      binaryPath,
      args: ["session", "list", "--format", "json", "-n", String(MAX_OPENCODE_SESSIONS)],
      cwd: workspaceRoot,
    });
    const sessions =
      listed.code === 0 ? Option.getOrElse(decodeSessionList(listed.stdout), () => []) : [];
    const { windowDays, mode } = settings.historyImport;
    const cutoff =
      windowDays === null
        ? 0
        : DateTime.toEpochMillis(yield* DateTime.now) - windowDays * 24 * 60 * 60 * 1000;
    let importedCount = 0;
    let skippedCount = 0;
    for (const session of sessions) {
      if ((session.updated ?? session.created ?? 0) < cutoff) continue;
      const imported = yield* importOpenCodeSession({
        projectId,
        workspaceRoot,
        instanceId: provider.instanceId,
        binaryPath,
        model,
        mode,
        session,
        openCode,
      }).pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("external-import.opencode-session-failed", { cause }).pipe(
            Effect.as(false),
          ),
        ),
      );
      if (imported) importedCount += 1;
      else skippedCount += 1;
    }
    return { importedCount, skippedCount };
  });

  // Antigravity sessions imported so far, so importing again skips them.
  const importedStorePath = path.join(config.stateDir, "external-imports.json");
  const emptyStore = (): { readonly antigravity: Readonly<Record<string, string>> } => ({
    antigravity: {},
  });
  const readImported = fs.readFileString(importedStorePath).pipe(
    Effect.map((raw) => Option.getOrElse(decodeImportedStore(raw), emptyStore)),
    Effect.orElseSucceed(emptyStore),
  );
  const rememberImported = Effect.fn("ExternalSessionImporter.rememberImported")(function* (
    sessionId: string,
    threadId: ThreadId,
  ) {
    const current = yield* readImported;
    const contents = yield* encodeImportedStore({
      antigravity: { ...current.antigravity, [sessionId]: threadId },
    });
    yield* fs.makeDirectory(config.stateDir, { recursive: true });
    yield* fs.writeFileString(importedStorePath, contents);
  });

  const importAntigravity = Effect.fn("ExternalSessionImporter.importAntigravity")(function* (
    projectId: ProjectId,
    workspaceRoot: string,
  ) {
    const settings = yield* settingsService.getSettings;
    const provider = (yield* providerRegistry.getProviders).find(
      (candidate) => candidate.driver === ANTIGRAVITY && candidate.enabled && candidate.installed,
    );
    if (provider === undefined || spawner === undefined) {
      return { importedCount: 0, skippedCount: 0 };
    }
    const configured = settings.providerInstances[provider.instanceId]?.config;
    const binaryPath =
      configured !== null &&
      typeof configured === "object" &&
      "binaryPath" in configured &&
      typeof configured.binaryPath === "string" &&
      configured.binaryPath.trim() !== ""
        ? configured.binaryPath
        : "agy";
    const model =
      provider.models.find((candidate) => candidate.isDefault)?.slug ??
      provider.models[0]?.slug ??
      "default";
    const { windowDays, mode } = settings.historyImport;
    const cutoff =
      windowDays === null
        ? 0
        : DateTime.toEpochMillis(yield* DateTime.now) - windowDays * 24 * 60 * 60 * 1000;
    const projectKey = normalizeProjectPathForComparison(workspaceRoot);
    const imported = yield* readImported;
    let importedCount = 0;
    let skippedCount = 0;

    yield* Effect.scoped(
      Effect.gen(function* () {
        // The user's own agy profile (~/.gemini/antigravity), not the one T3 runs agents in.
        const spawnCommand = yield* resolveSpawnCommand(binaryPath, [
          "acp",
          "--gemini-dir",
          path.join(homeDirectory, ".gemini"),
          "--app-data-dir",
          "antigravity",
        ]);
        const child = yield* spawner.spawn(
          ChildProcess.make(spawnCommand.command, spawnCommand.args, {
            cwd: workspaceRoot,
            shell: spawnCommand.shell,
            extendEnv: true,
          }),
        );
        yield* Effect.addFinalizer(() =>
          child.kill({ forceKillAfter: "1 second" }).pipe(Effect.ignore),
        );
        const acp = Context.get(
          yield* Layer.build(EffectAcpClient.layerChildProcess(child)),
          EffectAcpClient.AcpClient,
        );
        let replayed: Array<unknown> = [];
        yield* acp.handleSessionUpdate((notification) =>
          Effect.sync(() => {
            replayed.push(notification.update);
          }),
        );
        yield* acp.agent.initialize({
          protocolVersion: 1,
          clientCapabilities: {
            fs: { readTextFile: false, writeTextFile: false },
            terminal: false,
          },
        });
        const sessions: Array<{
          readonly sessionId: string;
          readonly title: string;
          readonly updatedAt: string | undefined;
        }> = [];
        let cursor: string | undefined;
        for (let page = 0; page < 50; page++) {
          const listed = yield* acp.agent.listSessions(cursor === undefined ? {} : { cursor });
          for (const session of listed.sessions) {
            if (normalizeProjectPathForComparison(acpSessionPath(session.cwd)) !== projectKey) {
              continue;
            }
            sessions.push({
              sessionId: session.sessionId,
              title: session.title?.trim() || "Imported Antigravity session",
              updatedAt: session.updatedAt ?? undefined,
            });
          }
          cursor = listed.nextCursor ?? undefined;
          if (cursor === undefined) break;
        }
        for (const session of sessions) {
          const updatedMs = session.updatedAt === undefined ? 0 : Date.parse(session.updatedAt);
          if (updatedMs < cutoff) continue;
          const known = imported.antigravity[session.sessionId];
          if (
            known !== undefined &&
            (yield* threadManagement.getThreadShell(ThreadId.make(known))) !== null
          ) {
            skippedCount += 1;
            continue;
          }
          const result = yield* Effect.gen(function* () {
            replayed = [];
            yield* acp.agent.loadSession({
              sessionId: session.sessionId,
              cwd: workspaceRoot,
              mcpServers: [],
            });
            const history = antigravityHistory(
              replayed,
              mode,
              session.updatedAt ?? DateTime.formatIso(yield* DateTime.now),
            );
            if (!history.some((entry) => entry.role === "user")) return false;
            const launched = yield* startup.enqueueCommand(
              threadLaunch.launch({
                commandId: CommandId.make(yield* random.uuidV4()),
                projectId,
                title: session.title,
                modelSelection: { instanceId: provider.instanceId, model },
                runtimeMode: "approval-required",
                interactionMode: "default",
                workspaceStrategy: { type: "root" },
                createdBy: "user",
                creationSource: "web",
              }),
            );
            yield* agentSessionImporter.commitImportedHistory(launched.threadId, history);
            yield* rememberImported(session.sessionId, launched.threadId);
            return true;
          }).pipe(
            Effect.timeout("2 minutes"),
            Effect.catchCause((cause) =>
              Effect.logWarning("external-import.antigravity-session-failed", { cause }).pipe(
                Effect.as(false),
              ),
            ),
          );
          if (result) importedCount += 1;
          else skippedCount += 1;
        }
      }),
    );
    return { importedCount, skippedCount };
  });

  return ExternalSessionImporter.of({
    importProject: Effect.fn("ExternalSessionImporter.importProject")(
      function* (projectId: ProjectId) {
        const project = yield* projects.getById(projectId);
        if (Option.isNone(project)) return { importedCount: 0, skippedCount: 0 };
        const workspaceRoot = project.value.workspaceRoot;
        // One agent failing must not stop the other's import.
        const orNothing = (cause: Cause.Cause<unknown>) =>
          Effect.logWarning("external-import.agent-failed", { cause }).pipe(
            Effect.as({ importedCount: 0, skippedCount: 0 }),
          );
        const results = [
          yield* importOpenCode(projectId, workspaceRoot).pipe(Effect.catchCause(orNothing)),
          yield* importAntigravity(projectId, workspaceRoot).pipe(Effect.catchCause(orNothing)),
        ];
        return {
          importedCount: results.reduce((sum, result) => sum + result.importedCount, 0),
          skippedCount: results.reduce((sum, result) => sum + result.skippedCount, 0),
        };
      },
      Effect.catchCause((cause) =>
        Effect.logWarning("external-import.failed", { cause }).pipe(
          Effect.as({ importedCount: 0, skippedCount: 0 }),
        ),
      ),
    ),
  });
});

export const layer = Layer.effect(ExternalSessionImporter, make);
