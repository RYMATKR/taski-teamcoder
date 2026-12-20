import {
  clampedPositiveInt,
  NonNegativeInt,
  OrchestratorMcpFailure,
  ProjectId,
  ThreadId,
  TaskiOverviewNotes,
  TaskiOverviewResult,
} from "@t3tools/contracts";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Schema from "effect/Schema";
import { Tool, Toolkit } from "effect/ai";

import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as TaskiOverview from "../../../project/TaskiOverview.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const shared = {
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    TaskiOverview.TaskiOverview,
    ThreadManagementService.ThreadManagementService,
    SecureRandom.SecureRandom,
  ],
};

/** Fork feature: the map of every project and thread, for organizing them and charting links. */
export const OverviewToolkit = Toolkit.make(
  Tool.make("t3_overview", {
    ...shared,
    description:
      "Every project and thread on this machine in one list: title, status, the agent a thread was imported from, a link that opens it, and its saved one-line summary. Projects come on the first page. Page with `cursor`.",
    parameters: Schema.Struct({
      cursor: Schema.optional(NonNegativeInt),
      limit: Schema.optional(clampedPositiveInt(100)).annotate({ description: "Max 100." }),
      projectId: Schema.optional(ProjectId),
      groupId: Schema.optional(Schema.String).annotate({
        description: "Only this coordination group: its orchestrator project and its projects.",
      }),
      includeSettled: Schema.optional(Schema.Boolean).annotate({ description: "Default true." }),
    }),
    success: TaskiOverviewResult,
  })
    .annotate(Tool.Readonly, true)
    .annotate(Tool.Destructive, false)
    .annotate(Tool.Idempotent, true),
  Tool.make("t3_overview_update", {
    ...shared,
    description:
      "Save project overviews and one- or two-line thread summaries that `t3_overview` returns. An empty text removes one.",
    parameters: TaskiOverviewNotes,
    success: Schema.Struct({ projects: NonNegativeInt, threads: NonNegativeInt }),
  })
    .annotate(Tool.Readonly, false)
    .annotate(Tool.Destructive, false)
    .annotate(Tool.Idempotent, true),
  Tool.make("t3_project_place", {
    ...shared,
    description:
      "Put a project in a coordination group or under a parent project (one level). Pass `groupId`, `parentProjectId`, or neither to take it out of both. A child follows its parent's group. Only the organizer project or a group orchestrator may call it; an orchestrator can only arrange projects already in its group.",
    parameters: Schema.Struct({
      projectId: ProjectId,
      groupId: Schema.optional(Schema.NullOr(Schema.String)),
      parentProjectId: Schema.optional(Schema.NullOr(ProjectId)),
    }),
    success: Schema.Struct({
      projectId: ProjectId,
      groupId: Schema.NullOr(Schema.String),
      parentProjectId: Schema.NullOr(ProjectId),
    }),
  })
    .annotate(Tool.Readonly, false)
    .annotate(Tool.Destructive, false)
    .annotate(Tool.Idempotent, true),
  Tool.make("t3_thread_move", {
    ...shared,
    description:
      "Move a thread to another project; it works in that project's folder afterwards. Refused while the thread is running.",
    parameters: Schema.Struct({ threadId: ThreadId, projectId: ProjectId }),
    success: Schema.Struct({ threadId: ThreadId, projectId: ProjectId }),
  })
    .annotate(Tool.Readonly, false)
    .annotate(Tool.Destructive, false)
    .annotate(Tool.Idempotent, true),
);
