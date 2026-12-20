import { withoutGroup } from "@t3tools/shared/projectPlacement";
import { T, useGT } from "gt-react";
import { useRef } from "react";

import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { useSearchableSetting } from "./settingsSearch";
import { SettingsRow } from "./settingsLayout";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

/** Fork feature: rename or delete the coordination groups made from the sidebar. */
export function CoordinationGroupsSettings() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const edited = useRef(false);
  const groups = settings.coordinationGroups;
  if (groups.length === 0) return null;

  return (
    <>
      {groups.map((group, index) => (
        <SettingsRow
          key={group.id}
          serverScoped
          title={gt`Coordination group`}
          {...(index === 0 ? searchableSetting("coordination-groups") : {})}
          description={
            index === 0
              ? gt`Coordination groups. Create one from the sidebar's project menu, then move projects into it from their right-click menu. Deleting a group keeps its projects and threads.`
              : undefined
          }
          settingKeys={["coordinationGroups", "projectPlacement"]}
          control={
            <div className="flex w-full items-center gap-2 sm:w-80">
              <Input
                key={group.name}
                size="sm"
                aria-label={gt`Group name`}
                defaultValue={group.name}
                onChange={() => {
                  edited.current = true;
                }}
                onBlur={(event) => {
                  const name = event.currentTarget.value.trim();
                  if (edited.current && name !== "" && name !== group.name) {
                    updateSettings({
                      coordinationGroups: groups.map((entry) =>
                        entry.id === group.id ? { ...entry, name } : entry,
                      ),
                    });
                  }
                  edited.current = false;
                }}
              />
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  updateSettings({
                    coordinationGroups: groups.filter((entry) => entry.id !== group.id),
                    projectPlacement: withoutGroup(settings, group.id),
                  })
                }
              >
                <T>Delete</T>
              </Button>
            </div>
          }
        />
      ))}
    </>
  );
}
