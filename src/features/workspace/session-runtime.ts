import { invoke } from "@tauri-apps/api/core";
import {
  beginWorkspaceOperation,
  endWorkspaceOperation,
  useWorkspaceMode,
  type WorkspaceConnection,
} from "./workspace-mode";

export interface ConnectedSessionStatus {
  connection?: WorkspaceConnection;
  pendingCompletion?: { id: string; durationMinutes: number } | null;
  historyUnavailable?: boolean;
  syncError?: string | null;
}

export async function connectedTimer<T extends ConnectedSessionStatus>(
  kind: "focus" | "meditation",
  action: unknown,
  days = [0, 1, 2, 3, 4, 5, 6, 7],
  historyPage = 0,
): Promise<T> {
  beginWorkspaceOperation();
  try {
    const result = await invoke<T>("workspace_timer", {
      kind,
      action: action ?? null,
      days,
      historyPage,
    });
    if (result.connection)
      useWorkspaceMode.setState({ connection: result.connection });
    return result;
  } finally {
    endWorkspaceOperation();
  }
}
