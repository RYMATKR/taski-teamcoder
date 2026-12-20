import { describe, expect, it } from "@effect/vitest";

import { acpSessionPath, antigravityHistory, openCodeHistory } from "./ExternalSessionImporter.ts";

const exported = JSON.stringify({
  info: { id: "ses_1" },
  messages: [
    { type: "user", text: "Make a page", time: { created: 1_785_571_539_311 } },
    {
      type: "assistant",
      time: { created: 1_785_571_539_327 },
      content: [
        { type: "reasoning", text: "Plan the page." },
        { type: "text", text: "Writing it." },
        {
          type: "tool",
          name: "write",
          state: { status: "completed", input: { filePath: "index.html" }, output: "Wrote file" },
        },
      ],
    },
  ],
});

describe("antigravityHistory", () => {
  it("joins replayed chunks into messages and attaches tool output", () => {
    const updates = [
      { sessionUpdate: "user_message_chunk", content: { type: "text", text: "Check the " } },
      { sessionUpdate: "user_message_chunk", content: { type: "text", text: "server" } },
      { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Use ssh." } },
      {
        sessionUpdate: "tool_call",
        toolCallId: "call_1",
        title: "ssh host uptime",
        rawInput: { CommandLine: "ssh host uptime" },
        status: "pending",
      },
      {
        sessionUpdate: "tool_call_update",
        toolCallId: "call_1",
        content: [{ type: "content", content: { type: "text", text: "up 3 days" } }],
      },
      { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "It is up." } },
      { sessionUpdate: "usage_update", used: 1, size: 2 },
    ];
    const at = "2026-12-09T14:16:00Z";
    expect(
      antigravityHistory(updates, "complete", at).map(({ role, text, output }) => ({
        role,
        text,
        output,
      })),
    ).toStrictEqual([
      { role: "user", text: "Check the server", output: undefined },
      { role: "reasoning", text: "Use ssh.", output: undefined },
      { role: "tool", text: "ssh host uptime", output: "up 3 days" },
      { role: "assistant", text: "It is up.", output: undefined },
    ]);
    expect(antigravityHistory(updates, "light", at).map(({ role }) => role)).toStrictEqual([
      "user",
      "assistant",
    ]);
  });

  it("reads the Windows cwd ACP reports", () => {
    expect(acpSessionPath("/c%3A/Users/me/project")).toBe("c:/Users/me/project");
    expect(acpSessionPath("/home/me/project")).toBe("/home/me/project");
  });
});

describe("openCodeHistory", () => {
  it("keeps reasoning and tool runs only in a complete import", () => {
    expect(
      openCodeHistory(exported, "complete")?.map(({ role, text, output }) => ({
        role,
        text,
        output,
      })),
    ).toStrictEqual([
      { role: "user", text: "Make a page", output: undefined },
      { role: "reasoning", text: "Plan the page.", output: undefined },
      { role: "assistant", text: "Writing it.", output: undefined },
      { role: "tool", text: "write: index.html", output: "Wrote file" },
    ]);
    expect(openCodeHistory(exported, "light")?.map(({ role }) => role)).toStrictEqual([
      "user",
      "assistant",
    ]);
    expect(openCodeHistory("not json", "complete")).toBeNull();
  });
});
