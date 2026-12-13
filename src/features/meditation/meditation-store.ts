import { connectedDaily } from "../workspace/daily-life";
import { create } from "zustand";
import { message } from "../../services/storage";
import { useReminders } from "../reminders/reminder-store";
import {
  updateMeditation,
  type MeditationAction,
  type MeditationSnapshot,
} from "./meditation-service";

interface MeditationState {
  snapshot: MeditationSnapshot | null;
  completedId: string | null;
  busy: boolean;
  error: string | null;
  failedAt: number;
  sync: (action?: MeditationAction) => Promise<boolean>;
}

let latestRequest = 0;
export const useMeditation = create<MeditationState>((set, get) => ({
  snapshot: null,
  completedId: null,
  busy: false,
  error: null,
  failedAt: 0,
  async sync(action) {
    const before = get();
    if (before.busy && !(connectedDaily() && action?.type === "stop"))
      return false;
    const request = ++latestRequest;
    set({ busy: true, error: null });
    try {
      const snapshot = await updateMeditation(action);
      if (request !== latestRequest) return false;
      const lastActiveId = before.snapshot?.active?.id;
      const completed =
        lastActiveId &&
        !snapshot.active &&
        snapshot.sessions.some((session) => session.id === lastActiveId);
      set({
        snapshot,
        completedId: completed
          ? lastActiveId
          : action?.type === "start"
            ? null
            : before.completedId,
        failedAt: 0,
      });
      if (action?.type === "reminder") void useReminders.getState().refresh();
      return true;
    } catch (error) {
      if (request === latestRequest)
        set({ error: message(error), failedAt: Date.now() });
      return false;
    } finally {
      if (request === latestRequest) set({ busy: false });
    }
  },
}));
