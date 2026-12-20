/**
 * Fork feature: push notifications to browsers and home-screen apps without T3 Connect.
 * Each thread's awareness state (the one the official app's alerts use) is watched, and a
 * subscribed device hears about approvals, input requests, completions, failures and handoffs.
 */
import {
  type EnvironmentId,
  type PushNotificationSettings,
  type ThreadId,
  type WebPushConfig,
  WebPushError,
  type WebPushSubscriptionInput,
} from "@t3tools/contracts";
import { projectThreadAwarenessV2 } from "@t3tools/shared/agentAwareness";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import { resolveThreadCoordination } from "@t3tools/shared/projectSettings";
import { selectProviderFailoverTarget } from "@t3tools/shared/usageLimits";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

import { ServerConfig } from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import {
  makeAgentAwarenessPublishWorker,
  shouldPublishAgentAwarenessEvent,
} from "../relay/AgentAwarenessRelay.ts";
import { forkParked } from "../serverActivation.ts";
import * as ServerSettings from "../serverSettings.ts";
import { encryptPushPayload, generateVapidKeys, vapidAuthorization } from "./webPushCrypto.ts";

/** The service worker turns `kind` into words in the device's own language. */
const PushMessage = Schema.Struct({
  kind: Schema.Literals([
    "approval",
    "input",
    "completed",
    "failed",
    "usage_limit",
    "handoff",
    "test",
  ]),
  title: Schema.String,
  project: Schema.optional(Schema.String),
  url: Schema.String,
  from: Schema.optional(Schema.String),
  to: Schema.optional(Schema.String),
});
type PushMessage = typeof PushMessage.Type;
export type PushKind = PushMessage["kind"];
const encodeMessage = Schema.encodeEffect(Schema.fromJsonString(PushMessage));

const StoredSubscription = Schema.Struct({
  endpoint: Schema.String,
  keys: Schema.Struct({ p256dh: Schema.String, auth: Schema.String }),
  label: Schema.String,
  createdAt: Schema.String,
});
type StoredSubscription = typeof StoredSubscription.Type;

const StoreFile = Schema.Struct({
  vapid: Schema.Struct({ publicKey: Schema.String, privateKeyPem: Schema.String }),
  subscriptions: Schema.Array(StoredSubscription),
});
type StoreFile = typeof StoreFile.Type;
const StoreJson = Schema.fromJsonString(StoreFile);
const decodeStore = Schema.decodeUnknownOption(StoreJson);
const encodeStore = Schema.encodeEffect(StoreJson);
const isWebPushError = Schema.is(WebPushError);

// Push services want a contact; a generic one keeps the owner's identity out of every request.
const VAPID_SUBJECT = "mailto:taski-teamcoder@users.noreply.github.com";

export class WebPushService extends Context.Service<
  WebPushService,
  {
    readonly getConfig: Effect.Effect<WebPushConfig, WebPushError>;
    readonly subscribe: (
      input: WebPushSubscriptionInput,
    ) => Effect.Effect<WebPushConfig, WebPushError>;
    readonly unsubscribe: (endpoint: string) => Effect.Effect<WebPushConfig, WebPushError>;
    readonly test: (
      endpoint: string,
    ) => Effect.Effect<{ readonly delivered: boolean }, WebPushError>;
  }
>()("t3/notifications/WebPushService") {}

/** What a thread's state is worth telling the user, or null. */
function pushKindFor(input: {
  readonly phase: string;
  readonly lastErrorClass: string | null | undefined;
}): PushKind | null {
  switch (input.phase) {
    case "waiting_for_approval":
      return "approval";
    case "waiting_for_input":
      return "input";
    case "completed":
      return "completed";
    case "failed":
      return input.lastErrorClass === "usage_limit" ? "usage_limit" : "failed";
    default:
      return null;
  }
}

function enabledFor(kind: PushKind, preferences: PushNotificationSettings): boolean {
  switch (kind) {
    case "approval":
    case "input":
      return preferences.approvals;
    case "completed":
      return preferences.completions;
    case "failed":
    case "usage_limit":
      return preferences.failures;
    case "handoff":
      return preferences.handoffs;
    case "test":
      return true;
  }
}

const make = Effect.gen(function* () {
  const config = yield* ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const http = yield* HttpClient.HttpClient;
  const settings = yield* ServerSettings.ServerSettingsService;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const projects = yield* ProjectService.ProjectService;
  const providerRegistry = yield* ProviderRegistry.ProviderRegistry;
  const serverEnvironment = yield* ServerEnvironment.ServerEnvironment;
  const environmentId: EnvironmentId = yield* serverEnvironment.getEnvironmentId;
  const storePath = path.join(config.secretsDir, "web-push.json");
  const lock = yield* Semaphore.make(1);

  const writeStore = Effect.fn("WebPushService.writeStore")(function* (store: StoreFile) {
    yield* fs.makeDirectory(config.secretsDir, { recursive: true });
    const contents = yield* encodeStore(store);
    yield* writeFileStringAtomically({ filePath: storePath, contents }).pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(Path.Path, path),
    );
  });
  const readStore = Effect.gen(function* () {
    const raw = yield* fs.readFileString(storePath).pipe(Effect.option);
    const stored = Option.flatMap(raw, decodeStore);
    if (Option.isSome(stored)) return stored.value;
    const fresh: StoreFile = { vapid: generateVapidKeys(), subscriptions: [] };
    yield* writeStore(fresh);
    return fresh;
  });
  const updateStore = <A>(change: (store: StoreFile) => readonly [StoreFile, A]) =>
    lock.withPermits(1)(
      Effect.gen(function* () {
        const [next, result] = change(yield* readStore);
        yield* writeStore(next);
        return result;
      }),
    );
  const configOf = (store: StoreFile): WebPushConfig => ({
    publicKey: store.vapid.publicKey,
    devices: store.subscriptions.map(({ endpoint, label, createdAt }) => ({
      endpoint,
      label,
      createdAt,
    })),
  });
  const failWith = (message: string) => (cause: unknown) =>
    Effect.logWarning("web-push", { message, cause }).pipe(
      Effect.andThen(Effect.fail(new WebPushError({ message }))),
    );

  /** Sends to one subscription; "gone" when the push service has dropped it for good. */
  const deliver = Effect.fn("WebPushService.deliver")(
    function* (store: StoreFile, subscription: StoredSubscription, message: PushMessage) {
      const nowSeconds = Math.floor((yield* Clock.currentTimeMillis) / 1000);
      const payload = yield* encodeMessage(message);
      const request = HttpClientRequest.post(subscription.endpoint).pipe(
        HttpClientRequest.setHeaders({
          authorization: vapidAuthorization({
            keys: store.vapid,
            endpoint: subscription.endpoint,
            subject: VAPID_SUBJECT,
            nowSeconds,
          }),
          "content-encoding": "aes128gcm",
          ttl: String(24 * 60 * 60),
          urgency: message.kind === "completed" ? "normal" : "high",
        }),
        HttpClientRequest.bodyUint8Array(
          encryptPushPayload(new TextEncoder().encode(payload), subscription.keys),
          "application/octet-stream",
        ),
      );
      const response = yield* http.execute(request).pipe(
        Effect.timeout("15 seconds"),
        // A long-lived server sometimes stalls connecting to the push service; a fresh try works.
        Effect.retry({ times: 2 }),
        // Endpoints carry per-device tokens; keep them out of spans.
        Effect.provideService(HttpClient.TracerDisabledWhen, () => true),
      );
      if (response.status === 404 || response.status === 410) return "gone" as const;
      if (response.status >= 300) {
        yield* Effect.logWarning("web-push.delivery-failed", {
          status: response.status,
          host: new URL(subscription.endpoint).host,
        });
        return "failed" as const;
      }
      return "delivered" as const;
    },
    Effect.catchCause((cause) =>
      Effect.logWarning("web-push.delivery-error", { cause }).pipe(Effect.as("failed" as const)),
    ),
  );

  const broadcast = Effect.fn("WebPushService.broadcast")(function* (message: PushMessage) {
    const store = yield* lock.withPermits(1)(readStore);
    if (store.subscriptions.length === 0) return;
    const results = yield* Effect.forEach(
      store.subscriptions,
      (subscription) =>
        deliver(store, subscription, message).pipe(
          Effect.map((result) => ({ endpoint: subscription.endpoint, result })),
        ),
      { concurrency: "unbounded" },
    );
    const gone = new Set(results.filter((r) => r.result === "gone").map((r) => r.endpoint));
    if (gone.size === 0) return;
    yield* updateStore((current) => [
      {
        ...current,
        subscriptions: current.subscriptions.filter((s) => !gone.has(s.endpoint)),
      },
      undefined,
    ]);
  });

  // Per thread: the last alert sent, and the agent last seen, to spot handoffs.
  const lastAlert = yield* Ref.make(new Map<ThreadId, string>());
  const lastInstance = yield* Ref.make(new Map<ThreadId, string>());
  const startedAt = yield* Clock.currentTimeMillis;

  const notifyThread = Effect.fn("WebPushService.notifyThread")(
    function* (threadId: ThreadId) {
      const preferences = yield* settings.getSettings;
      const thread = (yield* threads.getAgentAwarenessSnapshot(threadId)).threads[0];
      if (thread === undefined || thread.archivedAt !== null) return;
      // Nothing from before this server started: a restart must not replay old alerts.
      if (DateTime.toEpochMillis(thread.updatedAt) <= startedAt) return;
      const project = yield* projects.getById(thread.projectId);
      if (Option.isNone(project)) return;
      const base = {
        title: thread.title,
        project: project.value.title,
        url: `/${environmentId}/${thread.id}`,
      };
      const providers = yield* providerRegistry.getProviders;
      const nameOf = (instanceId: string) =>
        providers.find((provider) => provider.instanceId === instanceId)?.displayName ?? instanceId;

      const instance = thread.modelSelection.instanceId;
      const previous = (yield* Ref.get(lastInstance)).get(thread.id);
      yield* Ref.update(lastInstance, (map) => new Map(map).set(thread.id, instance));
      if (previous !== undefined && previous !== instance && preferences.pushNotifications.handoffs)
        yield* broadcast({
          kind: "handoff",
          ...base,
          from: nameOf(previous),
          to: nameOf(instance),
        });

      const state = projectThreadAwarenessV2({ environmentId, project: project.value, thread });
      if (state === null) return;
      const kind = pushKindFor({ phase: state.phase, lastErrorClass: thread.lastErrorClass });
      if (kind === null) return;
      const key = `${state.phase}:${state.updatedAt}`;
      if ((yield* Ref.get(lastAlert)).get(thread.id) === key) return;
      yield* Ref.update(lastAlert, (map) => new Map(map).set(thread.id, key));
      if (!enabledFor(kind, preferences.pushNotifications)) return;
      // When another agent is about to take over, the handoff alert says so instead.
      const failover = resolveThreadCoordination(
        preferences,
        thread.projectId,
        thread.id,
      ).providerFailover;
      if (kind === "usage_limit" && failover.enabled) {
        const target = selectProviderFailoverTarget({
          current: thread.modelSelection,
          order: failover.order,
          providers,
          now: yield* Clock.currentTimeMillis,
          thresholdPercent: failover.thresholdPercent,
          settings: preferences,
          projectId: thread.projectId,
        });
        if (target !== null) return;
      }
      yield* broadcast({ kind, ...base });
    },
    Effect.catchCause((cause) => Effect.logWarning("web-push.notify-failed", { cause })),
  );

  const worker = yield* makeAgentAwarenessPublishWorker(notifyThread);
  yield* forkParked(
    Stream.runForEach(threads.streamDomainEvents, (event) =>
      shouldPublishAgentAwarenessEvent(event) ? worker.enqueue(event.threadId) : Effect.void,
    ),
  );

  return WebPushService.of({
    getConfig: lock
      .withPermits(1)(readStore)
      .pipe(Effect.map(configOf), Effect.catchCause(failWith("Could not read push settings."))),
    subscribe: Effect.fn("WebPushService.subscribe")(
      function* (input: WebPushSubscriptionInput) {
        const createdAt = DateTime.formatIso(yield* DateTime.now);
        return yield* updateStore((store) => {
          const next = {
            ...store,
            subscriptions: [
              ...store.subscriptions.filter((s) => s.endpoint !== input.endpoint),
              {
                endpoint: input.endpoint,
                keys: { p256dh: input.keys.p256dh, auth: input.keys.auth },
                label: input.label?.trim() || "Browser",
                createdAt,
              },
            ],
          };
          return [next, configOf(next)] as const;
        });
      },
      Effect.catchCause(failWith("Could not save this device.")),
    ),
    unsubscribe: Effect.fn("WebPushService.unsubscribe")(
      function* (endpoint: string) {
        return yield* updateStore((store) => {
          const next = {
            ...store,
            subscriptions: store.subscriptions.filter((s) => s.endpoint !== endpoint),
          };
          return [next, configOf(next)] as const;
        });
      },
      Effect.catchCause(failWith("Could not remove this device.")),
    ),
    test: Effect.fn("WebPushService.test")(
      function* (endpoint: string) {
        const store = yield* lock.withPermits(1)(readStore);
        const subscription = store.subscriptions.find((s) => s.endpoint === endpoint);
        if (subscription === undefined)
          return yield* new WebPushError({ message: "This device is not subscribed." });
        const result = yield* deliver(store, subscription, {
          kind: "test",
          title: "Taski TeamCoder",
          url: "/",
        });
        return { delivered: result === "delivered" };
      },
      Effect.catchIf((error) => !isWebPushError(error), failWith("Could not send the test.")),
    ),
  });
});

export const layer = Layer.effect(WebPushService, make).pipe(Layer.provide(FetchHttpClient.layer));
