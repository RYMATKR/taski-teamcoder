import { describe, expect, it } from "@effect/vitest";

import { threadMarkdown } from "./ThreadExportService.ts";

describe("threadMarkdown", () => {
  it("writes the conversation, folds commands in a fence their output cannot close, and lists what is left", () => {
    const base = { threadId: "t", runOrdinal: 1, createdAt: "2026-01-01T00:00:00.000Z" };
    const markdown = threadMarkdown({
      title: "Fix login",
      projectTitle: "app",
      workspace: "/w/app",
      agent: "Claude / opus",
      exportedAt: "2026-01-02T00:00:00.000Z",
      items: [
        { ...base, id: "1", type: "user_message", text: "Fix the login" },
        {
          ...base,
          id: "2",
          type: "command_execution",
          input: "cat README.md",
          output: "```js\ncode\n```",
        },
        {
          ...base,
          id: "3",
          type: "file_change",
          fileName: "src/login.ts",
          additions: 3,
          deletions: 1,
        },
        { ...base, id: "4", type: "assistant_message", text: "Fixed." },
        {
          ...base,
          id: "5",
          type: "todo_list",
          planId: "p",
          steps: [
            { id: "a", text: "Fix login", status: "completed" },
            { id: "b", text: "Add a test", status: "pending" },
          ],
        },
      ] as never,
    });
    expect(markdown).toContain("### User\n\nFix the login");
    expect(markdown).toContain("<details><summary>Ran: cat README.md</summary>");
    expect(markdown).toContain("````\n```js\ncode\n```\n````");
    expect(markdown).toContain("- `src/login.ts` (+3 −1)");
    expect(markdown).toContain("## Unfinished steps\n\n- [ ] Add a test\n");
    expect(markdown).not.toContain("- [ ] Fix login");
  });
});
