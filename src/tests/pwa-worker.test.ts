import { afterEach, describe, expect, it, vi } from "vitest";
import workerSource from "../../web/worker.js?raw";

type WorkerEvent = {
  data?: { type?: string };
  request?: { method: string; url: string; mode: string };
  waitUntil?: (promise: Promise<unknown>) => void;
  respondWith?: (promise: Promise<unknown>) => void;
};

function workerHarness() {
  const handlers = new Map<string, (event: WorkerEvent) => void>();
  const cachedShell = { body: "offline shell" };
  const cachedChunk = { body: "cached Study Galaxy chunk" };
  const cache = {
    addAll: vi.fn(async () => undefined),
    match: vi.fn(async (request: string | { url: string }) => {
      const key = typeof request === "string" ? request : request.url;
      if (key.includes("index.html")) return cachedShell;
      if (key.includes("StudyGalaxy")) return cachedChunk;
      return undefined;
    }),
  };
  const cacheStorage = {
    open: vi.fn(async () => cache),
    keys: vi.fn(async () => ["tada-shell-old", "unrelated-cache"]),
    delete: vi.fn(async () => true),
  };
  const self = {
    addEventListener: vi.fn(
      (name: string, handler: (event: WorkerEvent) => void) =>
        handlers.set(name, handler),
    ),
    location: { origin: "https://tada.test" },
    registration: { scope: "https://tada.test/" },
    clients: { claim: vi.fn(async () => undefined) },
    skipWaiting: vi.fn(async () => undefined),
  };
  const build = {
    name: "tada-shell-current",
    files: ["./", "./index.html", "./assets/StudyGalaxy-abc.js"],
  };
  new Function("self", "build", workerSource)(self, build);
  vi.stubGlobal("caches", cacheStorage);
  vi.stubGlobal("fetch", vi.fn());
  return {
    handlers,
    cache,
    cacheStorage,
    self,
    build,
    cachedShell,
    cachedChunk,
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("PWA service worker", () => {
  it("precaches the current build and removes obsolete TA-DA shell caches", async () => {
    const { handlers, cache, cacheStorage, self, build } = workerHarness();
    let install: Promise<unknown> | undefined;
    handlers.get("install")?.({ waitUntil: (promise) => (install = promise) });
    await install;
    expect(cacheStorage.open).toHaveBeenCalledWith(build.name);
    expect(cache.addAll).toHaveBeenCalledWith(build.files);

    let activation: Promise<unknown> | undefined;
    handlers.get("activate")?.({
      waitUntil: (promise) => (activation = promise),
    });
    await activation;
    expect(cacheStorage.delete).toHaveBeenCalledTimes(1);
    expect(cacheStorage.delete).toHaveBeenCalledWith("tada-shell-old");
    expect(self.clients.claim).toHaveBeenCalledTimes(1);
  });

  it("waits for an explicit user message before activating an update", async () => {
    const { handlers, self } = workerHarness();
    handlers.get("message")?.({ data: { type: "TA-DA_APPLY_UPDATE" } });
    expect(self.skipWaiting).toHaveBeenCalledTimes(1);
    handlers.get("message")?.({ data: { type: "other" } });
    expect(self.skipWaiting).toHaveBeenCalledTimes(1);
  });

  it("keeps authenticated API responses uncached and falls back to the shell offline", async () => {
    const { handlers, cache, cachedShell, cachedChunk } = workerHarness();
    const fetchHandler = handlers.get("fetch");
    expect(fetchHandler).toBeDefined();

    const apiRespond = vi.fn();
    fetchHandler?.({
      request: {
        method: "POST",
        url: "https://tada.test/api/workspace",
        mode: "cors",
      },
      respondWith: apiRespond,
    });
    expect(apiRespond).not.toHaveBeenCalled();

    let chunkResponse: Promise<unknown> | undefined;
    fetchHandler?.({
      request: {
        method: "GET",
        url: "https://tada.test/assets/StudyGalaxy-abc.js",
        mode: "cors",
      },
      respondWith: (promise) => (chunkResponse = promise),
    });
    expect(await chunkResponse).toBe(cachedChunk);

    vi.mocked(fetch).mockRejectedValueOnce(new Error("offline"));
    let pageResponse: Promise<unknown> | undefined;
    fetchHandler?.({
      request: {
        method: "GET",
        url: "https://tada.test/study",
        mode: "navigate",
      },
      respondWith: (promise) => (pageResponse = promise),
    });
    expect(await pageResponse).toBe(cachedShell);
    expect(cache.match).toHaveBeenCalledWith("./index.html");
  });
});
