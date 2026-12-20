import * as Schema from "effect/Schema";

import { ThreadId } from "./baseSchemas.ts";

/** Fork feature: a thread written out as Markdown, to read or to continue outside T3. */
export const ThreadExportInput = Schema.Struct({ threadId: ThreadId });
export type ThreadExportInput = typeof ThreadExportInput.Type;

export const ThreadMarkdownExport = Schema.Struct({
  fileName: Schema.String,
  markdown: Schema.String,
});
export type ThreadMarkdownExport = typeof ThreadMarkdownExport.Type;

/** Where the handoff file was written, inside the thread's workspace. */
export const ThreadHandoffWritten = Schema.Struct({ path: Schema.String });
export type ThreadHandoffWritten = typeof ThreadHandoffWritten.Type;

export class ThreadExportError extends Schema.TaggedError<ThreadExportError>()(
  "ThreadExportError",
  { message: Schema.String },
) {}
