import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  changeWorkspaceSession,
  acceptWorkspaceIdentityChange,
  readWorkspaceSession,
  sessionExpired,
  useWorkspaceConnection,
  WORKSPACE_REQUEST_TIMEOUT_MS,
  workspaceCall,
  workspaceSessionChanged,
} from "../services/web-workspace";
import {
  readWorkspaceIdentityPin,
  saveWorkspaceIdentityPin,
  workspaceIdentityPinKey,
} from "../features/workspace/connection-utils";

function response(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const originalServerId = "11111111-1111-4111-8111-111111111111";
const replacementServerId = "22222222-2222-4222-8222-222222222222";

function connectionInfo(serverId = originalServerId, protocolVersion = 1) {
  return response(200, { serverId, protocolVersion });
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
  localStorage.removeItem(workspaceIdentityPinKey());
  useWorkspaceConnection.setState({
    status: "checking",
    serverReachability: "notChecked",
    serverId: null,
    expectedServerId: null,
    lastRefresh: null,
    lastAuthoritativeResponseAt: null,
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("shared workspace connection", () => {
  it("records an authenticated, successful session check", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(connectionInfo())
      .mockResolvedValueOnce(response(200, { signedIn: true }));
    await expect(readWorkspaceSession()).resolves.toBe(true);
    expect(useWorkspaceConnection.getState().status).toBe("connected");
    expect(useWorkspaceConnection.getState().lastRefresh).not.toBeNull();
    expect(useWorkspaceConnection.getState().serverReachability).toBe(
      "available",
    );
    expect(useWorkspaceConnection.getState().serverId).toBe(originalServerId);
    expect(readWorkspaceIdentityPin()).toBe(originalServerId);
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe("/api/connection-info");
    expect(vi.mocked(fetch).mock.calls[1]?.[1]).toMatchObject({
      cache: "no-store",
    });
  });

  it("distinguishes a reachable but signed-out workspace", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(connectionInfo())
      .mockResolvedValueOnce(response(200, { signedIn: false }));
    await expect(readWorkspaceSession()).resolves.toBe(false);
    expect(useWorkspaceConnection.getState().status).toBe("signedOut");
    expect(useWorkspaceConnection.getState().serverReachability).toBe(
      "available",
    );
    expect(readWorkspaceIdentityPin()).toBeNull();
  });

  it("classifies a rejected access key without exposing its value", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(connectionInfo())
      .mockResolvedValueOnce(response(401, { message: "rejected" }));
    await expect(changeWorkspaceSession("not-a-real-key")).rejects.toBe(
      "That workspace access key was not accepted.",
    );
    expect(useWorkspaceConnection.getState().status).toBe(
      "authenticationRejected",
    );
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe("/api/connection-info");
    expect(vi.mocked(fetch).mock.calls[1]?.[0]).toBe("/api/session");
    expect(JSON.stringify(useWorkspaceConnection.getState())).not.toContain(
      "not-a-real-key",
    );
  });

  it("moves to signed-out state on an expired workspace call", async () => {
    const expired = vi.fn();
    window.addEventListener(sessionExpired, expired);
    vi.mocked(fetch).mockResolvedValueOnce(response(401, {}));
    await expect(workspaceCall("list_tasks", {})).rejects.toContain(
      "session ended",
    );
    expect(useWorkspaceConnection.getState().status).toBe("signedOut");
    expect(expired).toHaveBeenCalledTimes(1);
    window.removeEventListener(sessionExpired, expired);
  });

  it("marks a server failure as unavailable without treating it as empty data", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(response(503, {}));
    await expect(workspaceCall("list_tasks", {})).rejects.toContain(
      "temporarily unavailable",
    );
    expect(useWorkspaceConnection.getState().status).toBe("unavailable");
  });

  it("discards an in-flight response when the PWA session changes", async () => {
    const ended = vi.fn();
    window.addEventListener(workspaceSessionChanged, ended);
    vi.mocked(fetch)
      .mockImplementationOnce(
        (_input, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            );
          }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const staleRequest = workspaceCall("list_tasks", {});
    await Promise.resolve();
    await changeWorkspaceSession();
    await expect(staleRequest).rejects.toContain("workspace changed");
    expect(ended).toHaveBeenCalledTimes(1);
    expect(useWorkspaceConnection.getState().status).toBe("signedOut");
    window.removeEventListener(workspaceSessionChanged, ended);
  });

  it("blocks sign-in before sending a key when the workspace identity changes", async () => {
    saveWorkspaceIdentityPin(originalServerId);
    vi.mocked(fetch).mockResolvedValueOnce(connectionInfo(replacementServerId));
    const key = "synthetic access key that must not leave this test";
    await expect(changeWorkspaceSession(key)).rejects.toContain(
      "identity changed",
    );
    expect(useWorkspaceConnection.getState().status).toBe("identityChanged");
    expect(useWorkspaceConnection.getState().serverReachability).toBe(
      "identityChanged",
    );
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
    expect(readWorkspaceIdentityPin()).toBe(originalServerId);
    expect(JSON.stringify(useWorkspaceConnection.getState())).not.toContain(
      key,
    );
  });

  it("requires explicit review before trusting a replacement workspace identity", () => {
    saveWorkspaceIdentityPin(originalServerId);
    useWorkspaceConnection.setState({
      status: "identityChanged",
      serverReachability: "identityChanged",
      serverId: replacementServerId,
      expectedServerId: originalServerId,
    });
    acceptWorkspaceIdentityChange();
    expect(readWorkspaceIdentityPin()).toBe(replacementServerId);
    expect(useWorkspaceConnection.getState().status).toBe("signedOut");
  });

  it("reports an incompatible protocol without attempting authentication", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      connectionInfo(originalServerId, 99),
    );
    await expect(readWorkspaceSession()).rejects.toContain("unsupported");
    expect(useWorkspaceConnection.getState().status).toBe("incompatibleServer");
    expect(useWorkspaceConnection.getState().serverReachability).toBe(
      "incompatible",
    );
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
  });

  it("records authoritative availability only after a successful workspace request", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      response(200, [{ id: "synthetic" }]),
    );
    await expect(workspaceCall("list_tasks", {})).resolves.toEqual([
      { id: "synthetic" },
    ]);
    expect(
      useWorkspaceConnection.getState().lastAuthoritativeResponseAt,
    ).not.toBeNull();
  });

  it("bounds a stalled connection and reports it without leaking request data", async () => {
    vi.useFakeTimers();
    vi.mocked(fetch).mockImplementationOnce(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
    );
    const pending = readWorkspaceSession();
    const rejected = expect(pending).rejects.toContain("could not be reached");
    await vi.advanceTimersByTimeAsync(WORKSPACE_REQUEST_TIMEOUT_MS);
    await rejected;
    expect(useWorkspaceConnection.getState().status).toBe("unavailable");
    expect(useWorkspaceConnection.getState().serverReachability).toBe(
      "unavailable",
    );
  });
});
