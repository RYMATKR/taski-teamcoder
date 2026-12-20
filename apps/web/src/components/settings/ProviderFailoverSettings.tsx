import { useGT } from "gt-react";

import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { AddAgentButton, AgentOrderList } from "./AgentOrderList";
import { ScopedSwitch } from "./ScopedSwitch";
import { useSearchableSetting } from "./settingsSearch";
import { SettingsRow } from "./settingsLayout";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

const THRESHOLD_OPTIONS = [70, 80, 90, 95, 100] as const;

/** Fork feature: which agents continue a thread, in order, when its agent hits a usage limit. */
export function ProviderFailoverSettings() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const failover = settings.providerFailover;
  const save = (patch: Partial<typeof failover>) =>
    updateSettings({ providerFailover: { ...failover, ...patch } });
  const setOrder = (order: ReadonlyArray<(typeof failover.order)[number]>) =>
    save({ order: [...order] });

  return (
    <>
      <SettingsRow
        serverScoped
        {...searchableSetting("provider-failover")}
        description={gt`When a thread's agent reaches its usage limit, continue the thread on the next agent below that still has room. Earlier messages stay readable to the new agent.`}
        settingKeys={["providerFailover"]}
        control={
          <ScopedSwitch
            settingKeys={["providerFailover"]}
            checked={failover.enabled}
            onCheckedChange={(checked) => save({ enabled: Boolean(checked) })}
            aria-label={gt`Hand off to another agent at usage limits`}
          />
        }
      />
      <SettingsRow
        serverScoped
        {...searchableSetting("provider-failover-threshold")}
        description={gt`Skip agents whose usage is at or above this share of their limit.`}
        settingKeys={["providerFailover"]}
        control={
          <Select
            value={String(failover.thresholdPercent)}
            onValueChange={(value) => {
              const percent = Number(value);
              if (Number.isInteger(percent)) save({ thresholdPercent: percent });
            }}
          >
            <SelectTrigger size="sm" aria-label={gt`Usage threshold`}>
              <SelectValue>{`${failover.thresholdPercent}%`}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {THRESHOLD_OPTIONS.map((percent) => (
                <SelectItem hideIndicator key={percent} value={String(percent)}>
                  {`${percent}%`}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
      <SettingsRow
        serverScoped
        {...searchableSetting("provider-failover-order")}
        description={gt`Agents that take over, first to last. After the last one it wraps around to the top.`}
        settingKeys={["providerFailover"]}
        control={<AddAgentButton order={failover.order} onChange={setOrder} />}
      >
        <AgentOrderList
          order={failover.order}
          onChange={setOrder}
          ariaLabel={gt`Handoff order, first to last`}
        />
      </SettingsRow>
    </>
  );
}
