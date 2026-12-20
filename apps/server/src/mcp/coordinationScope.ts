import { OrchestratorMcpFailure, type ProjectId } from "@t3tools/contracts";
import { groupMemberProjectIds, groupOrchestratorFor } from "@t3tools/shared/projectPlacement";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import * as ServerSettings from "../serverSettings.ts";

/** Fork feature: a group's orchestrator threads may write only to their own group's projects. */
export const assertWithinCoordinationScope = Effect.fn("mcp.assertWithinCoordinationScope")(
  function* (callerProjectId: ProjectId, targetProjectId: ProjectId) {
    if (targetProjectId === callerProjectId) return;
    // Optional so a tool's declared requirements do not grow; the running server always has it.
    const service = yield* Effect.serviceOption(ServerSettings.ServerSettingsService);
    if (Option.isNone(service)) return;
    const settings = yield* service.value.getSettings.pipe(
      Effect.mapError(
        () =>
          new OrchestratorMcpFailure({
            code: "orchestration_error",
            message: "Unable to read server settings.",
          }),
      ),
    );
    const group = groupOrchestratorFor(settings, callerProjectId);
    if (group === undefined || groupMemberProjectIds(settings, group.id).includes(targetProjectId))
      return;
    return yield* new OrchestratorMcpFailure({
      code: "invalid_request",
      message: `This orchestrator may only direct projects in its group "${group.name}". Ask the user to move the project into the group first.`,
    });
  },
);
