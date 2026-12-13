import { create } from "zustand";
import { call, message } from "../../services/storage";
import { webWorkspace } from "../../services/web-workspace";
import type { Goal, Plan, Target } from "../planner/planner-store";
import type { Habit, HabitLog } from "../rituals/ritual-service";

export const periods = {
  today: "Today",
  yesterday: "Yesterday",
  seven: "Last seven days",
  week: "Current week",
  previousWeek: "Previous week",
  month: "Current month",
  previousMonth: "Previous month",
  year: "Current year",
  all: "All time",
  custom: "Custom date range",
} as const;
export type Query = {
  period: keyof typeof periods;
  start: string | null;
  end: string | null;
  task: string | null;
  course: string | null;
  subject: string | null;
  skill: string | null;
  goal: string | null;
};
export const initialQuery: Query = {
  period: "seven",
  start: null,
  end: null,
  task: null,
  course: null,
  subject: null,
  skill: null,
  goal: null,
};
export type Named = { id: string; title: string };
export type Dated = Named & { day: string };
export type Breakdown = { label: string; value: number };
export type Activity = {
  id: string;
  family: string;
  day: string;
  duration: number;
  quantity: number;
  title: string | null;
  ownerId: string | null;
};
export type DayTotals = {
  tasks: number;
  focusMinutes: number;
  studyMinutes: number;
  practiceMinutes: number;
  meditationMinutes: number;
  readingMinutes: number;
  pages: number;
  habits: number;
  hobbies: number;
};
export type JourneyPlan = Pick<
  Plan,
  "id" | "title" | "startsOn" | "endsOn" | "status" | "goalsComplete"
> & {
  done: boolean;
  goals: (Goal & { periodValue: number; done: boolean })[];
  weekly: (Target & { title: string; unit: string })[];
  milestones: (Named & { dueOn: string | null; completedAt: number | null })[];
};
export type Snapshot = {
  today: string;
  start: string;
  end: string;
  totals: Record<string, number>;
  dates: Record<string, DayTotals>;
  reopened: number;
  deadlines: { title: string; day: string }[];
  exams: Dated[];
  certificates: Dated[];
  tasks: Named[];
  courses: (Named & { archived: number })[];
  subjects: (Named & { courseId: string; completed: number; total: number })[];
  skills: (Named & { archived: number; completed: number; total: number })[];
  books: (Named & {
    currentPage: number;
    totalPages: number | null;
    status: string;
    goalPages: number | null;
  })[];
  habits: Pick<
    Habit,
    | "id"
    | "name"
    | "startsOn"
    | "endsOn"
    | "weekdays"
    | "restDays"
    | "archivedAt"
  >[];
  logs: Pick<HabitLog, "habitId" | "day" | "status" | "movedTo" | "amount">[];
  meditationDays: string[];
  history: Activity[];
  breakdowns: Record<string, Breakdown[]>;
  plans: JourneyPlan[];
  sources: {
    id: string;
    day: string;
    family: string;
    value: number;
    ownerId?: string | null;
  }[];
  achievements: { id: string; day: string }[];
};
export type PrivateChoice = {
  planner: boolean;
  journal: boolean;
  mood: boolean;
};
export type PrivateEntry = { day: string; kind: string; text: string };

export const journeyStorage = {
  read: (query: Query) => call<Snapshot>("journey_data", { query }),
  privateEntries: (start: string, end: string, choice: PrivateChoice) =>
    call<PrivateEntry[]>("journey_private", {
      query: { start, end, ...choice },
    }),
  async csv(name: string, csv: string) {
    if (!webWorkspace)
      return call<string | null>("export_journey_csv", { name, csv });
    const url = URL.createObjectURL(
      new Blob([csv], { type: "text/csv;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return name;
  },
  async print() {
    if (webWorkspace) window.print();
    else await call<void>("print_journey");
  },
};

type State = {
  data: Snapshot | null;
  query: Query;
  applied: Query | null;
  busy: boolean;
  error: string | null;
  change: (query: Query) => void;
  refresh: (query?: Query) => Promise<void>;
};
export const useJourney = create<State>((set, get) => {
  let sequence = 0;
  let pending: Query | null = null;
  return {
    data: null,
    query: initialQuery,
    applied: null,
    busy: false,
    error: null,
    change(query) {
      set({ query });
      void get().refresh();
    },
    async refresh(requestedQuery) {
      const query = requestedQuery ?? get().query;
      if (query === pending) return;
      const request = ++sequence;
      pending = query;
      set({ busy: true, error: null });
      try {
        const data = await journeyStorage.read(query);
        if (request === sequence) set({ data, applied: query });
      } catch (error) {
        if (request === sequence) set({ error: message(error) });
      } finally {
        if (request === sequence) {
          pending = null;
          set({ busy: false });
        }
      }
    },
  };
});
