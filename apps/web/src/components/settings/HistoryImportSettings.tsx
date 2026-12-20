import type { HistoryImportSettings as HistoryImportPreferences } from "@t3tools/contracts";
import { useGT } from "gt-react";

import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { useSearchableSetting } from "./settingsSearch";
import { SettingsRow } from "./settingsLayout";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

const WINDOW_OPTIONS = ["7", "30", "90", "all"] as const;

/** Fork feature: how far back and how completely the history import reads conversations. */
export function HistoryImportSettings() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const historyImport = settings.historyImport;
  const save = (patch: Partial<HistoryImportPreferences>) =>
    updateSettings({ historyImport: { ...historyImport, ...patch } });
  const windowLabel = (value: (typeof WINDOW_OPTIONS)[number]) =>
    value === "all" ? gt`Everything` : gt`Last ${value} days`;
  const windowValue = historyImport.windowDays === null ? "all" : String(historyImport.windowDays);
  const modeLabel = (mode: HistoryImportPreferences["mode"]) =>
    mode === "complete" ? gt`Complete` : gt`Light`;

  return (
    <>
      <SettingsRow
        serverScoped
        {...searchableSetting("history-import-window")}
        description={gt`How far back to import conversations.`}
        settingKeys={["historyImport"]}
        control={
          <Select
            value={windowValue}
            onValueChange={(value) => {
              if (value === "all") save({ windowDays: null });
              else if (value !== null) save({ windowDays: Number(value) });
            }}
          >
            <SelectTrigger size="sm" aria-label={gt`Import period`}>
              <SelectValue>
                {WINDOW_OPTIONS.includes(windowValue as (typeof WINDOW_OPTIONS)[number])
                  ? windowLabel(windowValue as (typeof WINDOW_OPTIONS)[number])
                  : gt`Last ${windowValue} days`}
              </SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {WINDOW_OPTIONS.map((value) => (
                <SelectItem hideIndicator key={value} value={value}>
                  {windowLabel(value)}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
      <SettingsRow
        serverScoped
        {...searchableSetting("history-import-mode")}
        description={gt`Light keeps the latest 200 messages of each conversation. Complete keeps every message and the commands and file edits the agent ran.`}
        settingKeys={["historyImport"]}
        control={
          <Select
            value={historyImport.mode}
            onValueChange={(value) => {
              if (value === "light" || value === "complete") save({ mode: value });
            }}
          >
            <SelectTrigger size="sm" aria-label={gt`Import mode`}>
              <SelectValue>{modeLabel(historyImport.mode)}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {(["light", "complete"] as const).map((mode) => (
                <SelectItem hideIndicator key={mode} value={mode}>
                  {modeLabel(mode)}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
    </>
  );
}
