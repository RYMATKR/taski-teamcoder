import type { HTMLAttributes } from "react";

import markUrl from "../../../../assets/ttc/mark-256.png";

/** The Taski TeamCoder mark, drawn in the current text color. */
export function TtcMark({ style, className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      role={props["aria-label"] === undefined ? undefined : "img"}
      {...props}
      className={`inline-block aspect-square ${className ?? ""}`}
      style={{
        backgroundColor: "currentColor",
        maskImage: `url(${markUrl})`,
        WebkitMaskImage: `url(${markUrl})`,
        maskSize: "contain",
        WebkitMaskSize: "contain",
        maskRepeat: "no-repeat",
        WebkitMaskRepeat: "no-repeat",
        maskPosition: "center",
        WebkitMaskPosition: "center",
        ...style,
      }}
    />
  );
}
