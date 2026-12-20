import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { AuthFilesystemWriteScope, type ProjectRuleFile } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useState } from "react";

import type { SidebarProjectGroupMember } from "../../sidebarProjectGrouping";
import { useFilesystemReadAccess } from "../../state/filesystem";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { SettingsRow, SettingsSection } from "./settingsLayout";

/** Fork feature: one `AGENTS.md` every agent reads, with `CLAUDE.md` pointing Claude Code at it. */
export function ProjectRuleFilesSettings({
  members,
}: {
  members: ReadonlyArray<SidebarProjectGroupMember>;
}) {
  const gt = useGT();
  const checkouts = members.filter((member) => !member.isScratch);
  if (checkouts.length === 0) return null;
  return (
    <SettingsSection id="project-rule-files" title={gt`Shared rule files`}>
      <p className="px-3 py-2.5 text-xs text-muted-foreground sm:px-4">
        <T>
          Codex, OpenCode and Antigravity read <code>AGENTS.md</code>. Claude Code reads{" "}
          <code>CLAUDE.md</code>, which loads <code>AGENTS.md</code> with an <code>@AGENTS.md</code>{" "}
          line, so every agent follows the same rules. Files you wrote are never overwritten.
        </T>
      </p>
      {checkouts.map((member) => (
        <CheckoutRuleFiles
          key={member.physicalProjectKey}
          member={member}
          showCheckout={checkouts.length > 1}
        />
      ))}
    </SettingsSection>
  );
}

function CheckoutRuleFiles({
  member,
  showCheckout,
}: {
  member: SidebarProjectGroupMember;
  showCheckout: boolean;
}) {
  const gt = useGT();
  const environmentId = member.environmentId;
  const access = useFilesystemReadAccess(environmentId);
  const canWrite = useEnvironmentScope(environmentId, AuthFilesystemWriteScope);
  const query = useEnvironmentQuery(
    access.canReadFiles
      ? serverEnvironment.projectRuleFilesStatus({ environmentId, input: { projectId: member.id } })
      : null,
  );
  const writeFile = useAtomCommand(serverEnvironment.projectRuleFilesWrite, {
    reportFailure: false,
  });
  const [writing, setWriting] = useState<ProjectRuleFile | null>(null);
  const status = query.data;

  const write = async (file: ProjectRuleFile) => {
    setWriting(file);
    const result = await writeFile({ environmentId, input: { projectId: member.id, file } });
    setWriting(null);
    if (result._tag === "Failure") {
      const error = squashAtomCommandFailure(result);
      toastManager.add({
        type: "error",
        title: gt`Could not write the rule file`,
        ...(error instanceof Error ? { description: error.message } : {}),
      });
    }
    query.refresh();
  };

  const checkoutLabel = showCheckout
    ? `${member.environmentLabel ?? gt`Environment`} · ${member.workspaceRoot}`
    : undefined;

  if (status == null) {
    return (
      <SettingsRow
        title={gt`Rule files`}
        description={query.error ?? checkoutLabel ?? gt`Checking…`}
        control={
          query.error ? (
            <Button size="xs" variant="outline" onClick={query.refresh}>
              <T>Retry</T>
            </Button>
          ) : undefined
        }
      />
    );
  }

  const busy = !canWrite || writing !== null || query.isPending;
  const agentsBadge =
    status.agents === "missing" ? (
      <Badge size="sm" variant="outline">
        <T>Not created</T>
      </Badge>
    ) : status.agents === "managed" ? (
      <Badge size="sm" variant="success">
        <T>Created here</T>
      </Badge>
    ) : (
      <Badge size="sm" variant="outline">
        <T>Your own file</T>
      </Badge>
    );
  const claudeBadge =
    status.claude === "missing" ? (
      <Badge size="sm" variant="outline">
        <T>Not created</T>
      </Badge>
    ) : status.claude === "linked" ? (
      <Badge size="sm" variant="success">
        <T>Reads AGENTS.md</T>
      </Badge>
    ) : (
      <Badge size="sm" variant="warning">
        <T>Does not read AGENTS.md</T>
      </Badge>
    );

  return (
    <>
      {checkoutLabel !== undefined ? (
        <p className="truncate px-3 pt-2 text-xs text-muted-foreground sm:px-4">{checkoutLabel}</p>
      ) : null}
      <SettingsRow
        title={
          <span className="flex min-w-0 items-center gap-2">
            <code className="min-w-0 truncate">AGENTS.md</code>
            {agentsBadge}
          </span>
        }
        description={
          status.agents === "missing"
            ? gt`Creates the rules every agent reads: language, handoff through .ai/HANDOFF.md, and the team roles from your settings. Add the project's own rules below them.`
            : status.agents === "managed"
              ? gt`Update rewrites only the part marked as managed, from your current team settings. Your own rules are kept.`
              : gt`Written by you, so it is left as it is.`
        }
        control={
          status.agents === "custom" ? undefined : (
            <Button
              size="xs"
              variant="outline"
              disabled={busy}
              onClick={() => void write("agents")}
            >
              {status.agents === "missing" ? (
                <T context="verb, creates a file">Create</T>
              ) : (
                <T context="verb, rewrites a file">Update</T>
              )}
            </Button>
          )
        }
      />
      <SettingsRow
        title={
          <span className="flex min-w-0 items-center gap-2">
            <code className="min-w-0 truncate">CLAUDE.md</code>
            {claudeBadge}
          </span>
        }
        description={
          status.claude === "missing"
            ? gt`Creates a CLAUDE.md with one @AGENTS.md line, so Claude Code reads the same rules.`
            : status.claude === "custom"
              ? gt`Adds an @AGENTS.md line at the top. Everything you wrote stays below it, unchanged.`
              : gt`Claude Code reads the same rules as the other agents.`
        }
        control={
          status.claude === "linked" ? undefined : (
            <Button
              size="xs"
              variant="outline"
              disabled={busy}
              onClick={() => void write("claude")}
            >
              {status.claude === "missing" ? (
                <T context="verb, creates a file">Create</T>
              ) : (
                <T>Add @AGENTS.md</T>
              )}
            </Button>
          )
        }
      />
      {!canWrite ? (
        <p className="px-3 py-2 text-xs text-muted-foreground sm:px-4">
          <T>This connection cannot write files on this environment.</T>
        </p>
      ) : null}
    </>
  );
}
