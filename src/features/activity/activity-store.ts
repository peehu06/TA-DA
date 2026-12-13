import { isTauri, invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { message } from "../../services/storage";
import { webWorkspace } from "../../services/web-workspace";

export const windowsActivity =
  !webWorkspace && isTauri() && /Windows/i.test(navigator.userAgent);

export interface ActivityPreferences {
  idleSeconds: number;
  retention: number;
  showSummary: boolean;
  breakEnabled: boolean;
  breakMinutes: number;
  breakStart: number;
  breakEnd: number;
  breakMessage: string;
}

interface Status {
  mode: "off" | "tracking" | "paused";
  consentAt: number | null;
  currentApp: string | null;
  idle: boolean;
  activeMs: number;
  preferences: ActivityPreferences;
}

export interface Period {
  start: number;
  end: number;
  activeMs: number;
  idleMs: number;
}

export interface Application {
  id: string;
  identity: string;
  name: string;
  categoryId: string;
  duration: number;
}

export interface Category {
  id: string;
  name: string;
  color: string;
}

export interface Report {
  activeMs: number;
  idleMs: number;
  appCount: number;
  applications: Application[];
  categories: Category[];
  periods: Period[];
  timeline: {
    id: string;
    name: string | null;
    color: string | null;
    start: number;
    end: number;
  }[];
  exclusions: string[];
  goals: { id: string; title: string; completed: boolean }[];
}

export interface Query {
  start: number;
  end: number;
  boundaries: number[];
  application: string | null;
  category: string | null;
  kind: "active" | "idle" | null;
}

export type Deletion =
  | { type: "all" }
  | { type: "range"; start: number; end: number }
  | { type: "application"; id: string };

export type Action =
  | { type: "enable"; confirmed: boolean }
  | { type: "pause" | "resume" | "stop" | "revoke" }
  | { type: "settings"; preferences: ActivityPreferences }
  | { type: "exclude"; identity: string; deleteHistory: boolean }
  | { type: "include"; identity: string }
  | { type: "category"; id: string | null; name: string; color: string }
  | { type: "assign"; application: string; category: string | null }
  | { type: "saveGoal"; title: string }
  | { type: "completeGoal"; id: string; completed: boolean }
  | { type: "deleteGoal"; id: string }
  | { type: "deleteHistory"; selection: Deletion; confirmed: boolean };

interface ActivityStore {
  status: Status | null;
  busy: boolean;
  error: string | null;
  revision: number;
  refresh: () => Promise<void>;
  apply: (action: Action) => Promise<boolean>;
  report: (query: Query) => Promise<Report>;
}

let version = 0;

export const useActivity = create<ActivityStore>((set, get) => ({
  status: null,
  busy: false,
  error: null,
  revision: 0,
  async refresh() {
    if (!windowsActivity || get().busy) return;
    const request = ++version;
    try {
      const status = await invoke<Status>("activity_status", { action: null });
      if (request === version && !get().busy) set({ status });
    } catch (error) {
      if (request === version) set({ error: message(error) });
    }
  },
  async apply(action) {
    if (!windowsActivity || get().busy) return false;
    version++;
    set({ busy: true, error: null });
    try {
      const status = await invoke<Status>("activity_status", { action });
      set({ status, revision: get().revision + 1 });
      return true;
    } catch (error) {
      set({ error: message(error) });
      return false;
    } finally {
      set({ busy: false });
      void get().refresh();
    }
  },
  report(query) {
    if (!windowsActivity)
      return Promise.reject(
        "PC Activity is available in the Windows desktop app.",
      );
    return invoke<Report>("activity_report", { query });
  },
}));

export function dateInput(date: Date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
}

export function localDate(value: string) {
  return new Date(`${value}T00:00:00`);
}

export function addDays(date: Date, days: number) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

export function deletionRange(from: string, through: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(through))
    return null;
  const first = localDate(from);
  const last = localDate(through);
  if (
    !Number.isFinite(first.getTime()) ||
    !Number.isFinite(last.getTime()) ||
    first > last ||
    first.getFullYear() < 1970 ||
    last.getFullYear() > 9998
  )
    return null;
  const nextDay = addDays(last, 1);
  nextDay.setHours(0, 0, 0, 0);
  return { start: first.getTime(), end: nextDay.getTime() };
}

export function dateRange(from: string, through: string) {
  const dates = deletionRange(from, through);
  if (!dates) return null;
  const boundaries = [dates.start];
  let cursor = new Date(dates.start);
  cursor.setHours(12, 0, 0, 0);
  while (
    boundaries[boundaries.length - 1] < dates.end &&
    boundaries.length <= 367
  ) {
    cursor = addDays(cursor, 1);
    const instant = localDate(dateInput(cursor)).getTime();
    if (instant > boundaries[boundaries.length - 1]) boundaries.push(instant);
  }
  if (boundaries[boundaries.length - 1] !== dates.end) return null;
  return { ...dates, boundaries };
}

export function duration(ms: number) {
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60
    ? `${minutes}m`
    : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export const modeLabel = {
  off: "Tracking off",
  tracking: "Tracking on",
  paused: "Tracking paused",
};
