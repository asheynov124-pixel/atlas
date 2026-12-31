// Shows alerts from On it while Wayfold is closed, and opens the goal when you press one. It keeps nothing.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let a = {};
  try {
    a = e.data.json();
  } catch {
    // an alert must be shown even so, or the phone stops them
  }
  e.waitUntil(self.registration.showNotification(a.title || "Wayfold", { body: a.body || "Something is new in On it.", tag: a.tag || "wayfold", icon: "/icon-192.png", data: { url: a.url || "/#/kept" } }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "/#/kept", self.location.origin);
  if (url.origin !== self.location.origin) return;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((open) => {
      const w = open.find((c) => new URL(c.url).pathname === "/");
      if (!w) return self.clients.openWindow(url.href);
      w.postMessage({ go: url.hash });
      return w.focus();
    }),
  );
});
