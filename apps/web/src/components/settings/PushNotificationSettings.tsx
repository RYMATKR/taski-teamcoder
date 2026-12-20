import type {
  EnvironmentId,
  PushNotificationSettings as PushPreferences,
} from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useEffect, useState } from "react";

import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { toastManager } from "../ui/toast";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { useSettingsScope } from "./SettingsScopeContext";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

const SERVICE_WORKER_URL = "/push-sw.js";

type PushSupport = "supported" | "insecure" | "unsupported";

function pushSupport(): PushSupport {
  if (typeof window === "undefined") return "unsupported";
  if (!window.isSecureContext) return "insecure";
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window
    ? "supported"
    : "unsupported";
}

function applicationServerKey(publicKey: string): Uint8Array<ArrayBuffer> {
  const base64 = publicKey.replaceAll("-", "+").replaceAll("_", "/");
  const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/** A short name that tells this device apart in the server's device list. */
function deviceLabel(): string {
  const agent = navigator.userAgent;
  const device = /iPhone|iPad/.test(agent)
    ? "iPhone/iPad"
    : /Android/.test(agent)
      ? "Android"
      : /Windows/.test(agent)
        ? "Windows"
        : /Mac/.test(agent)
          ? "Mac"
          : "Browser";
  const browser = /Edg\//.test(agent)
    ? "Edge"
    : /Chrome\//.test(agent)
      ? "Chrome"
      : /Firefox\//.test(agent)
        ? "Firefox"
        : /Safari\//.test(agent)
          ? "Safari"
          : "";
  return browser === "" ? device : `${device} · ${browser}`;
}

/** Fork feature: push notifications to this device without T3 Connect. */
export function PushNotificationSettings() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const { target } = useSettingsScope();
  const environmentId: EnvironmentId | null = target?.environmentId ?? null;
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const getConfig = useAtomCommand(serverEnvironment.webPushGetConfig, { reportFailure: false });
  const subscribe = useAtomCommand(serverEnvironment.webPushSubscribe, { reportFailure: false });
  const unsubscribe = useAtomCommand(serverEnvironment.webPushUnsubscribe, {
    reportFailure: false,
  });
  const sendTest = useAtomCommand(serverEnvironment.webPushTest, { reportFailure: false });
  const support = pushSupport();
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads this browser's existing push subscription, which lives outside React
  useEffect(() => {
    if (support !== "supported") return;
    let cancelled = false;
    void navigator.serviceWorker
      .getRegistration(SERVICE_WORKER_URL)
      .then((registration) => registration?.pushManager.getSubscription())
      .then((subscription) => {
        if (!cancelled) setEndpoint(subscription?.endpoint ?? null);
      });
    return () => {
      cancelled = true;
    };
  }, [support]);

  const fail = (title: string, description?: string) =>
    toastManager.add({ type: "error", title, ...(description ? { description } : {}) });

  const enable = async () => {
    if (environmentId === null) return;
    setBusy(true);
    try {
      if ((await Notification.requestPermission()) !== "granted") {
        fail(gt`Notifications are blocked`, gt`Allow notifications for this site in the browser.`);
        return;
      }
      const config = await getConfig({ environmentId, input: {} });
      if (config._tag !== "Success") return fail(gt`Could not turn on notifications`);
      const registration = await navigator.serviceWorker.register(SERVICE_WORKER_URL);
      await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationServerKey(config.value.publicKey),
      });
      const json = subscription.toJSON();
      const result = await subscribe({
        environmentId,
        input: {
          endpoint: subscription.endpoint,
          keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" },
          label: deviceLabel(),
        },
      });
      if (result._tag !== "Success") {
        await subscription.unsubscribe();
        return fail(gt`Could not turn on notifications`);
      }
      setEndpoint(subscription.endpoint);
    } catch (error) {
      fail(gt`Could not turn on notifications`, String(error));
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    if (environmentId === null || endpoint === null) return;
    setBusy(true);
    try {
      const registration = await navigator.serviceWorker.getRegistration(SERVICE_WORKER_URL);
      await (await registration?.pushManager.getSubscription())?.unsubscribe();
      await unsubscribe({ environmentId, input: { endpoint } });
      setEndpoint(null);
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    if (environmentId === null || endpoint === null) return;
    const result = await sendTest({ environmentId, input: { endpoint } });
    if (result._tag !== "Success" || !result.value.delivered)
      fail(gt`The test notification was not delivered`);
  };

  const preferences = settings.pushNotifications;
  const setPreference = (key: keyof PushPreferences, value: boolean) =>
    updateSettings({ pushNotifications: { ...preferences, [key]: value } });
  const kindRows: ReadonlyArray<{ key: keyof PushPreferences; label: string }> = [
    { key: "approvals", label: gt`Approval or input needed` },
    { key: "completions", label: gt`Finished` },
    { key: "failures", label: gt`Failed or out of usage` },
    { key: "handoffs", label: gt`Handed off to another agent` },
  ];

  return (
    <>
      <SettingsRow
        {...searchableSetting("push-notifications")}
        description={
          support === "insecure"
            ? gt`Needs HTTPS. Open this app through its Tailscale HTTPS address.`
            : support === "unsupported"
              ? gt`This browser cannot receive push notifications. On iPhone, add this app to the Home Screen and open it from there.`
              : gt`Get notifications on this device even when the app is closed. Each device turns this on for itself.`
        }
        control={
          endpoint === null ? (
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={support !== "supported" || busy || environmentId === null}
              onClick={() => void enable()}
            >
              {gt`Turn on`}
            </Button>
          ) : (
            <span className="flex items-center gap-1.5">
              <Button type="button" size="xs" variant="outline" onClick={() => void test()}>
                {gt`Send test`}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                disabled={busy}
                onClick={() => void disable()}
              >
                {gt`Turn off`}
              </Button>
            </span>
          )
        }
      />
      {kindRows.map(({ key, label }) => (
        <SettingsRow
          key={key}
          serverScoped
          title={label}
          settingKeys={["pushNotifications"]}
          control={
            <Switch
              checked={preferences[key]}
              onCheckedChange={(checked) => setPreference(key, Boolean(checked))}
              aria-label={label}
            />
          }
        />
      ))}
    </>
  );
}
