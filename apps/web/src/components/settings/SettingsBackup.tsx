import {
  ClientServerSettingsPatch,
  ClientSettingsPatch,
  ClientSettingsSchema,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { useRef } from "react";

import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { useSearchableSetting } from "./settingsSearch";
import { SettingsRow } from "./settingsLayout";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

/**
 * Credentials, agent and MCP setups, and per-machine paths, devices and project overrides stay out:
 * they hold secrets or only make sense on the machine that saved them.
 */
const EXCLUDED_KEYS = new Set<string>([
  "providerInstances",
  "usageLimitSources",
  "textGenerators",
  "secretProviders",
  "mcpServers",
  "dismissedMcpSignIns",
  "cloudSpeechCredentials",
  "sourceControlHosts",
  "offeredSourceControlProviders",
  "observability",
  "deviceHosts",
  "easDeviceHosts",
  "simlockDeviceHosts",
  "environmentName",
  "environmentIcon",
  "worktreesDirectory",
  "addProjectBaseDirectory",
  "defaultProjectScripts",
  "projectScriptOverrides",
  "projectSettingsOverrides",
  "projectAutoPullOverrides",
  "projectAgentBrowserAccessOverrides",
  "voiceMicrophone",
  "voiceMicrophones",
]);

const BACKUP_FORMAT = "taski-teamcoder-settings";

const BackupFile = Schema.Struct({
  format: Schema.Literal(BACKUP_FORMAT),
  environment: Schema.Unknown,
  device: Schema.Unknown,
});
const decodeBackup = Schema.decodeUnknownOption(Schema.fromJsonString(BackupFile));
const decodeServerPatch = Schema.decodeUnknownOption(ClientServerSettingsPatch);
const decodeClientPatch = Schema.decodeUnknownOption(ClientSettingsPatch);
const encodeServerPatch = Schema.encodeUnknownSync(ClientServerSettingsPatch);
const encodeClientPatch = Schema.encodeUnknownSync(ClientSettingsPatch);
const encodeBackup = Schema.encodeSync(Schema.fromJsonString(BackupFile));

function pick(source: object, keys: ReadonlyArray<string>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(source).filter(([key]) => keys.includes(key) && !EXCLUDED_KEYS.has(key)),
  );
}

/** Fork feature: saves this screen's settings to a file without secrets, and restores them. */
export function SettingsBackup() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const fileInput = useRef<HTMLInputElement>(null);

  const backUp = () => {
    const server = encodeServerPatch(pick(settings, Object.keys(ClientServerSettingsPatch.fields)));
    const client = encodeClientPatch(pick(settings, Object.keys(ClientSettingsSchema.fields)));
    const text = encodeBackup({ format: BACKUP_FORMAT, environment: server, device: client });
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "taski-teamcoder-settings.json";
    link.click();
    URL.revokeObjectURL(url);
  };

  const restore = async (file: File) => {
    const backup = decodeBackup(await file.text());
    const server =
      backup._tag === "Some" &&
      typeof backup.value.environment === "object" &&
      backup.value.environment
        ? decodeServerPatch(
            pick(backup.value.environment, Object.keys(ClientServerSettingsPatch.fields)),
          )
        : undefined;
    const client =
      backup._tag === "Some" && typeof backup.value.device === "object" && backup.value.device
        ? decodeClientPatch(pick(backup.value.device, Object.keys(ClientSettingsSchema.fields)))
        : undefined;
    if (server?._tag !== "Some" || client?._tag !== "Some") {
      toastManager.add({
        type: "error",
        title: gt`Settings not restored`,
        description: gt`This file is not a settings backup, or it is from an incompatible version.`,
      });
      return;
    }
    updateSettings({ ...server.value, ...client.value });
    toastManager.add({ type: "success", title: gt`Settings restored` });
  };

  return (
    <SettingsRow
      {...searchableSetting("settings-backup")}
      title={gt`Settings backup`}
      description={gt`Save your settings to a file, or restore them from one. Sign-ins, API keys, agent setups and MCP servers are not included.`}
      control={
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={backUp}>
            {gt`Back up`}
          </Button>
          <Button size="sm" variant="outline" onClick={() => fileInput.current?.click()}>
            {gt`Restore`}
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void restore(file);
            }}
          />
        </div>
      }
    />
  );
}
