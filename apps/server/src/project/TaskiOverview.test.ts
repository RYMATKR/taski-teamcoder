import { describe, expect, it } from "@effect/vitest";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

import {
  coordinatorAgentsFile,
  hubAgentsFile,
  threadOverviewStatus,
  threadUrl,
} from "./TaskiOverview.ts";

describe("TaskiOverview", () => {
  it("builds thread links only once the server's address is set", () => {
    const environmentId = EnvironmentId.make("env-1");
    const threadId = ThreadId.make("thread:a");
    expect(threadUrl("", environmentId, threadId)).toBeNull();
    expect(threadUrl("https://pc.example.ts.net/", environmentId, threadId)).toBe(
      "https://pc.example.ts.net/env-1/thread%3Aa",
    );
  });

  it("reads pinned before settled, and a snooze only while it lasts", () => {
    const now = DateTime.toEpochMillis(DateTime.makeUnsafe("2026-12-11T00:00:00Z"));
    const later = DateTime.makeUnsafe("2026-12-12T00:00:00Z");
    const earlier = DateTime.makeUnsafe("2026-12-10T00:00:00Z");
    const base = { pinnedAt: null, settledOverride: null, snoozedUntil: null } as const;
    expect(
      threadOverviewStatus({ ...base, pinnedAt: earlier, settledOverride: "settled" }, now),
    ).toBe("pinned");
    expect(threadOverviewStatus({ ...base, settledOverride: "settled" }, now)).toBe("settled");
    expect(threadOverviewStatus({ ...base, snoozedUntil: later }, now)).toBe("snoozed");
    expect(threadOverviewStatus({ ...base, snoozedUntil: earlier }, now)).toBe("active");
  });

  it("tells the organizer to ask before changing threads and keeps the shared block", () => {
    const file = hubAgentsFile("<!-- taski:begin -->\nblock\n<!-- taski:end -->");
    expect(file).toContain("ユーザーの OK をもらってから");
    expect(file).toContain("<!-- taski:begin -->");
  });

  it("tells an orchestrator to stay in its group and to ask before directing work", () => {
    const file = coordinatorAgentsFile({ groupName: "App", block: "<!-- taski:begin -->" });
    expect(file).toContain("司令塔: App");
    expect(file).toContain("このグループのプロジェクト（子を含む）だけ");
    expect(file).toContain("OK をもらってから送る");
  });
});
