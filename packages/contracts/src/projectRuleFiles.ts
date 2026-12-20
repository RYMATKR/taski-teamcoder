import * as Schema from "effect/Schema";

import { ProjectId } from "./baseSchemas.ts";

/**
 * Fork feature: the project's shared agent rules. `AGENTS.md` is the one source every agent
 * reads; `CLAUDE.md` points Claude Code at it with an `@AGENTS.md` line.
 */
export const ProjectRuleFilesInput = Schema.Struct({ projectId: ProjectId });
export type ProjectRuleFilesInput = typeof ProjectRuleFilesInput.Type;

export const ProjectRuleFile = Schema.Literals(["agents", "claude"]);
export type ProjectRuleFile = typeof ProjectRuleFile.Type;

export const ProjectRuleFilesWriteInput = Schema.Struct({
  projectId: ProjectId,
  file: ProjectRuleFile,
});
export type ProjectRuleFilesWriteInput = typeof ProjectRuleFilesWriteInput.Type;

/** `managed`: has the block this app rewrites. `custom`: the user's own file, never rewritten. */
export const ProjectAgentsFileState = Schema.Literals(["missing", "managed", "custom"]);
export type ProjectAgentsFileState = typeof ProjectAgentsFileState.Type;

/** `linked`: already reads `AGENTS.md`. `custom`: the user's own file without that line. */
export const ProjectClaudeFileState = Schema.Literals(["missing", "linked", "custom"]);
export type ProjectClaudeFileState = typeof ProjectClaudeFileState.Type;

export const ProjectRuleFilesStatus = Schema.Struct({
  workspace: Schema.String,
  agents: ProjectAgentsFileState,
  claude: ProjectClaudeFileState,
});
export type ProjectRuleFilesStatus = typeof ProjectRuleFilesStatus.Type;

export class ProjectRuleFilesError extends Schema.TaggedError<ProjectRuleFilesError>()(
  "ProjectRuleFilesError",
  { message: Schema.String },
) {}
