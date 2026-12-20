import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { toastManager } from "../ui/toast";

/** Fork feature: names a new coordination group, which is created with its orchestrator project. */
export function CreateCoordinationGroupDialog(props: {
  environmentId: EnvironmentId;
  onClose: () => void;
}) {
  const gt = useGT();
  const create = useAtomCommand(serverEnvironment.coordinationGroupCreate, {
    reportFailure: false,
  });
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const trimmed = name.trim();

  const submit = async () => {
    if (trimmed === "" || submitting) return;
    setSubmitting(true);
    const result = await create({ environmentId: props.environmentId, input: { name: trimmed } });
    setSubmitting(false);
    if (result._tag === "Failure") {
      const error = squashAtomCommandFailure(result);
      toastManager.add({
        type: "error",
        title: gt`Could not create the orchestrator project`,
        ...(error instanceof Error ? { description: error.message } : {}),
      });
      return;
    }
    toastManager.add({
      type: "success",
      title: gt`Orchestrator project created`,
      description: gt`Move projects into the group from their right-click menu.`,
    });
    props.onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <DialogPopup className="sm:max-w-md">
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              <T>Create orchestrator project</T>
            </DialogTitle>
            <DialogDescription>
              <T>
                Makes a group with an orchestrator thread that directs the projects you put in it.
              </T>
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <Input
              autoFocus
              aria-label={gt`Group name`}
              placeholder={gt`Group name`}
              value={name}
              onChange={(event) => setName(event.currentTarget.value)}
            />
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={props.onClose}>
              <T>Cancel</T>
            </Button>
            <Button type="submit" disabled={trimmed === "" || submitting}>
              <T>Create</T>
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
