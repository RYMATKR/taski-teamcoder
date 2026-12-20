import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useRef } from "react";

import type { SidebarProjectGroupMember } from "../../sidebarProjectGrouping";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { Textarea } from "../ui/textarea";
import { toastManager } from "../ui/toast";
import { SettingsRow, SettingsSection } from "./settingsLayout";

/** Fork feature: a short description of the project, read by the organizer project's agent. */
export function ProjectOverviewSettings({
  members,
}: {
  members: ReadonlyArray<SidebarProjectGroupMember>;
}) {
  const gt = useGT();
  const checkouts = members.filter((member) => !member.isScratch);
  if (checkouts.length === 0) return null;
  return (
    <SettingsSection id="project-overview-text" title={gt`Overview`}>
      {checkouts.map((member) => (
        <CheckoutOverview
          key={member.physicalProjectKey}
          member={member}
          showCheckout={checkouts.length > 1}
        />
      ))}
    </SettingsSection>
  );
}

function CheckoutOverview({
  member,
  showCheckout,
}: {
  member: SidebarProjectGroupMember;
  showCheckout: boolean;
}) {
  const gt = useGT();
  const environmentId = member.environmentId;
  const canWrite = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const query = useEnvironmentQuery(
    serverEnvironment.projectOverviewRead({ environmentId, input: { projectId: member.id } }),
  );
  const write = useAtomCommand(serverEnvironment.projectOverviewWrite, { reportFailure: false });
  const edited = useRef(false);
  const overview = query.data?.overview;

  const save = async (text: string) => {
    const result = await write({ environmentId, input: { projectId: member.id, overview: text } });
    if (result._tag === "Failure") {
      const error = squashAtomCommandFailure(result);
      toastManager.add({
        type: "error",
        title: gt`Could not save the overview`,
        ...(error instanceof Error ? { description: error.message } : {}),
      });
    }
    query.refresh();
  };

  return (
    <SettingsRow
      title={showCheckout ? (member.environmentLabel ?? gt`Environment`) : gt`Project overview`}
      description={
        query.error ??
        (showCheckout
          ? member.workspaceRoot
          : gt`What this project is for and how it relates to others. The organizer project's agent reads it and can write it.`)
      }
    >
      <div className="mt-3 max-w-2xl pb-3.5">
        <Textarea
          key={overview ?? "loading"}
          aria-label={gt`Project overview`}
          rows={3}
          disabled={!canWrite || overview === undefined}
          defaultValue={overview ?? ""}
          onChange={() => {
            edited.current = true;
          }}
          onBlur={(event) => {
            const text = event.target.value.trim();
            if (edited.current && text !== (overview ?? "")) void save(text);
            edited.current = false;
          }}
        />
      </div>
    </SettingsRow>
  );
}
