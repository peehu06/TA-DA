import { create } from "zustand";
import { message } from "../../services/storage";
import {
  comfortStorage,
  type ComfortAction,
  type ComfortSnapshot,
} from "./comfort-service";

interface ComfortState {
  snapshot: ComfortSnapshot | null;
  busy: boolean;
  error: string | null;
  sync: (action?: ComfortAction) => Promise<boolean>;
  clearError: () => void;
}

export const useComfort = create<ComfortState>((set, get) => ({
  snapshot: null,
  busy: false,
  error: null,
  clearError: () => set({ error: null }),
  async sync(action) {
    if (get().busy) return false;
    set({ busy: true, error: null });
    try {
      set({ snapshot: await comfortStorage.sync(action) });
      return true;
    } catch (error) {
      set({ error: message(error) });
      return false;
    } finally {
      set({ busy: false });
    }
  },
}));
