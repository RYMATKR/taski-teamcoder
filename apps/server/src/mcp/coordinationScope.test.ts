import { assert, it } from "@effect/vitest";
import { DEFAULT_SERVER_SETTINGS, ProjectId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import * as ServerSettings from "../serverSettings.ts";
import { assertWithinCoordinationScope } from "./coordinationScope.ts";

const settings = {
  ...DEFAULT_SERVER_SETTINGS,
  coordinationGroups: [{ id: "g1", name: "App", orchestratorProjectId: ProjectId.make("coord") }],
  projectPlacement: { api: { groupId: "g1" } },
};
const run = (caller: string, target: string) =>
  assertWithinCoordinationScope(ProjectId.make(caller), ProjectId.make(target)).pipe(
    Effect.provideService(ServerSettings.ServerSettingsService, {
      getSettings: Effect.succeed(settings),
    } as never),
    Effect.result,
  );

it.effect("lets an orchestrator reach its own group and refuses everything else", () =>
  Effect.gen(function* () {
    assert.strictEqual((yield* run("coord", "api"))._tag, "Success");
    assert.strictEqual((yield* run("coord", "coord"))._tag, "Success");
    assert.strictEqual((yield* run("coord", "other"))._tag, "Failure");
  }),
);

it.effect("does not restrict a project that is not an orchestrator", () =>
  Effect.gen(function* () {
    assert.strictEqual((yield* run("loose", "other"))._tag, "Success");
  }),
);
