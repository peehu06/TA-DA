import { create } from "zustand";
import { call, message } from "../../services/storage";
import { windowsActivity } from "../activity/activity-store";

export interface Behavior {
  closeToTray: boolean;
  minimizeToTray: boolean;
  rememberSize: boolean;
  rememberPosition: boolean;
  startInTray: boolean;
}
interface Snapshot {
  options: Behavior;
  compact: boolean;
  trayAvailable: boolean;
}
type Action =
  | { type: "save"; options: Behavior }
  | { type: "compact"; enabled: boolean }
  | { type: "quit" };
interface WindowStore {
  snapshot: Snapshot | null;
  busy: boolean;
  error: string | null;
  change: (action?: Action) => Promise<boolean>;
}

export const useDesktopWindow = create<WindowStore>((set, get) => ({
  snapshot: null,
  busy: false,
  error: null,
  async change(action) {
    if (!windowsActivity || get().busy) return false;
    set({ busy: true, error: null });
    try {
      set({
        snapshot: await call<Snapshot>("desktop_window", {
          action: action ?? null,
        }),
      });
      return true;
    } catch (error) {
      set({ error: message(error) });
      return false;
    } finally {
      set({ busy: false });
    }
  },
}));
