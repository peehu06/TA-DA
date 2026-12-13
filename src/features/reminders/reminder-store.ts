import { connectedDaily } from "../workspace/daily-life";
import { create } from "zustand";
import { call, message } from "../../services/storage";
import { webWorkspace } from "../../services/web-workspace";
import { useUniverse } from "../../stores/universe";

export type Kind = "custom" | "water" | "reading" | "meditation" | "hobby";
export type Repeat = "once" | "daily" | "weekly";
export type Response = "snooze" | "dismiss" | "complete";

export interface ReminderInput {
  title: string;
  description: string;
  kind: Kind;
  repeat: Repeat;
  weekdays: number;
  localDate: string;
  localMinute: number;
}

export interface Reminder extends ReminderInput {
  id: string;
  nextAt: number | null;
  completedAt: number | null;
  managedByRituals?: boolean;
  managedByPlanner?: boolean;
}

export type HistoryStatus =
  | "queued"
  | "snoozed"
  | "claimed"
  | "sent"
  | "missed"
  | "muted"
  | "failed"
  | "dismissed"
  | "completed";

export interface History {
  id: string;
  reminderId: string;
  title: string;
  scheduledAt: number;
  deliverAt: number;
  status: HistoryStatus;
}

export interface NotificationSettings {
  enabled: boolean;
  quietEnabled: boolean;
  quietStart: number;
  quietEnd: number;
  snoozeMinutes?: number;
  recoverMissed?: boolean;
  sound?: "system" | "chime" | "silent";
}

export interface DesktopOptions {
  permission:
    | "checking"
    | "enabled"
    | "app-disabled"
    | "user-disabled"
    | "policy-disabled"
    | "unavailable"
    | "unknown";
  launchAtLogin: boolean | null;
  trayAvailable: boolean;
  openRequest: number;
}

interface Snapshot {
  revision?: string;
  scheduleTimezone?: string;
  meditationReminder?: {
    id: string | null;
    minute: number;
    nextAt: number | null;
  };
  settings: NotificationSettings;
  reminders: Reminder[];
  history: History[];
}

type Action =
  | { type: "save"; id: string | null; input: ReminderInput }
  | { type: "meditationReminder"; enabled: boolean; minute: number }
  | { type: "delete" | "completeNext"; id: string }
  | { type: "toggle"; id: string; enabled: boolean }
  | { type: "respond"; id: string; response: Response }
  | { type: "settings"; input: NotificationSettings };

type DesktopAction =
  { type: "launchAtLogin"; enabled: boolean } | { type: "windowsSettings" };

interface ReminderStore {
  data: Snapshot | null;
  desktop: DesktopOptions | null;
  error: string | null;
  busy: boolean;
  refresh: () => Promise<void>;
  save: (
    action: Action,
    write?: { revision?: string; requestId: string },
  ) => Promise<boolean>;
  desktopAction: (action: DesktopAction) => Promise<boolean>;
}

const uncertain = new Map<string, { revision?: string; requestId: string }>();
let sequence = 0;
let pendingRefresh = false;

export const useReminders = create<ReminderStore>((set, get) => ({
  data: null,
  desktop: null,
  error: null,
  busy: false,
  async refresh() {
    if (get().busy) {
      pendingRefresh = true;
      return;
    }
    const current = ++sequence;
    const [data, desktop] = await Promise.allSettled([
      call<Snapshot>(
        webWorkspace || connectedDaily()
          ? "shared_reminders_data"
          : "reminders_data",
      ),
      webWorkspace || connectedDaily()
        ? Promise.resolve(null)
        : call<DesktopOptions>("reminder_desktop", { action: null }),
    ]);
    if (current !== sequence) return;
    if (data.status === "fulfilled") set({ data: data.value, error: null });
    else set({ error: message(data.reason) });
    if (desktop.status === "fulfilled") set({ desktop: desktop.value });
  },
  async save(action, write) {
    if (get().busy) return false;
    sequence++;
    set({ busy: true, error: null });
    try {
      const shared = webWorkspace || connectedDaily();
      if (shared) {
        const fingerprint = JSON.stringify(action);
        const prior = uncertain.get(fingerprint);
        const receiptReusedForAnotherAction =
          write?.requestId &&
          Array.from(uncertain.entries()).some(
            ([otherFingerprint, receipt]) =>
              otherFingerprint !== fingerprint &&
              receipt.requestId === write.requestId,
          );
        const receipt = prior ?? {
          revision: write?.revision ?? get().data?.revision,
          requestId:
            write?.requestId &&
            write.revision === get().data?.revision &&
            !receiptReusedForAnotherAction
              ? write.requestId
              : crypto.randomUUID(),
        };
        if (!receipt.revision) throw "Refresh reminders before saving.";
        if (!uncertain.has(fingerprint) && uncertain.size >= 128)
          throw "Review pending reminder requests before making more changes.";
        uncertain.set(fingerprint, receipt);
        set({
          data: await call<Snapshot>("shared_reminders_update", {
            action,
            expectedRevision: receipt.revision,
            requestId: receipt.requestId,
          }),
        });
        uncertain.delete(fingerprint);
      } else
        set({ data: await call<Snapshot>("update_reminders", { action }) });
      return true;
    } catch (error) {
      set({ error: message(error) });
      return false;
    } finally {
      set({ busy: false });
      if (pendingRefresh) {
        pendingRefresh = false;
        void get().refresh();
      }
    }
  },
  async desktopAction(action) {
    if (get().busy) return false;
    sequence++;
    set({ busy: true, error: null });
    try {
      set({
        desktop: await call<DesktopOptions>("reminder_desktop", { action }),
      });
      return true;
    } catch (error) {
      set({ error: message(error) });
      return false;
    } finally {
      set({ busy: false });
      if (pendingRefresh) {
        pendingRefresh = false;
        void get().refresh();
      }
    }
  },
}));

const dateTime: Intl.DateTimeFormatOptions = {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
};

export function displayReminderTime(timestamp: number) {
  const prefs = useUniverse.getState().preferences?.studio;
  const format: Intl.DateTimeFormatOptions = { ...dateTime };
  if (prefs?.clock !== undefined && prefs.clock !== "system")
    format.hour12 = prefs.clock === "twelve";
  if (prefs?.dateStyle === "numeric") format.month = "numeric";
  if (prefs?.dateStyle === "long") format.month = "long";
  return new Date(timestamp).toLocaleString(undefined, format);
}

export function inputTime(minute: number) {
  return [Math.floor(minute / 60), minute % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

export function parseTime(value: string) {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}
