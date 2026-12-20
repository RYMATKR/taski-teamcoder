import { CommandId, MessageId, type RunId, type ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import { forkParked } from "../serverActivation.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ThreadManagement from "./ThreadManagementService.ts";

interface Watch {
  readonly orchestratorThreadId: ThreadId;
  readonly title: string;
}

// Fork feature: in memory on purpose; a restart drops pending notices and the orchestrator
// falls back to t3_thread_wait.
const watches = new Map<RunId, Watch>();

export const watchRunForOrchestrator = (runId: RunId, watch: Watch) => {
  watches.set(runId, watch);
};

export const completionNotice = (title: string, status: string) =>
  `プロジェクトのスレッド「${title}」の作業が終わりました（${status}）。t3_thread_read で結果を確かめ、ユーザーに報告してください。`;

export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const orchestrator = yield* Orchestrator.OrchestratorV2;
    const threads = yield* ThreadManagement.ThreadManagementService;
    yield* forkParked(
      Stream.runForEach(orchestrator.streamDomainEvents, (event) => {
        if (event.type !== "run.updated") return Effect.void;
        const run = event.payload;
        const watch = watches.get(run.id);
        if (watch === undefined || !ThreadManagement.isTerminalRunStatus(run.status))
          return Effect.void;
        watches.delete(run.id);
        const id = `coord-done:${run.id}`;
        return threads
          .dispatch({
            type: "message.dispatch",
            commandId: CommandId.make(id),
            messageId: MessageId.make(id),
            threadId: watch.orchestratorThreadId,
            text: completionNotice(watch.title, run.status),
            attachments: [],
            dispatchMode: { type: "queue_after_active" },
            createdBy: "agent",
            creationSource: "server",
          })
          .pipe(
            Effect.catchCause((cause) =>
              Effect.logWarning("orchestration-v2.coordinator-notice.dispatch-failed", {
                runId: run.id,
                cause,
              }),
            ),
          );
      }),
    );
  }),
);
