import { useRef } from "react";
import {
  connectedDaily,
  assertOrdinaryDaily,
  type DailyWrite,
} from "../workspace/daily-life";
import { create } from "zustand";
import { call, message } from "../../services/storage";
import { useReminders } from "../reminders/reminder-store";
import { useUniverse } from "../../stores/universe";
import { webWorkspace } from "../../services/web-workspace";

export const metrics = {
  manual: "Manual progress",
  tasks: "Completed tasks",
  focusSessions: "Focus sessions",
  focusMinutes: "Focus minutes",
  focusHours: "Focus hours",
  studySessions: "Study sessions",
  studyMinutes: "Study minutes",
  studyHours: "Study hours",
  topics: "Completed topics",
  chapters: "Completed chapters",
  revisions: "Revision activities",
  practiceSessions: "Skill practice sessions",
  practiceMinutes: "Skill practice minutes",
  practiceHours: "Skill practice hours",
  skillMilestones: "Completed skill milestones",
  meditationSessions: "Meditation sessions",
  meditationMinutes: "Meditation minutes",
  meditationDays: "Unique meditation days",
  habitDays: "Unique habit days",
  habitCompletions: "Habit completions",
  readingSessions: "Reading sessions",
  readingMinutes: "Reading minutes",
  pages: "Pages read",
  books: "Books completed",
  hobbySessions: "Hobby sessions",
  hobbyMinutes: "Hobby minutes",
  hobbyMilestones: "Hobby milestones",
  planMilestones: "This goal’s milestones",
  activitySessions: "All activity sessions",
  activityMinutes: "All activity minutes",
} as const;
export type Metric = keyof typeof metrics;
export const filterKind = (metric: Metric) => {
  if (metric === "tasks" || metric.startsWith("focus")) return "task";
  if (
    metric.startsWith("study") ||
    ["topics", "chapters", "revisions"].includes(metric)
  )
    return "subject";
  if (metric.startsWith("practice") || metric === "skillMilestones")
    return "skill";
  if (metric.startsWith("habit")) return "habit";
  if (metric.startsWith("reading") || metric === "pages" || metric === "books")
    return "book";
  if (metric.startsWith("hobby")) return "hobby";
  return null;
};
export const colors = ["lavender", "blush", "mint", "gold", "blue"] as const;
export const covers = {
  moon: "Crescent moon",
  stars: "Constellation",
  garden: "Celestial flowers",
  ribbon: "Ribbon and bow",
  celestialNight: "Celestial Night",
  lavenderJournal: "Lavender Journal",
  botanicalGarden: "Botanical Garden",
  peachDaydream: "Peach Daydream",
  minimalCream: "Minimal Cream",
} as const;
export const coverStyles = [
  "celestialNight",
  "lavenderJournal",
  "botanicalGarden",
  "peachDaydream",
  "minimalCream",
] as const satisfies readonly (keyof typeof covers)[];
export const templates = {
  academic: "Academic Improvement",
  exams: "Competitive Exam Preparation",
  coding: "Coding Challenge",
  english: "English Communication",
  reading: "Reading Challenge",
  creative: "Creative Growth",
  wellness: "Personal Wellness",
  skill: "Skill Development",
  custom: "Custom Challenge",
} as const;
export const activityKinds = {
  priority: "Priority",
  task: "Task",
  study: "Study",
  appointment: "Appointment",
  reading: "Reading",
  hobby: "Hobby",
  meditation: "Meditation",
  other: "Other",
} as const;
export const reminderKinds = {
  daily: "Daily planning",
  weekly: "Weekly review (Sunday)",
  goal: "Goal deadline",
  study: "Scheduled study",
  milestone: "Milestone",
  review: "End-of-plan reflection",
} as const;
export type Status = "active" | "paused" | "archived";
export type Priority = "gentle" | "normal" | "high";
export type PlanInput = {
  title: string;
  description: string;
  startsOn: string;
  endsOn: string;
  color: (typeof colors)[number];
  cover: keyof typeof covers;
  rewards: boolean;
};
export type GoalInput = {
  title: string;
  description: string;
  category: string;
  priority: Priority;
  startsOn: string;
  endsOn: string;
  target: number;
  unit: string;
  metric: Metric;
  filterId: string | null;
};
export type ActivityInput = {
  title: string;
  kind: keyof typeof activityKinds;
  notes: string;
  day: string;
  minute: number | null;
  priority: Priority;
  goalId: string | null;
  taskId: string | null;
};
export type MilestoneInput = {
  title: string;
  description: string;
  dueOn: string | null;
  notes: string;
  taskIds: string[];
  activityIds: string[];
};
export type Goal = GoalInput & {
  id: string;
  planId: string;
  completedAt: number | null;
  value: number;
};
export type Activity = ActivityInput & {
  id: string;
  planId: string;
  position: number;
  completedAt: number | null;
};
export type Milestone = MilestoneInput & {
  id: string;
  goalId: string;
  completedAt: number | null;
};
export type Plan = PlanInput & {
  id: string;
  status: Status;
  dayNumber: number;
  dayCount: number;
  goalCount: number;
  goalsComplete: number;
  todayActivities: Activity[];
  nextMilestone: Milestone | null;
};
export type Progress = {
  id: string;
  goalId: string;
  day: string;
  amount: number;
  notes: string;
};
export type Period = "day" | "week";
export type Target = {
  id: string;
  goalId: string;
  day: string;
  period: Period;
  target: number;
  value: number;
};
export type ReflectionPeriod = Period | "review";
export type Reflection = {
  day: string;
  period: ReflectionPeriod;
  body: string;
};
export type Day = { day: string; rest: boolean; notes: string };
export type ReminderKind = keyof typeof reminderKinds;
export type Reminder = {
  id: string;
  kind: ReminderKind;
  ownerId: string | null;
  enabled: boolean;
  minute: number;
  nextAt: number | null;
};
export type Detail = {
  id: string;
  goals: Goal[];
  activities: Activity[];
  milestones: Milestone[];
  days: Day[];
  targets: Target[];
  progress: Progress[];
  reflections: Reflection[];
  reminders: Reminder[];
  review: Partial<Record<Metric, number>>;
  tasks: {
    id: string;
    title: string;
    dueOn: string | null;
    completedAt: number | null;
  }[];
  exams: { id: string; title: string; day: string; status: string }[];
  filters: { kind: string; id: string; title: string }[];
  habitSchedule: {
    id: string;
    name: string;
    startsOn: string;
    endsOn: string | null;
    weekdays: number;
    restDays: number;
  }[];
  habitEntries: {
    habitId: string;
    day: string;
    status: string;
    movedTo: string | null;
  }[];
};
export type Snapshot = {
  revision?: string;
  today: string;
  plans: Plan[];
  detail: Detail | null;
};
export type Action =
  | {
      type: "savePlan";
      id: string | null;
      input: PlanInput;
      template: string | null;
    }
  | { type: "setStatus"; id: string; status: Status }
  | {
      type: "duplicate";
      id: string;
      startsOn: string;
      title: string;
      goalIds: string[] | null;
    }
  | {
      type:
        | "deletePlan"
        | "deleteGoal"
        | "deleteProgress"
        | "deleteActivity"
        | "deleteMilestone"
        | "deleteTarget";
      id: string;
    }
  | { type: "saveGoal"; planId: string; id: string | null; input: GoalInput }
  | {
      type: "completeGoal" | "completeActivity" | "completeMilestone";
      id: string;
      completed: boolean;
    }
  | ({ type: "saveProgress" } & Progress)
  | {
      type: "saveActivity";
      planId: string;
      id: string | null;
      input: ActivityInput;
    }
  | { type: "moveActivity"; id: string; day: string }
  | { type: "reorderActivity"; id: string; earlier: boolean }
  | {
      type: "saveMilestone";
      goalId: string;
      id: string | null;
      input: MilestoneInput;
    }
  | ({ type: "saveDay"; planId: string } & Day)
  | {
      type: "saveTarget";
      planId: string;
      goalId: string;
      day: string;
      period: Period;
      target: number;
    }
  | ({ type: "saveReflection"; planId: string } & Reflection)
  | {
      type: "saveReminder";
      planId: string;
      kind: ReminderKind;
      ownerId: string | null;
      enabled: boolean;
      minute: number;
    };
export const plannerStorage = {
  data: (selected: string | null, action?: Action, write?: DailyWrite) =>
    webWorkspace || connectedDaily()
      ? call<Snapshot>(
          webWorkspace
            ? action
              ? "legacy_daily_update"
              : "legacy_daily_data"
            : action
              ? "daily_update"
              : "daily_data",
          {
            domain: "planner",
            selected,
            ...(action
              ? {
                  action,
                  expectedRevision: write?.revision,
                  requestId: write?.requestId,
                }
              : {}),
          },
        )
      : call<Snapshot>("update_planner", { selected, action: action ?? null }),
};
interface State {
  data: Snapshot | null;
  selected: string | null;
  error: string | null;
  busy: boolean;
  select: (id: string | null) => void;
  refresh: () => Promise<void>;
  act: (action: Action, write?: DailyWrite) => Promise<boolean>;
  clearError: () => void;
}

export const usePlanner = create<State>((set, get) => {
  let serial = 0;
  let pending: string | null | undefined;
  let refreshAfterWrite = false;
  const uncertain = new Map<string, DailyWrite>();
  return {
    data: null,
    selected: null,
    busy: false,
    error: null,
    clearError: () => set({ error: null }),
    select(id) {
      if (get().busy) return;
      set({ selected: id, error: null });
      void get().refresh();
    },
    async refresh() {
      const selected = get().selected;
      if (get().busy || pending === selected) return;
      const request = ++serial;
      pending = selected;
      try {
        const data = await plannerStorage.data(selected);
        if (request === serial)
          set({ data, ...(!get().data ? { error: null } : {}) });
      } catch (error) {
        if (request === serial) set({ error: message(error) });
      } finally {
        if (request === serial) pending = undefined;
      }
    },
    async act(action, write) {
      if (get().busy) return false;
      serial++;
      pending = undefined;
      set({ busy: true, error: null });
      try {
        const shared = webWorkspace || connectedDaily();
        if (shared) {
          if (connectedDaily()) assertOrdinaryDaily(action);
          if (!get().data?.revision)
            throw "Refresh daily-life records before saving.";
        }
        const fingerprint = JSON.stringify([get().selected, action]);
        let receipt: DailyWrite | undefined;
        if (shared) {
          receipt = uncertain.get(fingerprint);
          if (!receipt) {
            if (uncertain.size >= 128)
              throw "Review pending planning requests before making more changes.";
            receipt = {
              revision: write?.revision ?? get().data?.revision,
              requestId: write?.requestId ?? crypto.randomUUID(),
            };
            uncertain.set(fingerprint, receipt);
          }
        }
        let data: Snapshot;
        try {
          data = shared
            ? await plannerStorage.data(get().selected, action, receipt)
            : await plannerStorage.data(get().selected, action);
          if (shared) uncertain.delete(fingerprint);
        } catch (error) {
          if (message(error).includes("changed on the server")) {
            uncertain.delete(fingerprint);
            refreshAfterWrite = true;
          }
          throw error;
        }
        set({ data, selected: data.detail?.id ?? null });
        if (action.type === "completeActivity")
          void useUniverse.getState().refresh();
        if (
          !shared &&
          [
            "savePlan",
            "saveGoal",
            "saveActivity",
            "moveActivity",
            "saveMilestone",
            "completeMilestone",
            "completeGoal",
            "completeActivity",
            "deletePlan",
            "deleteGoal",
            "deleteMilestone",
            "deleteActivity",
            "setStatus",
            "saveReminder",
          ].includes(action.type)
        )
          void useReminders.getState().refresh();
        return true;
      } catch (error) {
        set({ error: message(error) });
        return false;
      } finally {
        set({ busy: false });
        if (refreshAfterWrite) {
          refreshAfterWrite = false;
          void get().refresh();
        }
      }
    },
  };
});
export const formatValue = (value: number) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(
    Object.is(value, -0) ? 0 : value,
  );
export const goalDone = (goal: Goal) =>
  goal.completedAt !== null || goal.value + 1e-9 >= goal.target;
export const timeLabel = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

export function usePlannerAction() {
  const act = usePlanner((state) => state.act);
  const revision = useRef(usePlanner.getState().data?.revision);
  const requests = useRef(new Map<string, DailyWrite>());
  return async (action: Action) => {
    const key = JSON.stringify([usePlanner.getState().selected, action]);
    const write = requests.current.get(key) ?? {
      revision: revision.current,
      requestId: crypto.randomUUID(),
    };
    requests.current.set(key, write);
    const saved = await act(action, write);
    if (saved) {
      requests.current.delete(key);
      revision.current = usePlanner.getState().data?.revision;
    }
    return saved;
  };
}
