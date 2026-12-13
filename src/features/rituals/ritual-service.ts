import { useRef } from "react";
import {
  connectedDaily,
  assertOrdinaryDaily,
  type DailyWrite,
} from "../workspace/daily-life";
import { call, message } from "../../services/storage";
import { blobPayload } from "../dreamscape/dream-service";
import { create } from "zustand";
import { useReminders } from "../reminders/reminder-store";
import { webWorkspace } from "../../services/web-workspace";

export const colors = ["lavender", "blush", "mint", "gold", "blue"] as const;
export const bookStatuses = {
  want: "Want to read",
  reading: "Currently reading",
  finished: "Finished",
  paused: "Paused",
} as const;
export type Kind = "habit" | "book" | "hobby";
export type MediaKind = Exclude<Kind, "habit">;
export type ReminderKind = Kind | "water";
export type HabitInput = {
  name: string;
  description: string;
  category: string;
  color: (typeof colors)[number];
  icon: string;
  startsOn: string;
  endsOn: string | null;
  weekdays: number;
  restDays: number;
  target: number | null;
  unit: string;
};
export type BookInput = {
  title: string;
  author: string;
  genre: string;
  totalPages: number | null;
  currentPage: number;
  status: keyof typeof bookStatuses;
  startsOn: string | null;
  finishedOn: string | null;
  notes: string;
  favorite: boolean;
  goalPages: number | null;
};
export type HobbyInput = {
  name: string;
  description: string;
  icon: string;
  goals: string;
  notes: string;
  weekdays: number;
};
type Identity = { id: string; archivedAt: number | null };
export type Habit = Identity & HabitInput;
export type Book = Identity & BookInput & { imageId: string | null };
export type Hobby = Identity & HobbyInput & { imageId: string | null };
export type LogStatus =
  "complete" | "partial" | "skipped" | "rest" | "rescheduled";
export type HabitLogInput = {
  day: string;
  status: LogStatus | null;
  amount: number | null;
  movedTo: string | null;
  meditationId: string | null;
};
export type HabitLog = Omit<HabitLogInput, "status"> & {
  status: LogStatus;
  habitId: string;
};
export type ReminderInput = {
  enabled: boolean;
  weekdays: number;
  startMinute: number;
  endMinute: number;
  intervalMinutes: number;
  logCompletion: boolean;
};
export type RitualReminder = ReminderInput & {
  id: string;
  habitId: string | null;
  bookId: string | null;
  hobbyId: string | null;
  water: boolean;
  title: string;
  nextAt: number | null;
};
export type Session = {
  id: string;
  bookId: string | null;
  hobbyId: string | null;
  day: string;
  minutes: number;
  pages: number;
  notes: string;
  focusId: string | null;
};
export type Milestone = {
  id: string;
  hobbyId: string;
  title: string;
  day: string;
  notes: string;
};
export type Source = { id: string; day: string; minutes: number; at: number };
export type Rituals = {
  revision?: string;
  today: string;
  habits: Habit[];
  logs: HabitLog[];
  books: Book[];
  hobbies: Hobby[];
  sessions: Session[];
  milestones: Milestone[];
  reminders: RitualReminder[];
  waterLogs: { id: string; day: string; at: number }[];
  focusSources: Source[];
  meditationSources: Source[];
  selected: string | null;
};

export type Action =
  | { type: "saveHabit"; id: string | null; input: HabitInput }
  | { type: "saveBook"; id: string | null; input: BookInput }
  | { type: "saveHobby"; id: string | null; input: HobbyInput }
  | { type: "archive"; kind: Kind; id: string; archived: boolean }
  | { type: "delete"; kind: Kind; id: string }
  | { type: "moveHabit"; id: string; earlier: boolean }
  | ({ type: "logHabit"; id: string } & HabitLogInput)
  | {
      type: "saveReminder";
      kind: ReminderKind;
      id: string | null;
      input: ReminderInput;
    }
  | { type: "logWater"; id: string; undo: boolean }
  | {
      type: "logSession";
      kind: MediaKind;
      ownerId: string;
      id: string;
      day: string;
      minutes: number;
      pages: number;
      notes: string;
      focusId: string | null;
    }
  | { type: "deleteSession" | "deleteMilestone"; id: string }
  | {
      type: "saveMilestone";
      id: string | null;
      hobbyId: string;
      title: string;
      day: string;
      notes: string;
    }
  | {
      type: "saveImage";
      kind: MediaKind;
      id: string;
      name: string;
      payload: string;
    }
  | { type: "removeImage"; kind: MediaKind; id: string };

export const ritualStorage = {
  data: (action?: Action, write?: DailyWrite) =>
    webWorkspace || connectedDaily()
      ? call<Rituals>(
          webWorkspace
            ? action
              ? "legacy_daily_update"
              : "legacy_daily_data"
            : action
              ? "daily_update"
              : "daily_data",
          {
            domain: "rituals",
            selected: null,
            ...(action
              ? {
                  action,
                  expectedRevision: write?.revision,
                  requestId: write?.requestId,
                }
              : {}),
          },
        )
      : call<Rituals>("update_rituals", { action: action ?? null }),
  async image(id: string) {
    if (connectedDaily()) {
      const encoded = await call<string>("connected_ritual_image", { id });
      const bytes = Uint8Array.from(atob(encoded), (character) =>
        character.charCodeAt(0),
      );
      return new Blob([bytes], { type: "image/png" });
    }
    const data = await call<ArrayBuffer | number[]>("ritual_image", { id });
    return new Blob(
      [data instanceof ArrayBuffer ? data : Uint8Array.from(data)],
      { type: "image/png" },
    );
  },
};

interface State {
  data: Rituals | null;
  busy: boolean;
  error: string | null;
  clearError: () => void;
  refresh: () => Promise<void>;
  act: (action: Action, write?: DailyWrite) => Promise<Rituals | null>;
  upload: (kind: MediaKind, id: string, file: File) => Promise<Rituals | null>;
}
export const useRituals = create<State>((set, get) => {
  let reading = false;
  let revision = 0;
  let refreshAfterWrite = false;
  const uncertain = new Map<string, DailyWrite>();
  return {
    data: null,
    busy: false,
    error: null,
    clearError: () => set({ error: null }),
    async refresh() {
      if (reading || get().busy) return;
      reading = true;
      const pendingRevision = revision;
      try {
        const data = await ritualStorage.data();
        if (pendingRevision === revision)
          set({ data, ...(!get().data ? { error: null } : {}) });
      } catch (error) {
        if (pendingRevision === revision) set({ error: message(error) });
      } finally {
        reading = false;
      }
    },
    async act(action, write) {
      if (get().busy) return null;
      revision++;
      set({ busy: true, error: null });
      try {
        const shared = webWorkspace || connectedDaily();
        if (shared) {
          if (connectedDaily()) assertOrdinaryDaily(action);
          if (!get().data?.revision)
            throw "Refresh daily-life records before saving.";
        }
        const fingerprint = JSON.stringify(action);
        let receipt: DailyWrite | undefined;
        if (shared) {
          receipt = uncertain.get(fingerprint);
          if (!receipt) {
            if (uncertain.size >= 128)
              throw "Review pending daily-life requests before making more changes.";
            receipt = {
              revision: write?.revision ?? get().data?.revision,
              requestId: write?.requestId ?? crypto.randomUUID(),
            };
            uncertain.set(fingerprint, receipt);
          }
        }
        let data: Rituals;
        try {
          data = shared
            ? await ritualStorage.data(action, receipt)
            : await ritualStorage.data(action);
          if (shared) uncertain.delete(fingerprint);
        } catch (error) {
          if (message(error).includes("changed on the server")) {
            uncertain.delete(fingerprint);
            refreshAfterWrite = true;
          }
          throw error;
        }
        set({ data });
        if (
          !shared &&
          [
            "saveReminder",
            "archive",
            "delete",
            "saveHabit",
            "saveBook",
            "saveHobby",
          ].includes(action.type)
        )
          void useReminders.getState().refresh();
        return data;
      } catch (error) {
        set({ error: message(error) });
        return null;
      } finally {
        set({ busy: false });
        if (refreshAfterWrite) {
          refreshAfterWrite = false;
          void get().refresh();
        }
      }
    },
    async upload(kind, id, file) {
      try {
        if (connectedDaily() && kind !== "book")
          throw "Only Reading Shelf book covers can be shared in Connected Workspace.";
        if (!file.size) throw "This file is empty.";
        if (file.size > 12 * 1024 * 1024) throw "Choose an image up to 12 MiB.";
        return await get().act({
          type: "saveImage",
          kind,
          id,
          name: file.name,
          payload: await blobPayload(file),
        });
      } catch (error) {
        set({ error: `${file.name}: ${message(error)}` });
        return null;
      }
    },
  };
});

export function useRitualAction() {
  const act = useRituals((state) => state.act);
  const revision = useRef(useRituals.getState().data?.revision);
  const requests = useRef(new Map<string, DailyWrite>());
  return async (action: Action) => {
    const key = JSON.stringify(action);
    const write = requests.current.get(key) ?? {
      revision: revision.current,
      requestId: crypto.randomUUID(),
    };
    requests.current.set(key, write);
    const data = await act(action, write);
    if (data) {
      requests.current.delete(key);
      revision.current = data.revision;
    }
    return data;
  };
}
