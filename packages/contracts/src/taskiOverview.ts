import * as Schema from "effect/Schema";

import {
  EnvironmentId,
  NonNegativeInt,
  ProjectId,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";

/**
 * Fork feature: every project and thread in one read, for the organizer project's agent to map
 * them out, plus the notes it keeps: a project's overview and a thread's short summary.
 */
export const TaskiOverviewThreadStatus = Schema.Literals([
  "pinned",
  "active",
  "snoozed",
  "settled",
]);
export type TaskiOverviewThreadStatus = typeof TaskiOverviewThreadStatus.Type;

export const TaskiOverviewProject = Schema.Struct({
  projectId: ProjectId,
  title: Schema.String,
  workspaceRoot: Schema.String,
  overview: Schema.NullOr(Schema.String),
  threadCount: NonNegativeInt,
  isHub: Schema.Boolean,
  /** The coordination group the project counts in, a child following its parent. */
  groupId: Schema.NullOr(Schema.String),
  parentProjectId: Schema.NullOr(ProjectId),
  /** Set on the project that holds a group's orchestrator threads. */
  orchestratorOfGroupId: Schema.NullOr(Schema.String),
});
export type TaskiOverviewProject = typeof TaskiOverviewProject.Type;

export const TaskiOverviewThread = Schema.Struct({
  threadId: ThreadId,
  projectId: ProjectId,
  title: Schema.String,
  status: TaskiOverviewThreadStatus,
  agent: Schema.String,
  model: Schema.String,
  /** The agent a thread was imported from, or null for threads started here. */
  importedFrom: Schema.NullOr(Schema.String),
  updatedAt: Schema.String,
  /** Opens the thread in the web app; null until the server's address is set. */
  url: Schema.NullOr(Schema.String),
  summary: Schema.NullOr(Schema.String),
  /** The thread changed after its summary was written, or it has none. */
  summaryStale: Schema.Boolean,
});
export type TaskiOverviewThread = typeof TaskiOverviewThread.Type;

export const TaskiOverviewResult = Schema.Struct({
  environmentId: EnvironmentId,
  /** Empty until the server's address is set in Settings → Projects. */
  baseUrl: Schema.String,
  /** Every project, on the first page only. */
  projects: Schema.Array(TaskiOverviewProject),
  threads: Schema.Array(TaskiOverviewThread),
  nextCursor: Schema.NullOr(NonNegativeInt),
  total: NonNegativeInt,
});
export type TaskiOverviewResult = typeof TaskiOverviewResult.Type;

export const TaskiOverviewNotes = Schema.Struct({
  projects: Schema.optional(
    Schema.Array(Schema.Struct({ projectId: ProjectId, overview: Schema.String })),
  ),
  threads: Schema.optional(
    Schema.Array(Schema.Struct({ threadId: ThreadId, summary: Schema.String })),
  ),
});
export type TaskiOverviewNotes = typeof TaskiOverviewNotes.Type;

export const ProjectOverviewInput = Schema.Struct({ projectId: ProjectId });
export type ProjectOverviewInput = typeof ProjectOverviewInput.Type;

export const ProjectOverviewWriteInput = Schema.Struct({
  projectId: ProjectId,
  overview: Schema.String,
});
export type ProjectOverviewWriteInput = typeof ProjectOverviewWriteInput.Type;

export const ProjectOverviewResult = Schema.Struct({ overview: Schema.String });
export type ProjectOverviewResult = typeof ProjectOverviewResult.Type;

export const TaskiHubCreated = Schema.Struct({
  projectId: ProjectId,
  workspaceRoot: Schema.String,
});
export type TaskiHubCreated = typeof TaskiHubCreated.Type;

export const CoordinationGroupCreateInput = Schema.Struct({ name: TrimmedNonEmptyString });
export type CoordinationGroupCreateInput = typeof CoordinationGroupCreateInput.Type;

export const CoordinationGroupCreated = Schema.Struct({
  groupId: Schema.String,
  projectId: ProjectId,
  workspaceRoot: Schema.String,
});
export type CoordinationGroupCreated = typeof CoordinationGroupCreated.Type;

export class TaskiOverviewError extends Schema.TaggedError<TaskiOverviewError>()(
  "TaskiOverviewError",
  { message: Schema.String },
) {}
