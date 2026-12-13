import { habitStats, labelDay, shiftDay } from "../rituals/calendar";
import { formatValue } from "../planner/planner-store";
import type { Query, Snapshot } from "./journey-store";

export const measures: Record<string, string> = {
  tasks: "Completed tasks",
  focusSessions: "Focus sessions",
  focusMinutes: "Focus minutes",
  studySessions: "Study sessions",
  studyMinutes: "Study minutes",
  topics: "Completed study topics",
  chapters: "Completed chapters",
  revisions: "Revisions",
  practiceSessions: "Skill practice sessions",
  practiceMinutes: "Skill practice minutes",
  skillMilestones: "Completed skill milestones",
  meditationSessions: "Meditation sessions",
  meditationMinutes: "Meditation minutes",
  meditationDays: "Meditation days",
  habitCompletions: "Habit completions",
  readingSessions: "Reading sessions",
  readingMinutes: "Reading minutes",
  pages: "Pages read",
  books: "Books finished",
  hobbySessions: "Hobby sessions",
  hobbyMinutes: "Hobby minutes",
  hobbyMilestones: "Hobby milestones",
  planMilestones: "Completed plan milestones",
  activitySessions: "Combined sessions",
  activityMinutes: "Combined activity minutes",
};
export const families: Record<string, string> = {
  tasks: "Tasks",
  focus: "Focus",
  study: "Study",
  topics: "Study topics",
  chapters: "Chapters",
  revisions: "Revisions",
  practice: "Skills",
  skillMilestones: "Skill milestones",
  meditation: "Meditation",
  habits: "Habits",
  reading: "Reading",
  books: "Books finished",
  hobby: "Hobbies",
  hobbyMilestones: "Hobby milestones",
  planMilestones: "Plan milestones",
  manual: "Manual progress",
};
export const awards: Record<
  string,
  { title: string; rule: string; shape: "star" | "moon" | "flower" | "orbit" }
> = {
  "first-task": {
    title: "First light",
    rule: "Complete a task",
    shape: "star",
  },
  "first-focus": {
    title: "Steady orbit",
    rule: "Finish a focus session",
    shape: "orbit",
  },
  "first-topic": {
    title: "A bright idea",
    rule: "Complete a study topic with a completion date",
    shape: "star",
  },
  "first-skill": {
    title: "A new branch",
    rule: "Complete a skill milestone with a completion date",
    shape: "flower",
  },
  "first-book": {
    title: "Between the pages",
    rule: "Finish a book",
    shape: "moon",
  },
  "first-hobby": {
    title: "Made by you",
    rule: "Record a hobby milestone",
    shape: "flower",
  },
  "first-meditation": {
    title: "Quiet crescent",
    rule: "Finish a meditation session",
    shape: "moon",
  },
  "first-revision": {
    title: "Back to the stars",
    rule: "Record a study revision",
    shape: "orbit",
  },
  "first-plan": {
    title: "A little constellation",
    rule: "Reach a plan’s end date with every goal complete",
    shape: "orbit",
  },
  "first-board": {
    title: "A place to dream",
    rule: "Create a Dreamscape board",
    shape: "star",
  },
};
export function rangeLabel(start: string, end: string) {
  return start === end
    ? labelDay(start)
    : `${labelDay(start)} – ${labelDay(end)}`;
}
export function filterLabels(data: Snapshot, query: Query) {
  return (
    [
      ["task", data.tasks],
      ["course", data.courses],
      ["subject", data.subjects],
      ["skill", data.skills],
    ] as const
  ).flatMap(([key, options]) =>
    query[key]
      ? [
          `${key[0].toUpperCase() + key.slice(1)} · ${options.find((row) => row.id === query[key])?.title ?? "Removed item"}`,
        ]
      : [],
  );
}
export function habitRows(data: Snapshot) {
  const logs = new Map<string, Snapshot["logs"]>();
  for (const log of data.logs) {
    const list = logs.get(log.habitId);
    if (list) list.push(log);
    else logs.set(log.habitId, [log]);
  }
  return data.habits
    .filter(
      (habit) =>
        habit.startsOn <= data.end &&
        (habit.endsOn === null || habit.endsOn >= data.start),
    )
    .map((habit) => {
      const history = logs.get(habit.id) ?? [];
      const range = habitStats(
        habit,
        history,
        data.today,
        data.start,
        data.end,
      );
      const period = history.filter(
        (log) => log.day >= data.start && log.day <= data.end,
      );
      const lifetime = habitStats(habit, history, data.today);
      const restDays = period.filter((log) => log.status === "rest").length;
      return {
        id: habit.id,
        name: habit.name,
        ...range,
        current: lifetime.current,
        longest: lifetime.longest,
        partial: period.filter((log) => log.status === "partial").length,
        restDays,
        regularRest: habit.restDays,
        archived: habit.archivedAt !== null,
      };
    });
}
export function meditationStreak(days: string[], today: string) {
  let current = 0,
    longest = 0,
    prior = "";
  for (const day of days) {
    current = prior && shiftDay(prior, 1) === day ? current + 1 : 1;
    longest = Math.max(current, longest);
    prior = day;
  }
  return {
    current: prior === today || prior === shiftDay(today, -1) ? current : 0,
    longest,
  };
}
export function reportRows(
  data: Snapshot,
  sourceWorkspace = "Standalone workspace",
) {
  const rows: (string | number)[][] = [
    ["Section", "Item", "Value"],
    ["Source", "Workspace", sourceWorkspace],
    ["Period", data.start, data.end],
    ...Object.entries(measures).map(([key, label]) => [
      "Activity",
      label,
      data.totals[key] ?? 0,
    ]),
    ["Tasks", "Reopen events", data.reopened],
  ];
  for (const day of Object.keys(data.dates).sort())
    for (const [key, value] of Object.entries(data.dates[day]))
      if (value)
        rows.push([
          day,
          measures[key] ??
            { habits: "Habit completions", hobbies: "Hobby sessions" }[
              key as "habits" | "hobbies"
            ] ??
            key,
          value,
        ]);
  for (const [index, habit] of habitRows(data).entries())
    rows.push([
      "Habits",
      `Habit ${index + 1}`,
      habit.rate === null
        ? "No closed scheduled days"
        : `${habit.completed} of ${habit.scheduled} (${habit.rate}%)`,
    ]);
  for (const [planIndex, plan] of data.plans.entries())
    for (const [goalIndex, goal] of plan.goals.entries())
      rows.push([
        "Goal progress",
        `Plan ${planIndex + 1}, goal ${goalIndex + 1}`,
        formatValue(goal.periodValue),
      ]);
  for (const award of data.achievements.filter(
    (award) => award.day >= data.start && award.day <= data.end,
  ))
    rows.push(["Achievement", awards[award.id]?.title ?? award.id, award.day]);
  return rows;
}
export function toCsv(rows: (string | number)[][]) {
  return (
    "\uFEFF" +
    rows
      .map((row) =>
        row
          .map((cell) => {
            const text = String(cell);
            const safe =
              typeof cell === "string" && /^(?:\s*[=+\-@]|[\t\r\n])/.test(text)
                ? `'${text}`
                : text;
            return `"${safe.replace(/"/g, '""')}"`;
          })
          .join(","),
      )
      .join("\r\n") +
    "\r\n"
  );
}
