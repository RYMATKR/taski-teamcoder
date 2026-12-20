import { describe, expect, it } from "@effect/vitest";
import { DEFAULT_AGENT_TEAM_RULES, type AgentTeamSettings } from "@t3tools/contracts";

import {
  agentsState,
  claudeState,
  linkClaudeFile,
  managedBlock,
  newAgentsFile,
  replaceManagedBlock,
} from "./ProjectRuleFiles.ts";

const team = (assignments: AgentTeamSettings["assignments"]): AgentTeamSettings => ({
  enabled: true,
  assignments,
  rules: DEFAULT_AGENT_TEAM_RULES,
});
const agentName = (instanceId: string) => (instanceId === "claude" ? "Claude Code" : instanceId);

describe("ProjectRuleFiles", () => {
  it("rewrites only the managed block and keeps the user's rules and line endings", () => {
    const before = newAgentsFile(managedBlock({ team: team([]), agentName })).replaceAll(
      "\n",
      "\r\n",
    );
    const edited = `${before}- テストは必ず通してからコミットする。\r\n`;
    const block = managedBlock({
      team: team([
        {
          role: "implementation",
          agents: [{ instanceId: "claude" as never, model: "claude-opus-5-5" }],
        },
      ]),
      agentName,
    });
    const after = replaceManagedBlock(edited, block)!;

    expect(after).toContain("- 実装: Claude Code / claude-opus-5-5\r\n");
    expect(after).not.toContain("まだ決まっていません");
    expect(after.endsWith("- テストは必ず通してからコミットする。\r\n")).toBe(true);
    expect(after.replaceAll("\r\n", "")).not.toContain("\n");
    expect(agentsState(after)).toBe("managed");
  });

  it("treats files without the markers or the link as the user's own", () => {
    expect(agentsState(undefined)).toBe("missing");
    expect(agentsState("# My rules\n")).toBe("custom");
    expect(replaceManagedBlock("# My rules\n", "x")).toBeUndefined();

    expect(claudeState(undefined)).toBe("missing");
    expect(claudeState("@site/rules.md\n")).toBe("custom");
    const linked = linkClaudeFile("@site/rules.md\n");
    expect(linked).toBe("@AGENTS.md\n\n@site/rules.md\n");
    expect(claudeState(linked)).toBe("linked");
  });
});
