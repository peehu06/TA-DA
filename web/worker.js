/* global build */
const prefix = "tada-shell-";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(build.name).then((cache) => cache.addAll(build.files)),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(prefix) && key !== build.name)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "TA-DA_APPLY_UPDATE") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/")
  )
    return;
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(build.name);
        return (await cache.match("./index.html")) ?? Response.error();
      }),
    );
  } else if (
    build.files.some(
      (file) => new URL(file, self.registration.scope).href === url.href,
    )
  ) {
    event.respondWith(
      caches
        .open(build.name)
        .then(async (cache) => (await cache.match(request)) ?? fetch(request)),
    );
  }
});
