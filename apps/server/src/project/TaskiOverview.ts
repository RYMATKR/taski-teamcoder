/**
 * Fork feature: the organizer ("hub") project and the map its agent keeps. Notes (a project's
 * overview, a thread's one-line summary) live in one file beside the database, not in settings,
 * so the hundreds of summaries never travel to every client with the settings.
 */
import {
  groupIdOf,
  groupMemberProjectIds,
  groupOrchestratorFor,
  parentOf,
  placeProject,
} from "@t3tools/shared/projectPlacement";
import {
  CommandId,
  type EnvironmentId,
  type OrchestrationV2ThreadShell,
  type Project,
  type ProjectId,
  type ServerSettings,
  type CoordinationGroupCreated,
  type TaskiHubCreated,
  type TaskiOverviewNotes,
  TaskiOverviewError,
  type TaskiOverviewProject,
  type TaskiOverviewResult,
  type TaskiOverviewThread,
  type ThreadId,
} from "@t3tools/contracts";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import * as ServerConfig from "../config.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import * as ManagedProjectFolders from "./ManagedProjectFolders.ts";
import * as ProjectService from "./ProjectService.ts";
import { managedBlock } from "./ProjectRuleFiles.ts";

const NOTES_FILE = "taski-overview.json";
const HUB_NAME = "全体整理";
// Folder names drop non-ASCII, so the folder gets its own name and the title is set after.
const HUB_FOLDER = "taski-hub";
const NOTION_MCP_URL = "https://mcp.notion.com/mcp";
const MAX_NOTE_CHARS = 2000;

const NotesFile = Schema.Struct({
  projects: Schema.Record(Schema.String, Schema.Struct({ overview: Schema.String })),
  threads: Schema.Record(
    Schema.String,
    Schema.Struct({ summary: Schema.String, summarizedAt: Schema.String }),
  ),
});
type NotesFile = typeof NotesFile.Type;
const decodeNotes = Schema.decodeUnknownOption(Schema.fromJsonString(NotesFile));
const encodeNotes = Schema.encodeEffect(Schema.fromJsonString(NotesFile));
const EMPTY_NOTES: NotesFile = { projects: {}, threads: {} };

export function threadUrl(
  baseUrl: string,
  environmentId: EnvironmentId,
  threadId: ThreadId,
): string | null {
  const base = baseUrl.trim().replace(/\/+$/, "");
  if (base === "") return null;
  return `${base}/${encodeURIComponent(environmentId)}/${encodeURIComponent(threadId)}`;
}

export function threadOverviewStatus(
  shell: Pick<OrchestrationV2ThreadShell, "pinnedAt" | "settledOverride" | "snoozedUntil">,
  nowMs: number,
): TaskiOverviewThread["status"] {
  if (shell.pinnedAt != null) return "pinned";
  if (shell.settledOverride === "settled") return "settled";
  if (shell.snoozedUntil != null && DateTime.toEpochMillis(shell.snoozedUntil) > nowMs) {
    return "snoozed";
  }
  return "active";
}

/** What the organizer agent is told to do and never do, in the user's language. */
export function hubAgentsFile(block: string): string {
  return [
    "# 全体整理（Taski TeamCoder）",
    "",
    "このプロジェクトは、Taski TeamCoder にある全プロジェクト・全スレッドを整理する場所です。あなたは整理役です。",
    "",
    "## 使うツール",
    "",
    "- `t3_overview`: 全プロジェクトと全スレッドを読む（題名・状態・インポート元・URL・要約）。続きは `cursor` で読む",
    "- `t3_overview_update`: プロジェクトの概要と、スレッドの1〜2行の要約を保存する",
    "- `t3_thread_read`: スレッドの中身を読む（要約を書くとき）",
    "- `t3_thread_organize`: 対応済み・アーカイブ・ピン留めなど",
    "- `t3_project_delete`: プロジェクトの削除",
    "- `t3_project_place`: プロジェクトを連携グループや親プロジェクトの下へ移す／外す。移す前に一覧を見せ、ユーザーの OK をもらう",
    "- `t3_thread_move`: スレッドを別のプロジェクトへ移す（実行中は不可）。移す前にユーザーの OK をもらう",
    "- Notion（MCP サーバー「notion」）: 全体マップの作成と更新",
    "",
    "## 必ず守ること",
    "",
    "- 対応済み・アーカイブ・削除は、先に対象の一覧を見せ、ユーザーの OK をもらってから行う",
    "- 削除は元に戻せない。ふだんはアーカイブを提案し、削除はユーザーがはっきり望んだときだけ行う",
    "- このプロジェクト（全体整理）のスレッドは整理の対象にしない",
    "- ほかのスレッドは読むだけ。メッセージを送ったり、中身を書き換えたりしない",
    "",
    "## スレッドの要約",
    "",
    "- `t3_overview` で `summaryStale: true` のスレッドを探し、`t3_thread_read` で読んで、何をしているスレッドかを日本語1〜2行にまとめ、`t3_overview_update` で保存する",
    "- 数が多いときは `delegate_task` でチームに分担してよい",
    "",
    "## Notion の全体マップ",
    "",
    "- Notion に「Taski 全体マップ」ページを1つ作り、以後は同じページを更新する。作ったページの URL はこのプロジェクトの概要に書いておく",
    "- 中身: 1) プロジェクト間の関係図（Mermaid のコードブロック。会話内容から推定し、根拠の弱い関係は点線） 2) プロジェクトごとの見出しと概要 3) スレッドの表（題名をスレッドの URL へのリンクにし、状態・インポート元・要約を並べる）",
    "- プロジェクトに `groupId` や `parentProjectId` があるときは、グループごとに枠で囲み、司令塔プロジェクト（`orchestratorOfGroupId` がある）から所属プロジェクトへ矢印を引く。子プロジェクトは親の内側に描く",
    "- `url` が null のときは、設定 → プロジェクトの「サーバーのアドレス」を入れてもらうようユーザーに伝える",
    "- Notion に初めてつなぐときのサインインは、ユーザー本人にしてもらう",
    "",
    block,
    "",
  ].join("\n");
}

/** What an orchestrator is told: it operates Taski TeamCoder for the user, inside its group. */
export function coordinatorAgentsFile(input: {
  readonly groupName: string;
  readonly block: string;
}): string {
  return [
    `# 司令塔: ${input.groupName}（Taski TeamCoder）`,
    "",
    `このプロジェクトは、連携グループ「${input.groupName}」の司令塔です。あなたは、ユーザーに代わって Taski TeamCoder を操作する役です。ユーザーが画面でやること（スレッドを作る、既存スレッドの続きに指示を送る、結果を読む、スレッドを移す）を、ユーザーの OK のもとで行います。`,
    "",
    "## 始めに",
    "",
    "- `t3_overview` を `groupId` つきで呼び、グループに属するプロジェクト（親と子の関係、概要）と、そのスレッドを確認する",
    "- 子プロジェクトは「親と強く連携するプロジェクト」。親と子は並列の指示先として扱い、互いの概要を踏まえて指示する",
    "",
    "## 使うツール",
    "",
    "- `t3_thread_launch`: 指定プロジェクトに新しいスレッドを作って指示する",
    "- `t3_thread_send`: 既存スレッドの続きに指示を送る。複数のスレッドへ並列に送ってよい",
    "- `t3_thread_read` / `t3_thread_wait`: 結果を読む、終わるのを待つ",
    "- 送り先の作業が終わると、あなたのスレッドへ完了の知らせが自動で届く（サーバーの再起動で消えることがある）。待ち続けず、届いたら `t3_thread_read` で結果を確かめて報告する。知らせが来ないときだけ `t3_thread_wait` を使う",
    "- `t3_thread_list` / `t3_overview`: スレッドとプロジェクトの一覧",
    "- `t3_thread_organize`: スレッドの対応済み・アーカイブなど",
    "- `t3_thread_move`: スレッドをグループ内の別プロジェクトへ移す（実行中は不可）",
    "- `t3_project_place`: グループ内のプロジェクトに親（子プロジェクト）を設定する／外す。グループの出入りはできない",
    "",
    "## 必ず守ること",
    "",
    "- スレッドやプロジェクトを移す前に、移す内容をユーザーに見せ、OK をもらう",
    "- 指示を出す前に、「どのプロジェクトのどのスレッドに、何を頼むか」の計画をユーザーに見せ、OK をもらってから送る",
    "- 触れてよいのは、このグループのプロジェクト（子を含む）だけ。ほかのグループやグループ外のプロジェクトには指示しない",
    "- push・PR の作成やマージ・削除・アーカイブは、毎回ユーザーに確認してから行う",
    "- 指示にはスレッドの URL（`link`）を添えて、ユーザーがすぐ開けるようにする",
    "- 結果はスレッドごとに短くまとめ、足りない点があれば次の指示案を出す",
    "",
    input.block,
    "",
  ].join("\n");
}

export class TaskiOverview extends Context.Service<
  TaskiOverview,
  {
    readonly read: (input: {
      readonly environmentId: EnvironmentId;
      readonly cursor: number;
      readonly limit: number;
      readonly projectId?: ProjectId | undefined;
      readonly groupId?: string | undefined;
      readonly includeSettled: boolean;
    }) => Effect.Effect<TaskiOverviewResult, TaskiOverviewError>;
    readonly writeNotes: (
      notes: TaskiOverviewNotes,
    ) => Effect.Effect<{ readonly projects: number; readonly threads: number }, TaskiOverviewError>;
    readonly projectOverview: (projectId: ProjectId) => Effect.Effect<string, TaskiOverviewError>;
    readonly createHub: Effect.Effect<TaskiHubCreated, TaskiOverviewError>;
    readonly placeProject: (input: {
      readonly callerProjectId: ProjectId | undefined;
      readonly projectId: ProjectId;
      readonly groupId: string | null;
      readonly parentProjectId: ProjectId | null;
    }) => Effect.Effect<
      {
        readonly projectId: ProjectId;
        readonly groupId: string | null;
        readonly parentProjectId: ProjectId | null;
      },
      TaskiOverviewError
    >;
    readonly createCoordinationGroup: (
      name: string,
    ) => Effect.Effect<CoordinationGroupCreated, TaskiOverviewError>;
  }
>()("t3/project/TaskiOverview") {}

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const projects = yield* ProjectService.ProjectService;
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const providerRegistry = yield* ProviderRegistry.ProviderRegistry;
  const settingsService = yield* ServerSettingsService;
  const folders = yield* ManagedProjectFolders.ManagedProjectFolders;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const notesPath = path.join(config.stateDir, NOTES_FILE);
  const notesLock = yield* Semaphore.make(1);

  const fail = (message: string) => (error: unknown) =>
    Effect.logWarning("taski-overview.failed", { message, error }).pipe(
      Effect.andThen(Effect.fail(new TaskiOverviewError({ message }))),
    );

  const readNotes = fs
    .exists(notesPath)
    .pipe(
      Effect.flatMap((exists) =>
        exists
          ? fs
              .readFileString(notesPath)
              .pipe(Effect.map((text) => Option.getOrElse(decodeNotes(text), () => EMPTY_NOTES)))
          : Effect.succeed(EMPTY_NOTES),
      ),
    );

  const allProjects = Effect.gen(function* () {
    const listed: Array<Project> = [];
    let cursor: number | null = 0;
    while (cursor !== null) {
      const page: {
        readonly projects: ReadonlyArray<Project>;
        readonly nextCursor: number | null;
      } = yield* projects.listPage({ cursor, limit: 100 });
      listed.push(...page.projects);
      cursor = page.nextCursor;
    }
    return listed;
  });

  const read = Effect.fn("TaskiOverview.read")(
    function* (input: {
      readonly environmentId: EnvironmentId;
      readonly cursor: number;
      readonly limit: number;
      readonly projectId?: ProjectId | undefined;
      readonly groupId?: string | undefined;
      readonly includeSettled: boolean;
    }) {
      const settings = yield* settingsService.getSettings;
      const notes = yield* readNotes;
      const providers = yield* providerRegistry.getProviders;
      const agentName = (instanceId: string) =>
        providers.find((provider) => provider.instanceId === instanceId)?.displayName ?? instanceId;
      const entries = yield* threads.listProjectThreads({
        projectId: input.projectId,
        includeSubagents: false,
      });
      const groupProjectIds =
        input.groupId === undefined
          ? undefined
          : new Set<string>([
              ...groupMemberProjectIds(settings, input.groupId),
              ...settings.coordinationGroups
                .filter((group) => group.id === input.groupId)
                .map((group) => group.orchestratorProjectId),
            ]);
      const inGroup = (projectId: string) =>
        groupProjectIds === undefined || groupProjectIds.has(projectId);
      const listed = entries.filter(
        (entry) =>
          inGroup(entry.projectId) && (input.includeSettled || entry.settledOverride !== "settled"),
      );
      const ordered = [...listed].sort(
        (a, b) => DateTime.toEpochMillis(b.updatedAt) - DateTime.toEpochMillis(a.updatedAt),
      );
      const pageEntries = ordered.slice(input.cursor, input.cursor + input.limit);
      const snapshot =
        pageEntries.length === 0
          ? { threads: [] }
          : yield* threads.getShellSnapshot({
              location: "active",
              threadIds: pageEntries.map((entry) => entry.id),
            });
      const shells = new Map(snapshot.threads.map((shell) => [shell.id, shell]));
      const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
      const baseUrl = settings.taskiHub.publicBaseUrl.trim();
      const threadItems: Array<TaskiOverviewThread> = pageEntries.flatMap((entry) => {
        const shell = shells.get(entry.id);
        if (shell === undefined) return [];
        const note = notes.threads[shell.id];
        const updatedAt = DateTime.formatIso(shell.updatedAt);
        return [
          {
            threadId: shell.id,
            projectId: shell.projectId,
            title: shell.title,
            status: threadOverviewStatus(shell, nowMs),
            agent: agentName(shell.modelSelection.instanceId),
            model: shell.modelSelection.model,
            importedFrom:
              shell.historyOrigin === "v1_import" ? agentName(shell.providerInstanceId) : null,
            updatedAt,
            url: threadUrl(baseUrl, input.environmentId, shell.id),
            summary: note?.summary ?? null,
            summaryStale: note === undefined || note.summarizedAt < updatedAt,
          },
        ];
      });
      const counts = new Map<string, number>();
      for (const entry of entries)
        counts.set(entry.projectId, (counts.get(entry.projectId) ?? 0) + 1);
      const projectItems: Array<TaskiOverviewProject> =
        input.cursor !== 0
          ? []
          : (yield* allProjects)
              .filter(
                (project) =>
                  (input.projectId === undefined || project.id === input.projectId) &&
                  inGroup(project.id),
              )
              .map((project) => ({
                projectId: project.id,
                title: project.title,
                workspaceRoot: project.workspaceRoot,
                overview: notes.projects[project.id]?.overview ?? null,
                threadCount: counts.get(project.id) ?? 0,
                isHub: project.id === settings.taskiHub.projectId,
                groupId: groupIdOf(settings, project.id),
                parentProjectId: parentOf(settings, project.id),
                orchestratorOfGroupId: groupOrchestratorFor(settings, project.id)?.id ?? null,
              }));
      const next = input.cursor + input.limit;
      return {
        environmentId: input.environmentId,
        baseUrl,
        projects: projectItems,
        threads: threadItems,
        nextCursor: next < ordered.length ? next : null,
        total: ordered.length,
      };
    },
    Effect.catch(fail("Could not read the overview.")),
  );

  const writeNotes = Effect.fn("TaskiOverview.writeNotes")(
    function* (input: TaskiOverviewNotes) {
      const now = DateTime.formatIso(yield* DateTime.now);
      return yield* notesLock.withPermits(1)(
        Effect.gen(function* () {
          const current = yield* readNotes;
          const nextProjects: Record<string, NotesFile["projects"][string]> = {
            ...current.projects,
          };
          const nextThreads: Record<string, NotesFile["threads"][string]> = {
            ...current.threads,
          };
          for (const { projectId, overview } of input.projects ?? []) {
            const text = overview.trim().slice(0, MAX_NOTE_CHARS);
            if (text === "") delete nextProjects[projectId];
            else nextProjects[projectId] = { overview: text };
          }
          for (const { threadId, summary } of input.threads ?? []) {
            const text = summary.trim().slice(0, MAX_NOTE_CHARS);
            if (text === "") delete nextThreads[threadId];
            else nextThreads[threadId] = { summary: text, summarizedAt: now };
          }
          const contents = yield* encodeNotes({ projects: nextProjects, threads: nextThreads });
          yield* writeFileStringAtomically({ filePath: notesPath, contents }).pipe(
            Effect.provideService(FileSystem.FileSystem, fs),
            Effect.provideService(Path.Path, path),
          );
          return { projects: input.projects?.length ?? 0, threads: input.threads?.length ?? 0 };
        }),
      );
    },
    Effect.catch(fail("Could not save the notes.")),
  );

  const createHub = Effect.gen(function* () {
    const settings: ServerSettings = yield* settingsService.getSettings;
    const existingId = settings.taskiHub.projectId;
    if (existingId !== null) {
      const existing = yield* projects.getById(existingId);
      if (Option.isSome(existing)) {
        return { projectId: existing.value.id, workspaceRoot: existing.value.workspaceRoot };
      }
    }
    const created = yield* folders.createNamedProject({ name: HUB_FOLDER });
    yield* projects.update({
      commandId: CommandId.make(`taski-hub:${created.projectId}`),
      projectId: created.projectId,
      title: HUB_NAME,
    });
    const providers = yield* providerRegistry.getProviders;
    const block = managedBlock({
      team: settings.agentTeam,
      agentName: (instanceId) =>
        providers.find((provider) => provider.instanceId === instanceId)?.displayName ?? instanceId,
    });
    yield* fs.writeFileString(path.join(created.workspaceRoot, "AGENTS.md"), hubAgentsFile(block));
    yield* fs.writeFileString(path.join(created.workspaceRoot, "CLAUDE.md"), "@AGENTS.md\n");
    const overrides = settings.projectSettingsOverrides[created.projectId] ?? {};
    yield* settingsService.updateSettings({
      taskiHub: { ...settings.taskiHub, projectId: created.projectId },
      projectSettingsOverrides: {
        [created.projectId]: {
          ...overrides,
          mcpServers: {
            ...overrides.mcpServers,
            notion: {
              enabled: true,
              transport: { type: "http", url: NOTION_MCP_URL, headers: [] },
            },
          },
        },
      },
    });
    return { projectId: created.projectId, workspaceRoot: created.workspaceRoot };
  }).pipe(Effect.catch(fail("Could not create the organizer project.")));

  const placeProjectFor = Effect.fn("TaskiOverview.placeProject")(function* (input: {
    readonly callerProjectId: ProjectId | undefined;
    readonly projectId: ProjectId;
    readonly groupId: string | null;
    readonly parentProjectId: ProjectId | null;
  }) {
    const settings: ServerSettings = yield* settingsService.getSettings.pipe(
      Effect.catch(fail("Could not read the settings.")),
    );
    const refuse = (message: string) => Effect.fail(new TaskiOverviewError({ message }));
    const isHub =
      input.callerProjectId !== undefined && input.callerProjectId === settings.taskiHub.projectId;
    if (!isHub) {
      const group =
        input.callerProjectId === undefined
          ? undefined
          : groupOrchestratorFor(settings, input.callerProjectId);
      if (group === undefined)
        return yield* refuse(
          "Only the organizer project or a group orchestrator can move projects.",
        );
      const members = groupMemberProjectIds(settings, group.id);
      if (
        !members.includes(input.projectId) ||
        (input.parentProjectId !== null && !members.includes(input.parentProjectId)) ||
        (input.groupId !== null && input.groupId !== group.id)
      )
        return yield* refuse(
          "A group orchestrator can only arrange projects already in its group, under parents in its group.",
        );
    }
    const placed = placeProject(settings, input.projectId, {
      groupId: input.groupId,
      parentProjectId: input.parentProjectId,
    });
    if (!placed.ok) return yield* refuse(`Could not move the project: ${placed.error}.`);
    yield* settingsService
      .updateSettings({ projectPlacement: placed.projectPlacement })
      .pipe(Effect.catch(fail("Could not save the project placement.")));
    return {
      projectId: input.projectId,
      groupId: input.groupId,
      parentProjectId: input.parentProjectId,
    };
  });

  const createCoordinationGroup = Effect.fn("TaskiOverview.createCoordinationGroup")(
    function* (name: string) {
      const settings: ServerSettings = yield* settingsService.getSettings;
      const slug = name
        .replace(/[^A-Za-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .toLowerCase();
      const created = yield* folders.createNamedProject({
        name: `taski-coord-${slug === "" ? "group" : slug}`,
      });
      yield* projects.update({
        commandId: CommandId.make(`taski-coord:${created.projectId}`),
        projectId: created.projectId,
        title: `${name}（司令塔）`,
      });
      const providers = yield* providerRegistry.getProviders;
      const block = managedBlock({
        team: settings.agentTeam,
        agentName: (instanceId) =>
          providers.find((provider) => provider.instanceId === instanceId)?.displayName ??
          instanceId,
      });
      yield* fs.writeFileString(
        path.join(created.workspaceRoot, "AGENTS.md"),
        coordinatorAgentsFile({ groupName: name, block }),
      );
      yield* fs.writeFileString(path.join(created.workspaceRoot, "CLAUDE.md"), "@AGENTS.md\n");
      // The orchestrator project's id doubles as the group's id.
      yield* settingsService.updateSettings({
        coordinationGroups: [
          ...settings.coordinationGroups,
          { id: created.projectId, name, orchestratorProjectId: created.projectId },
        ],
      });
      return {
        groupId: created.projectId,
        projectId: created.projectId,
        workspaceRoot: created.workspaceRoot,
      };
    },
    Effect.catch(fail("Could not create the coordination group.")),
  );

  return TaskiOverview.of({
    read,
    writeNotes,
    projectOverview: Effect.fn("TaskiOverview.projectOverview")(
      function* (projectId: ProjectId) {
        return (yield* readNotes).projects[projectId]?.overview ?? "";
      },
      Effect.catch(fail("Could not read the project overview.")),
    ),
    createHub,
    createCoordinationGroup,
    placeProject: placeProjectFor,
  });
});

export const layer = Layer.effect(TaskiOverview, make);
