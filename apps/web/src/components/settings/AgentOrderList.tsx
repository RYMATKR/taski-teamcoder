import { type ModelSelection } from "@t3tools/contracts";
import { pickModelSelection } from "@t3tools/shared/model";
import { T, useGT } from "gt-react";
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, XIcon } from "lucide-react";

import { getCustomModelOptionsByInstance } from "../../modelSelection";
import { providerInstanceEntriesFor } from "../../providerInstances";
import { useEnvironmentProviders, useEnvironments } from "../../state/environments";
import { EMPTY_SERVER_PROVIDERS } from "../../state/server";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { Button } from "../ui/button";
import { useSettingsScope } from "./SettingsScopeContext";
import { SETTINGS_PICKER_TRIGGER_CLASSNAME } from "./settingsLayout";
import { useScopedSettings } from "./useScopedSettings";

type AgentOrder = ReadonlyArray<ModelSelection>;

function moveEntry(order: AgentOrder, index: number, steps: number): AgentOrder {
  const to = index + steps;
  if (index < 0 || index >= order.length || to < 0 || to >= order.length) return order;
  const next = [...order];
  const [entry] = next.splice(index, 1);
  next.splice(to, 0, entry!);
  return next;
}

/** Providers and picker entries of the environment the settings page is editing. */
function useAgentPicker() {
  const { target } = useSettingsScope();
  const settings = useScopedSettings();
  const { environments } = useEnvironments();
  const providersByEnvironment = useEnvironmentProviders();
  const representative = target
    ? environments.find((environment) => environment.environmentId === target.environmentId)
    : undefined;
  const providers =
    (representative?.serverConfig
      ? providersByEnvironment.get(representative.environmentId)
      : undefined) ?? EMPTY_SERVER_PROVIDERS;
  const entries = providerInstanceEntriesFor(providers, settings, target?.projectId ?? null);
  return { environmentId: representative?.environmentId ?? null, settings, providers, entries };
}

/** Adds the first agent not yet in the list, with its first model. */
export function AddAgentButton(props: {
  readonly order: AgentOrder;
  readonly onChange: (order: AgentOrder) => void;
}) {
  const { entries } = useAgentPicker();
  const unused = entries.find(
    (entry) => !props.order.some((selection) => selection.instanceId === entry.instanceId),
  );
  const model = unused?.models[0]?.slug;
  return (
    <Button
      type="button"
      size="xs"
      variant="outline"
      disabled={!unused || !model}
      onClick={() => {
        if (unused && model)
          props.onChange([...props.order, { instanceId: unused.instanceId, model }]);
      }}
    >
      <PlusIcon className="size-3.5" />
      <T>Add agent</T>
    </Button>
  );
}

/** An ordered list of agents and models. Each agent and model appears once. */
export function AgentOrderList(props: {
  readonly order: AgentOrder;
  readonly onChange: (order: AgentOrder) => void;
  readonly ariaLabel: string;
}) {
  const gt = useGT();
  const { environmentId, settings, providers, entries } = useAgentPicker();
  const { order, onChange } = props;
  if (order.length === 0) return null;
  return (
    <ol
      aria-label={props.ariaLabel}
      className="mt-2 divide-y divide-border/60 rounded-lg border border-border/60"
    >
      {order.map((selection, index) => {
        const name =
          entries.find((entry) => entry.instanceId === selection.instanceId)?.displayName ??
          selection.instanceId;
        return (
          <li
            key={`${selection.instanceId}:${selection.model}`}
            className="flex items-center gap-2 py-1.5 ps-3 pe-1.5"
          >
            <span className="w-4 text-xs tabular-nums text-muted-foreground">{index + 1}</span>
            <span className="min-w-0 flex-1">
              <ProviderModelPicker
                environmentId={environmentId}
                activeInstanceId={selection.instanceId}
                model={selection.model}
                lockedProvider={null}
                instanceEntries={entries}
                modelOptionsByInstance={getCustomModelOptionsByInstance(
                  settings,
                  providers,
                  selection.instanceId,
                  selection.model,
                )}
                triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
                triggerAriaLabel={gt`Agent ${{ position: index + 1 }}`}
                onInstanceModelChange={(instanceId, model) => {
                  const taken = order.some(
                    (other, position) =>
                      position !== index &&
                      other.instanceId === instanceId &&
                      other.model === model,
                  );
                  if (taken) return;
                  onChange(
                    order.map((current, position) =>
                      position === index ? pickModelSelection(current, instanceId, model) : current,
                    ),
                  );
                }}
              />
            </span>
            <span className="flex items-center gap-0.5">
              <Button
                type="button"
                size="icon-xs"
                variant="ghost-muted"
                disabled={index === 0}
                aria-label={gt`Move ${{ name }} up`}
                onClick={() => onChange(moveEntry(order, index, -1))}
              >
                <ArrowUpIcon />
              </Button>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost-muted"
                disabled={index === order.length - 1}
                aria-label={gt`Move ${{ name }} down`}
                onClick={() => onChange(moveEntry(order, index, 1))}
              >
                <ArrowDownIcon />
              </Button>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`Remove ${{ name }}`}
                onClick={() => onChange(order.filter((_, position) => position !== index))}
              >
                <XIcon />
              </Button>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
