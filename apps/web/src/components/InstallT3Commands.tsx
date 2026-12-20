import { T } from "gt-react";
import { cn } from "~/lib/utils";

import { CommandBlock } from "./CommandBlock";

/** Setup steps for another computer: install Taski TeamCoder there, then run `command`. */
export function InstallT3Commands({
  command,
  className,
}: {
  readonly command: string;
  readonly className?: string;
}) {
  return (
    <div className={cn("space-y-2", className)}>
      <p className="text-xs text-muted-foreground">
        <T>Install Taski TeamCoder on that computer from the project repository, then run:</T>
      </p>
      <CommandBlock command={command} />
    </div>
  );
}
