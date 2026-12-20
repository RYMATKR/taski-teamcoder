import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useRef, useState } from "react";

import { useProject } from "../../state/entities";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { toastManager } from "../ui/toast";
import { useSearchableSetting } from "./settingsSearch";
import { SettingsRow } from "./settingsLayout";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

/**
 * Fork feature: the organizer project, whose agent maps and tidies every other project, and the
 * address its links to threads start with.
 */
export function TaskiHubSettings({ environmentId }: { environmentId: EnvironmentId }) {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const createHub = useAtomCommand(serverEnvironment.taskiHubCreate, { reportFailure: false });
  const [creating, setCreating] = useState(false);
  const edited = useRef(false);
  const hub = settings.taskiHub;
  const hubProject = useProject(
    hub.projectId === null ? null : { environmentId, projectId: hub.projectId },
  );
  const hubExists = hubProject !== null;

  const create = async () => {
    setCreating(true);
    const result = await createHub({ environmentId, input: {} });
    setCreating(false);
    if (result._tag === "Failure") {
      const error = squashAtomCommandFailure(result);
      toastManager.add({
        type: "error",
        title: gt`Could not create the organizer project`,
        ...(error instanceof Error ? { description: error.message } : {}),
      });
      return;
    }
    toastManager.add({
      type: "success",
      title: gt`Organizer project created`,
      description: gt`It stays at the top of the sidebar. Start a thread there to organize your projects.`,
    });
  };

  return (
    <>
      <SettingsRow
        serverScoped
        {...searchableSetting("taski-hub")}
        description={gt`A project whose agent reads every project and thread, writes their summaries, tidies imported threads with your OK, and keeps a map in Notion. It stays at the top of the sidebar.`}
        settingKeys={["taskiHub"]}
        control={
          <Button
            size="sm"
            variant="outline"
            disabled={creating || hubExists}
            onClick={() => void create()}
          >
            {hubExists ? <T>Created</T> : <T context="verb, creates a project">Create</T>}
          </Button>
        }
      />
      <SettingsRow
        serverScoped
        {...searchableSetting("taski-hub-address")}
        description={gt`Where you open this server's web app, such as its Tailscale address. Links to threads in the map start with it.`}
        settingKeys={["taskiHub"]}
        control={
          <Input
            key={hub.publicBaseUrl}
            size="sm"
            className="w-full sm:w-72"
            aria-label={gt`Server address for links`}
            placeholder="https://"
            defaultValue={hub.publicBaseUrl}
            onChange={() => {
              edited.current = true;
            }}
            onBlur={(event) => {
              const publicBaseUrl = event.currentTarget.value.trim();
              if (edited.current && publicBaseUrl !== hub.publicBaseUrl) {
                updateSettings({ taskiHub: { ...hub, publicBaseUrl } });
              }
              edited.current = false;
            }}
          />
        }
      />
    </>
  );
}
