import {
  type AgentTeamAssignment,
  DEFAULT_AGENT_TEAM_RULES,
  type ModelSelection,
  type OrchestratorMcpTaskRole,
} from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useRef } from "react";

import { Textarea } from "../ui/textarea";
import { AddAgentButton, AgentOrderList } from "./AgentOrderList";
import { ScopedSwitch } from "./ScopedSwitch";
import { SettingResetButton, SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

const TEAM_ROLES = [
  "implementation",
  "research",
  "review",
  "design",
  "test",
  "general",
] as const satisfies ReadonlyArray<OrchestratorMcpTaskRole>;

/** Fork feature: who takes each delegated role, and the rules delegated agents follow. */
export function AgentTeamSettings() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const edited = useRef(false);
  const team = settings.agentTeam;
  const roleLabels: Record<OrchestratorMcpTaskRole, string> = {
    implementation: gt`Implementation`,
    research: gt`Research`,
    review: gt`Review`,
    design: gt`Design`,
    test: gt`Tests`,
    general: gt`Other tasks`,
  };
  const agentsFor = (role: OrchestratorMcpTaskRole) =>
    team.assignments.find((assignment) => assignment.role === role)?.agents ?? [];
  const setAgents = (role: OrchestratorMcpTaskRole, agents: ReadonlyArray<ModelSelection>) => {
    const others = team.assignments.filter((assignment) => assignment.role !== role);
    const assignments: AgentTeamAssignment[] =
      agents.length === 0 ? others : [...others, { role, agents: [...agents] }];
    updateSettings({ agentTeam: { ...team, assignments } });
  };

  return (
    <>
      <SettingsRow
        serverScoped
        {...searchableSetting("agent-team")}
        description={gt`When an agent hands work to a helper with a role, the first agent below with room for that role takes it. The coordinator is the agent you talk to in the thread.`}
        settingKeys={["agentTeam"]}
        control={
          <ScopedSwitch
            settingKeys={["agentTeam"]}
            checked={team.enabled}
            onCheckedChange={(checked) =>
              updateSettings({ agentTeam: { ...team, enabled: Boolean(checked) } })
            }
            aria-label={gt`Let agents delegate to the team`}
          />
        }
      />
      {TEAM_ROLES.map((role) => {
        const agents = agentsFor(role);
        return (
          <SettingsRow
            key={role}
            serverScoped
            title={roleLabels[role]}
            settingKeys={["agentTeam"]}
            control={<AddAgentButton order={agents} onChange={(next) => setAgents(role, next)} />}
          >
            <AgentOrderList
              order={agents}
              onChange={(next) => setAgents(role, next)}
              ariaLabel={gt`Agents for ${{ role: roleLabels[role] }}, first to last`}
            />
          </SettingsRow>
        );
      })}
      <SettingsRow
        serverScoped
        {...searchableSetting("agent-team-rules")}
        description={gt`Shown to the coordinator and added to every delegated task.`}
        settingKeys={["agentTeam"]}
        resetAction={
          team.rules !== DEFAULT_AGENT_TEAM_RULES ? (
            <SettingResetButton
              ariaLabel={gt`Reset team rules to default`}
              onClick={() =>
                updateSettings({ agentTeam: { ...team, rules: DEFAULT_AGENT_TEAM_RULES } })
              }
            />
          ) : null
        }
      >
        <div className="mt-3 max-w-2xl pb-3.5">
          <Textarea
            key={team.rules}
            aria-label={gt`Team rules`}
            rows={5}
            defaultValue={team.rules}
            onChange={() => {
              edited.current = true;
            }}
            onBlur={(event) => {
              const rules = event.target.value.trim();
              if (edited.current && rules !== team.rules)
                updateSettings({ agentTeam: { ...team, rules } });
              edited.current = false;
            }}
          />
        </div>
      </SettingsRow>
    </>
  );
}
