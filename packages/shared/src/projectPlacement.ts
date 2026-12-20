import type {
  CoordinationGroup,
  ProjectId,
  ProjectPlacement,
  ServerSettings,
} from "@t3tools/contracts";

/** Fork feature: groups, parents and children of projects. A child follows its parent's group. */
type PlacementSettings = Pick<ServerSettings, "coordinationGroups" | "projectPlacement">;

export type PlacementTarget = {
  readonly groupId?: string | null;
  readonly parentProjectId?: ProjectId | null;
};

export type PlacementError =
  | "unknown_group"
  | "orchestrator"
  | "self_parent"
  | "parent_is_child"
  | "has_children";

export function parentOf(settings: PlacementSettings, projectId: ProjectId): ProjectId | null {
  const parent = settings.projectPlacement[projectId]?.parentProjectId ?? null;
  return parent !== null && parent !== projectId ? parent : null;
}

export function childrenOf(settings: PlacementSettings, projectId: ProjectId): ProjectId[] {
  return Object.entries(settings.projectPlacement)
    .filter(([, placement]) => placement.parentProjectId === projectId)
    .map(([id]) => id as ProjectId);
}

/** The group a project counts in: its parent's, else its own. */
export function groupIdOf(settings: PlacementSettings, projectId: ProjectId): string | null {
  const parent = parentOf(settings, projectId);
  const source = parent ?? projectId;
  const groupId = settings.projectPlacement[source]?.groupId ?? null;
  return groupId !== null && settings.coordinationGroups.some((group) => group.id === groupId)
    ? groupId
    : null;
}

export function groupOrchestratorFor(
  settings: PlacementSettings,
  projectId: ProjectId,
): CoordinationGroup | undefined {
  return settings.coordinationGroups.find((group) => group.orchestratorProjectId === projectId);
}

/** Every project the group's orchestrators may direct, children included. */
export function groupMemberProjectIds(settings: PlacementSettings, groupId: string): ProjectId[] {
  return Object.keys(settings.projectPlacement).filter(
    (id) => groupIdOf(settings, id as ProjectId) === groupId,
  ) as ProjectId[];
}

/** The placements after moving a project, or why it cannot move. */
export function placeProject(
  settings: PlacementSettings,
  projectId: ProjectId,
  target: PlacementTarget,
):
  | { readonly ok: true; readonly projectPlacement: Record<string, ProjectPlacement> }
  | { readonly ok: false; readonly error: PlacementError } {
  if (groupOrchestratorFor(settings, projectId)) return { ok: false, error: "orchestrator" };
  const groupId = target.groupId ?? null;
  const parentProjectId = target.parentProjectId ?? null;
  if (groupId !== null && !settings.coordinationGroups.some((group) => group.id === groupId)) {
    return { ok: false, error: "unknown_group" };
  }
  if (parentProjectId !== null) {
    if (parentProjectId === projectId) return { ok: false, error: "self_parent" };
    if (groupOrchestratorFor(settings, parentProjectId))
      return { ok: false, error: "orchestrator" };
    if (parentOf(settings, parentProjectId) !== null)
      return { ok: false, error: "parent_is_child" };
    if (childrenOf(settings, projectId).length > 0) return { ok: false, error: "has_children" };
  }
  const next: Record<string, ProjectPlacement> = { ...settings.projectPlacement };
  // A child has no group of its own: it follows its parent.
  const entry: ProjectPlacement = {
    ...(parentProjectId === null && groupId !== null ? { groupId } : {}),
    ...(parentProjectId !== null ? { parentProjectId } : {}),
  };
  if (Object.keys(entry).length === 0) delete next[projectId];
  else next[projectId] = entry;
  return { ok: true, projectPlacement: next };
}

/** The placements after a group is deleted: its projects fall back to no group. */
export function withoutGroup(
  settings: PlacementSettings,
  groupId: string,
): Record<string, ProjectPlacement> {
  const next: Record<string, ProjectPlacement> = {};
  for (const [id, placement] of Object.entries(settings.projectPlacement)) {
    if (placement.groupId === groupId) {
      if (placement.parentProjectId) next[id] = { parentProjectId: placement.parentProjectId };
    } else {
      next[id] = placement;
    }
  }
  return next;
}
