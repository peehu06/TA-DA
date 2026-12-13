import { create } from "zustand";
import { message } from "../../services/storage";
import { useReminders } from "../reminders/reminder-store";
import { sharedAcademics } from "./learning-service";
import { useWorkspaceMode } from "../workspace/workspace-mode";
import { webWorkspace } from "../../services/web-workspace";
import {
  learningStorage,
  type LearningAction,
  type LearningData,
} from "./learning-service";

interface LearningStore {
  data: LearningData | null;
  error: string | null;
  busy: boolean;
  refresh: () => Promise<void>;
  save: (
    action: LearningAction,
    revision?: string,
    requestId?: string,
    signal?: AbortSignal,
  ) => Promise<boolean>;
  download: (id: string) => Promise<void>;
}

let sequence = 0;
let refreshPending = false;

export const useLearning = create<LearningStore>((set, get) => ({
  data: null,
  error: null,
  busy: false,
  async refresh() {
    if (get().busy) {
      refreshPending = true;
      return;
    }
    const request = ++sequence;
    try {
      const data = await learningStorage.read();
      if (request === sequence) set({ data, error: null });
    } catch (error) {
      if (request === sequence) set({ error: message(error) });
    }
  },
  async save(action, revision, requestId, signal) {
    if (get().busy) return false;
    sequence++;
    set({ busy: true, error: null });
    try {
      if (sharedAcademics() && !get().data?.revision)
        throw new Error("Refresh academic records before saving.");
      set({
        data: sharedAcademics()
          ? await learningStorage.update(
              action,
              revision ?? get().data?.revision,
              requestId ?? crypto.randomUUID(),
              signal,
            )
          : await learningStorage.update(action),
      });
      if (webWorkspace || useWorkspaceMode.getState().mode !== "connected")
        void useReminders.getState().refresh();
      return true;
    } catch (error) {
      set({ error: message(error) });
      return false;
    } finally {
      set({ busy: false });
      if (refreshPending) {
        refreshPending = false;
        void get().refresh();
      }
    }
  },
  async download(id) {
    try {
      set({ error: null });
      const attachment = await learningStorage.attachment(id);
      const url = URL.createObjectURL(
        new Blob([Uint8Array.from(attachment.data)]),
      );
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = attachment.name;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      set({ error: message(error) });
    }
  },
}));
