import { connectedDaily } from "../workspace/daily-life";
import { create } from "zustand";
import { message } from "../../services/storage";
import { playFocusChime } from "./focus-audio";
import {
  updateFocus,
  type FocusAction,
  type FocusSnapshot,
  type Phase,
} from "./focus-service";
import { weekBoundaries } from "./focus-time";
import { useLearning } from "../learning/learning-store";

interface FocusState {
  snapshot: FocusSnapshot | null;
  days: number[];
  notice: Phase | null;
  busy: boolean;
  error: string | null;
  failedAt: number;
  sync: (action?: FocusAction, page?: number) => Promise<void>;
}

let latestRequest = 0;
export const useFocus = create<FocusState>((set, get) => ({
  snapshot: null,
  days: [],
  notice: null,
  busy: false,
  error: null,
  failedAt: 0,
  async sync(action, page) {
    const before = get();
    if (before.busy && !(connectedDaily() && action?.type === "reset")) return;
    const request = ++latestRequest;
    set({ busy: true, error: null });
    try {
      const days = weekBoundaries();
      const snapshot = await updateFocus(
        action ?? null,
        days,
        page ?? before.snapshot?.historyPage ?? 0,
      );
      const completion = snapshot.completion;
      if (request !== latestRequest) return;
      if (completion?.phase === "focus") {
        void useLearning.getState().refresh();
      }
      if (
        completion &&
        completion.timerId === before.snapshot?.timer.timerId &&
        snapshot.timer.soundEnabled &&
        before.snapshot?.timer.soundEnabled
      ) {
        playFocusChime();
      }
      const clearNotice =
        action?.type === "start" ||
        action?.type === "skip" ||
        action?.type === "skipBreak" ||
        action?.type === "reset";
      set({
        snapshot,
        days,
        failedAt: 0,
        notice: completion?.phase ?? (clearNotice ? null : before.notice),
      });
    } catch (error) {
      if (request === latestRequest)
        set({ error: message(error), failedAt: Date.now() });
    } finally {
      if (request === latestRequest) set({ busy: false });
    }
  },
}));
