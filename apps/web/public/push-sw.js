// Taski TeamCoder push notifications. The server sends a kind; this worker picks the words in
// the device's language so the server needs no locale. It handles push only, never fetches.

const TEXT = {
  ja: {
    approval: "承認待ちです",
    input: "入力を待っています",
    completed: "完了しました",
    failed: "失敗しました",
    usage_limit: "使用量の上限に達しました",
    handoff: (from, to) => `${from} が上限に達したため ${to} に引き継ぎました`,
    test: "テスト通知です。この端末で通知を受け取れます。",
  },
  en: {
    approval: "Waiting for your approval",
    input: "Waiting for your input",
    completed: "Finished",
    failed: "Failed",
    usage_limit: "Reached its usage limit",
    handoff: (from, to) => `${from} reached its usage limit, so ${to} took over`,
    test: "Test notification. This device can receive notifications.",
  },
};

function textFor(message) {
  const language = (self.navigator.language || "en").toLowerCase().startsWith("ja") ? "ja" : "en";
  const text = TEXT[language];
  if (message.kind === "handoff") return text.handoff(message.from || "?", message.to || "?");
  return text[message.kind] || message.kind;
}

self.addEventListener("push", (event) => {
  let message;
  try {
    message = event.data ? event.data.json() : null;
  } catch {
    message = null;
  }
  if (!message) return;
  const body = message.project ? `${textFor(message)}\n${message.project}` : textFor(message);
  event.waitUntil(
    self.registration.showNotification(message.title || "Taski TeamCoder", {
      body,
      icon: "/icon-192x192.png",
      badge: "/favicon-32x32.png",
      // One notification per thread; a newer state replaces the older one.
      tag: message.url,
      renotify: true,
      data: { url: message.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(
    (event.notification.data && event.notification.data.url) || "/",
    self.location.origin,
  ).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin && "focus" in client) {
          return client.navigate(url).then((navigated) => (navigated || client).focus());
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
