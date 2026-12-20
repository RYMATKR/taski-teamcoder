import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";

/** Fork feature: a browser's push subscription, as `PushSubscription.toJSON()` gives it. */
export const WebPushSubscriptionInput = Schema.Struct({
  endpoint: TrimmedNonEmptyString,
  keys: Schema.Struct({
    p256dh: TrimmedNonEmptyString,
    auth: TrimmedNonEmptyString,
  }),
  /** Shown in settings to tell devices apart. */
  label: Schema.optional(Schema.String),
});
export type WebPushSubscriptionInput = typeof WebPushSubscriptionInput.Type;

export const WebPushEndpointInput = Schema.Struct({ endpoint: TrimmedNonEmptyString });
export type WebPushEndpointInput = typeof WebPushEndpointInput.Type;

export const WebPushDevice = Schema.Struct({
  endpoint: Schema.String,
  label: Schema.String,
  createdAt: Schema.String,
});
export type WebPushDevice = typeof WebPushDevice.Type;

export const WebPushConfig = Schema.Struct({
  /** VAPID public key for `applicationServerKey`. */
  publicKey: Schema.String,
  devices: Schema.Array(WebPushDevice),
});
export type WebPushConfig = typeof WebPushConfig.Type;

export const WebPushTestResult = Schema.Struct({ delivered: Schema.Boolean });
export type WebPushTestResult = typeof WebPushTestResult.Type;

export class WebPushError extends Schema.TaggedError<WebPushError>()("WebPushError", {
  message: Schema.String,
}) {}

/** Which moments send a push to subscribed devices. */
export const PushNotificationSettings = Schema.Struct({
  approvals: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  completions: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  failures: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  handoffs: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
});
export type PushNotificationSettings = typeof PushNotificationSettings.Type;
