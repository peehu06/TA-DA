import { invoke, isTauri } from "@tauri-apps/api/core";
import { webWorkspace, workspaceCall } from "./web-workspace";
import {
  beginWorkspaceOperation,
  endWorkspaceOperation,
  useWorkspaceMode,
} from "../features/workspace/workspace-mode";
import type { Studio } from "../features/settings/studio";

export type Priority = "low" | "normal" | "high";

export interface TaskInput {
  title: string;
  description: string;
  category: string;
  priority: Priority;
  dueAt: number | null;
}

export interface Task extends TaskInput {
  id: string;
  completedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface TaskSnapshot {
  tasks: Task[];
  revision?: string;
}

export type TaskMutation =
  | {
      type: "save";
      id: string;
      input: TaskInput;
      expectedUpdatedAt: number | null;
    }
  | {
      type: "complete";
      id: string;
      completed: boolean;
      expectedUpdatedAt: number;
    }
  | { type: "delete"; id: string; expectedUpdatedAt: number };

export const sharedTaskWorkspace = () =>
  webWorkspace ||
  (isTauri() && useWorkspaceMode.getState().mode === "connected");

export interface Preferences {
  displayName: string;
  theme: "dark" | "light";
  reducedMotion: boolean;
  studio?: Studio;
  avatarId?: string;
  backgroundId?: string;
}

export type ImageKind = "avatar" | "background";
export type PreferenceImageAction =
  | { type: "save"; kind: ImageKind; name: string; payload: string }
  | { type: "remove"; kind: ImageKind };

export function call<T>(
  command: string,
  args?: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<T> {
  if (webWorkspace) return workspaceCall<T>(command, args ?? {}, signal);
  if (!isTauri()) {
    return Promise.reject(
      "Open the TA-DA desktop window to access your local data.",
    );
  }
  beginWorkspaceOperation();
  const request = async () => {
    try {
      const mode = useWorkspaceMode.getState().mode;
      if (mode === "connected") {
        if (
          command === "shared_reminders_data" ||
          command === "shared_reminders_update" ||
          command === "daily_data" ||
          command === "daily_update" ||
          command === "academic_data" ||
          command === "academic_update" ||
          command === "connected_dreamscape_data" ||
          command === "connected_dreamscape_update" ||
          command === "connected_dream_layout" ||
          command === "connected_dream_image_import" ||
          command === "connected_dream_asset" ||
          command === "connected_ritual_image" ||
          command === "connected_learning_attachment" ||
          command === "connected_learning_attachment_upload" ||
          command === "journey_data" ||
          command === "tasks_data" ||
          command === "tasks_update" ||
          command === "list_tasks" ||
          command === "save_task" ||
          command === "complete_task" ||
          command === "delete_task"
        ) {
          try {
            const result = await invoke<T>("workspace_call", {
              request: { command, args: args ?? {} },
            });
            useWorkspaceMode.setState({
              connection: "connected",
              lastAuthoritativeResponseAt: Date.now(),
            });
            return result;
          } catch (error) {
            const reason = message(error);
            if (
              reason.includes("Sign in to") ||
              reason.includes("Sign-in required")
            )
              useWorkspaceMode.setState({
                connection: "authenticationRequired",
              });
            else if (reason.includes("timed out"))
              useWorkspaceMode.setState({ connection: "disconnected" });
            else if (reason.includes("server is unavailable"))
              useWorkspaceMode.setState({ connection: "serverUnavailable" });
            else if (reason.includes("different workspace"))
              useWorkspaceMode.setState({ connection: "identityChanged" });
            else if (
              reason.includes("not support") ||
              reason.includes("version")
            )
              useWorkspaceMode.setState({ connection: "incompatibleServer" });
            throw error;
          }
        }
        if (
          command !== "get_preferences" &&
          command !== "set_preferences" &&
          command !== "update_preference_image" &&
          command !== "preference_image" &&
          command !== "export_journey_csv" &&
          command !== "print_journey"
        ) {
          throw new Error(
            "This area is not connected yet. Switch to Standalone Workspace or use the shared PWA.",
          );
        }
      }
      return await invoke<T>(command, args);
    } finally {
      endWorkspaceOperation();
    }
  };
  return request();
}

export const storage = {
  list: () => call<Task[]>("list_tasks"),
  taskSnapshot: async (): Promise<TaskSnapshot> =>
    sharedTaskWorkspace()
      ? call<TaskSnapshot>("tasks_data")
      : { tasks: await storage.list() },
  updateTasks: (action: TaskMutation, revision: string, requestId: string) =>
    call<TaskSnapshot>("tasks_update", {
      action,
      expectedRevision: revision,
      requestId,
    }),
  save: (input: TaskInput, id: string | null) =>
    call<Task>("save_task", { input, id }),
  complete: (id: string, completed: boolean) =>
    call<Task>("complete_task", { id, completed }),
  remove: (id: string) => call<void>("delete_task", { id }),
  preferences: () => call<Preferences>("get_preferences"),
  setPreferences: (input: Preferences) =>
    call<Preferences>("set_preferences", { input }),
  preferenceImage: (id: string) =>
    call<ArrayBuffer>("preference_image", { id }),
  updatePreferenceImage: (action: PreferenceImageAction) =>
    call<Preferences>("update_preference_image", { action }),
};

export function message(error: unknown) {
  return typeof error === "string"
    ? error
    : "Something went wrong. Please try again.";
}
