import { describe, expect, it } from "vite-plus/test";

import { completionNotice } from "./CoordinatorCompletionWatch.ts";

describe("completionNotice", () => {
  it("names the thread and the outcome and points at t3_thread_read", () => {
    const notice = completionNotice("API 修正", "completed");
    expect(notice).toContain("「API 修正」");
    expect(notice).toContain("completed");
    expect(notice).toContain("t3_thread_read");
  });
});
