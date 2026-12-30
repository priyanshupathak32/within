// Lets the app open without internet. Pages come from the network whenever it
// answers, so a new version always shows as soon as there is a connection.
// Data requests are not handled here: lib/client.ts keeps those answers.
const PAGES = "pages-v1", FILES = "files-v1";
const SCREENS = ["/app", "/app/review", "/app/limits", "/app/repeating", "/app/goals", "/app/loans", "/app/worth", "/app/people", "/app/year", "/app/settings", "/app/sharing"];
const PATIENCE = 6000; // Longer than this on a bad line and the kept page is better.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.startsWith("/_next/static/")) e.respondWith(file(e.request));
  else if (e.request.mode === "navigate" && SCREENS.includes(url.pathname)) e.respondWith(screen(e.request, url.pathname));
});

/** These names change with their contents, so a kept copy is never out of date. */
async function file(request) {
  const cache = await caches.open(FILES);
  const kept = await cache.match(request.url);
  if (kept) return kept;
  const res = await fetch(request);
  if (res.ok) await cache.put(request.url, res.clone()).catch(() => {});
  return res;
}

const usable = (res) => res.ok && res.type === "basic" && !res.redirected && (res.headers.get("content-type") ?? "").includes("text/html");

async function screen(request, path) {
  const cache = await caches.open(PAGES);
  const live = fetch(request).then((res) => {
    if (usable(res)) void cache.put(path, res.clone()).catch(() => {});
    return res;
  });
  const kept = await cache.match(path, { ignoreVary: true });
  if (!kept) return live.catch(() => offlinePage());
  const late = new Promise((r) => setTimeout(r, PATIENCE, null));
  return (await Promise.race([live.catch(() => null), late])) ?? kept.clone();
}

const offlinePage = () =>
  new Response(
    `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Offline | Within</title>
     <body style="font:17px/1.5 system-ui;margin:0;min-height:100vh;display:grid;place-items:center;background:#3b1c46;color:#fbf5fc;text-align:center">
     <main style="padding:24px"><h1>You’re offline</h1><p>This screen hasn’t been opened on this device yet. Connect once and it will work offline after that.</p><p><a href="/app" style="color:#fff">Try again</a></p></main>`,
    { status: 503, headers: { "content-type": "text/html; charset=utf-8" } },
  );

self.addEventListener("message", (e) => {
  if (e.data === "keep") e.waitUntil(keep());
});

/** Fetches every screen and the files it needs, so all of them work offline after one visit. */
async function keep() {
  const pages = await caches.open(PAGES), files = await caches.open(FILES);
  for (const path of SCREENS) {
    try {
      const res = await fetch(path, { credentials: "same-origin" });
      if (!usable(res)) return; // Signed out: there is nothing to keep.
      const html = await res.clone().text();
      await pages.put(path, res);
      const needs = new Set(html.match(/\/_next\/static\/[\w./~%()[\]-]+\.(?:js|css|woff2)/g) ?? []);
      for (const need of needs) if (!(await files.match(need))) await files.add(need).catch(() => {});
    } catch {
      return; // No signal. The next visit tries again.
    }
  }
  // Old versions' files go once there are plenty; the oldest come first.
  const all = await files.keys();
  for (const old of all.slice(0, Math.max(0, all.length - 250))) await files.delete(old);
}

// Reminders. Every push must show something, or the browser withdraws permission.
self.addEventListener("push", (e) => {
  let n = {};
  try { n = e.data.json(); } catch { /* Shown as a plain nudge. */ }
  e.waitUntil(self.registration.showNotification(n.title || "Within", { body: n.body || "", icon: "/icon-192.png", badge: "/icon-192.png", data: n.url || "/app" }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data, location.origin);
  if (url.origin !== location.origin) return;
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: "window" });
    if (!open) return self.clients.openWindow(url.href);
    await open.focus();
    await open.navigate(url.href);
  })());
});
