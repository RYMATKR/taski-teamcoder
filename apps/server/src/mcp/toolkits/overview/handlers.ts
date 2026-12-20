import { OrchestratorMcpFailure, type ProjectId, type ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import * as TaskiOverview from "../../../project/TaskiOverview.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import { assertWithinCoordinationScope } from "../../coordinationScope.ts";
import { dispatchFailure, loadCaller, newCommandId, unavailable } from "../../threadAccess.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { OverviewToolkit } from "./tools.ts";

const failure = (error: { readonly message: string }) =>
  new OrchestratorMcpFailure({ code: "orchestration_error", message: error.message });

export const layer = McpToolAccess.toLayer(OverviewToolkit, {
  t3_overview: McpToolAccess.readsHistory((input) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      const overview = yield* TaskiOverview.TaskiOverview;
      return yield* overview
        .read({
          environmentId: scope.environmentId,
          cursor: input.cursor ?? 0,
          limit: input.limit ?? 50,
          projectId: input.projectId,
          groupId: input.groupId,
          includeSettled: input.includeSettled ?? true,
        })
        .pipe(Effect.mapError(failure));
    }),
  ),
  t3_project_place: McpToolAccess.writes((input) =>
    Effect.gen(function* () {
      const { caller } = yield* loadCaller();
      const overview = yield* TaskiOverview.TaskiOverview;
      return yield* overview
        .placeProject({
          callerProjectId: caller?.projectId,
          projectId: input.projectId,
          groupId: input.groupId ?? null,
          parentProjectId: input.parentProjectId ?? null,
        })
        .pipe(Effect.mapError(failure));
    }),
  ),
  t3_thread_move: McpToolAccess.writesThreads(
    (input: { readonly threadId: ThreadId; readonly projectId: ProjectId }) => [input.threadId],
    (input) =>
      Effect.gen(function* () {
        const { threads, caller } = yield* loadCaller();
        const shell = yield* threads
          .getThreadShell(input.threadId)
          .pipe(Effect.mapError(unavailable));
        if (shell === null || shell.deletedAt !== null)
          return yield* new OrchestratorMcpFailure({
            code: "thread_not_found",
            message: "The thread was not found.",
          });
        if (caller !== undefined)
          yield* assertWithinCoordinationScope(caller.projectId, input.projectId);
        yield* threads
          .dispatch({
            type: "thread.workspace.move",
            commandId: yield* newCommandId(),
            threadId: input.threadId,
            projectId: input.projectId,
            worktreePath: null,
            expectedProjectId: shell.projectId,
            expectedWorktreePath: shell.worktreePath,
          })
          .pipe(Effect.mapError(dispatchFailure));
        return { threadId: input.threadId, projectId: input.projectId };
      }),
  ),
  t3_overview_update: McpToolAccess.writes((input) =>
    Effect.gen(function* () {
      const overview = yield* TaskiOverview.TaskiOverview;
      return yield* overview.writeNotes(input).pipe(Effect.mapError(failure));
    }),
  ),
});
