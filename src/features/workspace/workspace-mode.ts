import { create } from "zustand";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { webWorkspace } from "../../services/web-workspace";

export type WorkspaceMode = "standalone" | "connected";
export type WorkspaceConnection =
  | "standalone"
  | "notConfigured"
  | "checking"
  | "reconnecting"
  | "serverAvailable"
  | "connected"
  | "disconnected"
  | "authenticationRequired"
  | "authenticationRejected"
  | "serverUnavailable"
  | "incompatibleServer"
  | "identityChanged";

export interface WorkspaceSnapshot {
  mode: WorkspaceMode;
  origin: string | null;
  serverId: string | null;
  connection: WorkspaceConnection;
  credentialSaved: boolean;
}

export interface WorkspaceTestResult {
  connection: WorkspaceConnection;
  serverId: string | null;
  protocolVersion: number | null;
}

interface WorkspaceModeState extends WorkspaceSnapshot {
  initialized: boolean;
  initializationError: string | null;
  pendingOperations: number;
  lastAuthoritativeResponseAt: number | null;
}

const initial: WorkspaceModeState = {
  mode: "standalone",
  origin: null,
  serverId: null,
  connection: "standalone",
  credentialSaved: false,
  initialized: webWorkspace || !isTauri(),
  initializationError: null,
  pendingOperations: 0,
  lastAuthoritativeResponseAt: null,
};

export const useWorkspaceMode = create<WorkspaceModeState>(() => initial);

function apply(snapshot: WorkspaceSnapshot) {
  const previous = useWorkspaceMode.getState();
  const sameWorkspace =
    previous.mode === snapshot.mode &&
    previous.origin === snapshot.origin &&
    previous.serverId === snapshot.serverId;
  useWorkspaceMode.setState({
    ...snapshot,
    initialized: true,
    initializationError: null,
    lastAuthoritativeResponseAt: sameWorkspace
      ? previous.lastAuthoritativeResponseAt
      : null,
  });
}

export async function initializeWorkspaceMode() {
  if (webWorkspace || !isTauri()) {
    useWorkspaceMode.setState({ initialized: true, initializationError: null });
    return;
  }
  useWorkspaceMode.setState({ initialized: false, initializationError: null });
  try {
    apply(await invoke<WorkspaceSnapshot>("workspace_get_status"));
  } catch {
    useWorkspaceMode.setState({
      initialized: true,
      initializationError:
        "TA-DA could not read the selected workspace settings. Retry before opening workspace records.",
      connection: "serverUnavailable",
    });
  }
}

export async function testWorkspaceServer(origin: string) {
  if (!isTauri() || webWorkspace)
    throw new Error("Connection testing is only available in the Windows app.");
  return invoke<WorkspaceTestResult>("workspace_test_server", { origin });
}

export async function connectWorkspace(input: {
  origin: string;
  accessKey: string;
  remember: boolean;
  expectedServerId: string;
  privacyAcknowledged: boolean;
}) {
  const snapshot = await invoke<WorkspaceSnapshot>("workspace_connect", {
    origin: input.origin,
    accessKey: input.accessKey,
    remember: input.remember,
    expectedServerId: input.expectedServerId,
    privacyAcknowledged: input.privacyAcknowledged,
  });
  apply(snapshot);
  return snapshot;
}

export async function useStandaloneWorkspace() {
  const snapshot = await invoke<WorkspaceSnapshot>("workspace_use_standalone");
  apply(snapshot);
  return snapshot;
}

export async function forgetWorkspaceCredential() {
  const snapshot = await invoke<WorkspaceSnapshot>(
    "workspace_forget_credential",
  );
  apply(snapshot);
  return snapshot;
}

export async function signOutWorkspace() {
  const snapshot = await invoke<WorkspaceSnapshot>("workspace_sign_out");
  apply(snapshot);
  return snapshot;
}

export async function cancelConnectedRequests() {
  if (!isTauri() || webWorkspace)
    throw new Error(
      "Request cancellation is only available in the Windows app.",
    );
  await invoke<void>("workspace_cancel_requests");
}

export function beginWorkspaceOperation() {
  useWorkspaceMode.setState((state) => ({
    pendingOperations: state.pendingOperations + 1,
  }));
}

export function endWorkspaceOperation() {
  useWorkspaceMode.setState((state) => ({
    pendingOperations: Math.max(0, state.pendingOperations - 1),
  }));
}
