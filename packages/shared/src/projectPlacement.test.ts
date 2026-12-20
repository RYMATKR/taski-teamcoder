import { DEFAULT_SERVER_SETTINGS, ProjectId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  groupIdOf,
  groupMemberProjectIds,
  placeProject,
  withoutGroup,
} from "./projectPlacement.ts";

const id = (value: string) => ProjectId.make(value);
const [coord, api, web, mobile] = [id("coord"), id("api"), id("web"), id("mobile")];
const settings = {
  ...DEFAULT_SERVER_SETTINGS,
  coordinationGroups: [{ id: "g1", name: "App", orchestratorProjectId: coord }],
  projectPlacement: {
    [api]: { groupId: "g1" },
    [web]: { parentProjectId: api },
  },
};

describe("projectPlacement", () => {
  it("makes a child follow its parent's group", () => {
    expect(groupIdOf(settings, web)).toBe("g1");
    expect(groupIdOf(settings, mobile)).toBeNull();
    expect(groupMemberProjectIds(settings, "g1").toSorted()).toEqual([api, web]);
  });

  it("moves a project and clears its group when it becomes a child", () => {
    const moved = placeProject(settings, mobile, { parentProjectId: api });
    expect(moved).toEqual({
      ok: true,
      projectPlacement: { ...settings.projectPlacement, [mobile]: { parentProjectId: api } },
    });
    const out = placeProject(settings, api, {});
    expect(out.ok && out.projectPlacement).toEqual({ [web]: { parentProjectId: api } });
  });

  it("keeps the tree one level deep and the orchestrator in place", () => {
    expect(placeProject(settings, mobile, { parentProjectId: web })).toEqual({
      ok: false,
      error: "parent_is_child",
    });
    expect(placeProject(settings, api, { parentProjectId: mobile })).toEqual({
      ok: false,
      error: "has_children",
    });
    expect(placeProject(settings, mobile, { parentProjectId: mobile })).toEqual({
      ok: false,
      error: "self_parent",
    });
    expect(placeProject(settings, coord, { groupId: "g1" })).toEqual({
      ok: false,
      error: "orchestrator",
    });
    expect(placeProject(settings, mobile, { groupId: "nope" })).toEqual({
      ok: false,
      error: "unknown_group",
    });
  });

  it("drops a deleted group but keeps parent links", () => {
    expect(withoutGroup(settings, "g1")).toEqual({ [web]: { parentProjectId: api } });
  });
});
