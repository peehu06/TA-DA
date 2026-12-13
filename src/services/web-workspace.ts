import { create } from "zustand";
import {
  assertSupportedProtocol,
  parseWorkspacePublicIdentity,
  readWorkspaceIdentityPin,
  saveWorkspaceIdentityPin,
} from "../features/workspace/connection-utils";

export const webWorkspace = import.meta.env.MODE === "web";
export const sessionExpired = "tada:session-expired";
export const workspaceSessionChanged = "tada:workspace-session-changed";
export const workspaceRetry = "tada:workspace-retry";
export const WORKSPACE_REQUEST_TIMEOUT_MS = 12_000;

let workspaceGeneration = 0;
const activeWorkspaceRequests = new Set<AbortController>();

function invalidateWorkspaceRequests() {
  workspaceGeneration++;
  for (const controller of activeWorkspaceRequests) controller.abort();
  activeWorkspaceRequests.clear();
  return workspaceGeneration;
}

function assertWorkspaceGeneration(generation: number) {
  if (generation !== workspaceGeneration)
    throw "The workspace changed before this response arrived. Reload the active workspace.";
}

export type WorkspaceConnectionStatus =
  | "checking"
  | "connected"
  | "disconnected"
  | "reconnecting"
  | "unavailable"
  | "signedOut"
  | "authenticationRejected"
  | "incompatibleServer"
  | "identityChanged";

export type ServerReachability =
  | "notChecked"
  | "checking"
  | "reconnecting"
  | "available"
  | "unavailable"
  | "incompatible"
  | "identityChanged";

export const useWorkspaceConnection = create<{
  status: WorkspaceConnectionStatus;
  serverReachability: ServerReachability;
  serverId: string | null;
  expectedServerId: string | null;
  lastRefresh: number | null;
  lastAuthoritativeResponseAt: number | null;
}>(() => ({
  status: "checking",
  serverReachability: "notChecked",
  serverId: null,
  expectedServerId: null,
  lastRefresh: null,
  lastAuthoritativeResponseAt: null,
}));

async function timedFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
  externalSignal?: AbortSignal,
): Promise<Response> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (externalSignal?.aborted) controller.abort();
  else externalSignal?.addEventListener("abort", abort, { once: true });
  const timeout = window.setTimeout(
    () => controller.abort(),
    WORKSPACE_REQUEST_TIMEOUT_MS,
  );
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timeout);
    externalSignal?.removeEventListener("abort", abort);
  }
}

function failedConnectionStatus(): "disconnected" | "unavailable" {
  return navigator.onLine === false ? "disconnected" : "unavailable";
}

function markConnectionFailure(generation: number) {
  if (generation !== workspaceGeneration) return;
  useWorkspaceConnection.setState({
    status: failedConnectionStatus(),
    serverReachability: "unavailable",
  });
}

async function verifiedServerIdentity(generation = workspaceGeneration) {
  if (generation === workspaceGeneration)
    useWorkspaceConnection.setState({ serverReachability: "checking" });
  let response: Response;
  try {
    response = await timedFetch("/api/connection-info", { cache: "no-store" });
  } catch {
    if (generation !== workspaceGeneration)
      throw "The workspace changed before this response arrived. Reload the active workspace.";
    markConnectionFailure(generation);
    throw "The shared workspace server could not be reached. No access key was sent.";
  }
  assertWorkspaceGeneration(generation);
  if (!response.ok) {
    const unsupported = response.status === 404 || response.status === 405;
    useWorkspaceConnection.setState({
      status: unsupported ? "incompatibleServer" : failedConnectionStatus(),
      serverReachability: unsupported ? "incompatible" : "unavailable",
    });
    throw unsupported
      ? "This server does not provide the TA-DA identity check required by this app. No access key was sent."
      : "The shared workspace server could not be checked. No access key was sent.";
  }
  const identity = parseWorkspacePublicIdentity(
    await response.json().catch(() => null),
  );
  assertWorkspaceGeneration(generation);
  if (!identity || !assertSupportedProtocol(identity)) {
    useWorkspaceConnection.setState({
      status: "incompatibleServer",
      serverReachability: "incompatible",
      serverId: identity?.serverId ?? null,
    });
    throw "This server uses an unsupported TA-DA workspace protocol. No access key was sent.";
  }
  const expectedServerId = readWorkspaceIdentityPin();
  useWorkspaceConnection.setState({
    serverReachability: "available",
    serverId: identity.serverId,
    expectedServerId,
  });
  if (expectedServerId && expectedServerId !== identity.serverId) {
    useWorkspaceConnection.setState({
      status: "identityChanged",
      serverReachability: "identityChanged",
    });
    throw "The workspace identity changed. Verify it with the workspace owner before signing in.";
  }
  return identity;
}

export async function readWorkspaceSession(): Promise<boolean> {
  const generation = workspaceGeneration;
  useWorkspaceConnection.setState({
    status: "checking",
    serverReachability: "checking",
  });
  let identity: Awaited<ReturnType<typeof verifiedServerIdentity>>;
  try {
    identity = await verifiedServerIdentity(generation);
  } catch (error) {
    if (generation !== workspaceGeneration) throw error;
    const state = useWorkspaceConnection.getState();
    if (
      state.status !== "identityChanged" &&
      state.status !== "incompatibleServer"
    )
      markConnectionFailure(generation);
    throw error;
  }
  let response: Response;
  try {
    response = await timedFetch("/api/session", { cache: "no-store" });
  } catch {
    if (generation !== workspaceGeneration)
      throw "The workspace changed before this response arrived. Reload the active workspace.";
    markConnectionFailure(generation);
    throw "The shared workspace could not be reached. Your data has not been changed.";
  }
  assertWorkspaceGeneration(generation);
  if (!response.ok) {
    if (response.status === 404 || response.status === 405) {
      useWorkspaceConnection.setState({
        status: "incompatibleServer",
        serverReachability: "incompatible",
      });
      throw "This server does not provide the TA-DA sign-in endpoint required by this app.";
    }
    useWorkspaceConnection.setState({
      status: "unavailable",
      serverReachability: "available",
    });
    throw "The server responded, but the workspace session could not be checked.";
  }
  const data: unknown = await response.json().catch(() => null);
  assertWorkspaceGeneration(generation);
  const signedIn = Boolean(
    data &&
    typeof data === "object" &&
    "signedIn" in data &&
    data.signedIn === true,
  );
  if (signedIn) saveWorkspaceIdentityPin(identity.serverId);
  useWorkspaceConnection.setState({
    status: signedIn ? "connected" : "signedOut",
    lastRefresh: Date.now(),
    serverReachability: "available",
    serverId: identity.serverId,
    expectedServerId: identity.serverId,
  });
  return signedIn;
}

export function acceptWorkspaceIdentityChange() {
  const { status, serverId } = useWorkspaceConnection.getState();
  if (status !== "identityChanged" || !serverId)
    throw new Error("There is no changed workspace identity to review.");
  if (!saveWorkspaceIdentityPin(serverId))
    throw new Error(
      "This browser could not remember the reviewed workspace identity. Check its site storage settings and try again.",
    );
  invalidateWorkspaceRequests();
  useWorkspaceConnection.setState({
    status: "signedOut",
    expectedServerId: serverId,
    serverReachability: "available",
  });
}

async function errorMessage(response: Response) {
  const body: unknown = await response.json().catch(() => null);
  return body &&
    typeof body === "object" &&
    "message" in body &&
    typeof body.message === "string"
    ? body.message
    : "Could not finish this workspace request.";
}

export async function changeWorkspaceSession(key?: string) {
  const generation = invalidateWorkspaceRequests();
  const identity =
    key === undefined ? null : await verifiedServerIdentity(generation);
  let response: Response;
  try {
    response = await timedFetch("/api/session", {
      method: key === undefined ? "DELETE" : "POST",
      cache: "no-store",
      ...(key === undefined
        ? {}
        : {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ key }),
          }),
    });
  } catch {
    if (generation !== workspaceGeneration)
      throw "The workspace changed before this response arrived. Reload the active workspace.";
    markConnectionFailure(generation);
    throw "The shared workspace could not be reached. Your data has not been changed.";
  }
  assertWorkspaceGeneration(generation);
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      useWorkspaceConnection.setState({
        status: "authenticationRejected",
        serverReachability: "available",
      });
      throw "That workspace access key was not accepted.";
    }
    if (response.status === 404 || response.status === 405) {
      useWorkspaceConnection.setState({
        status: "incompatibleServer",
        serverReachability: "incompatible",
      });
      throw "This server does not provide the TA-DA sign-in endpoint required by this app.";
    }
    const message = await errorMessage(response);
    assertWorkspaceGeneration(generation);
    useWorkspaceConnection.setState({
      status: "unavailable",
      serverReachability: "available",
    });
    throw message;
  }
  assertWorkspaceGeneration(generation);
  useWorkspaceConnection.setState({
    status: key === undefined ? "signedOut" : "connected",
    ...(key === undefined
      ? {}
      : {
          lastRefresh: Date.now(),
          serverReachability: "available" as const,
          serverId: identity?.serverId ?? null,
          expectedServerId: identity?.serverId ?? null,
        }),
  });
  if (identity) saveWorkspaceIdentityPin(identity.serverId);
  window.dispatchEvent(
    new CustomEvent(workspaceSessionChanged, {
      detail: { signedIn: key !== undefined },
    }),
  );
}

export async function workspaceCall<T>(
  command: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<T> {
  const state = useWorkspaceConnection.getState();
  const generation = workspaceGeneration;
  if (state.status === "identityChanged")
    throw "Review the changed workspace identity before opening shared records.";
  if (state.status === "incompatibleServer")
    throw "This TA-DA server is incompatible. Shared records are unavailable.";
  let response: Response;
  const controller = new AbortController();
  activeWorkspaceRequests.add(controller);
  const abortFromCaller = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener("abort", abortFromCaller, { once: true });
  try {
    response = await timedFetch(
      "/api/workspace",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ command, args }),
      },
      controller.signal,
    );
  } catch {
    activeWorkspaceRequests.delete(controller);
    signal?.removeEventListener("abort", abortFromCaller);
    if (generation !== workspaceGeneration)
      throw "The workspace changed before this response arrived. Reload the active workspace.";
    if (signal?.aborted)
      throw "The upload was canceled. The shared workspace may already have saved it; refresh before retrying.";
    markConnectionFailure(generation);
    throw "The shared workspace could not be reached. Your data has not been changed.";
  }
  const cleanup = () => {
    activeWorkspaceRequests.delete(controller);
    signal?.removeEventListener("abort", abortFromCaller);
  };
  try {
    assertWorkspaceGeneration(generation);
    if (response.status === 401) {
      invalidateWorkspaceRequests();
      useWorkspaceConnection.setState({
        status: "signedOut",
        serverReachability: "available",
      });
      window.dispatchEvent(new Event(sessionExpired));
      window.dispatchEvent(
        new CustomEvent(workspaceSessionChanged, {
          detail: { signedIn: false },
        }),
      );
      throw "Your shared workspace session ended. Sign in again to continue.";
    }
    if (response.status >= 500) {
      useWorkspaceConnection.setState({
        status: "unavailable",
        serverReachability: "available",
      });
      throw "The shared workspace is temporarily unavailable. Your data has not been changed.";
    }
    if (
      response.status === 413 &&
      (command === "import_dream_image" || command === "update_rituals")
    )
      throw "The shared server rejected this upload as too large. Try a smaller image, or ask the workspace owner to check the upload limit.";
    if (!response.ok) {
      const message = await errorMessage(response);
      assertWorkspaceGeneration(generation);
      throw message;
    }
    const result =
      command === "dream_asset" ||
      command === "ritual_image" ||
      command === "preference_image"
        ? ((await response.arrayBuffer()) as T)
        : ((await response.json()) as T);
    assertWorkspaceGeneration(generation);
    useWorkspaceConnection.setState({
      status: "connected",
      lastRefresh: Date.now(),
      lastAuthoritativeResponseAt: Date.now(),
      serverReachability: "available",
    });
    return result;
  } finally {
    cleanup();
  }
}
