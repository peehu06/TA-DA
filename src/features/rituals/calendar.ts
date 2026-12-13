import type { Habit, HabitLog } from "./ritual-service";

const DAY = 86_400_000;
const utc = (date: string) => Date.parse(`${date}T00:00:00Z`);
export const weekdayNames = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
export const dayIndex = (day: string) =>
  (new Date(utc(day)).getUTCDay() + 6) % 7;
export const shiftDay = (day: string, count: number) =>
  new Date(utc(day) + DAY * count).toISOString().slice(0, 10);
export const labelDay = (
  day: string,
  options: Intl.DateTimeFormatOptions = { dateStyle: "medium" },
) =>
  new Intl.DateTimeFormat(undefined, { ...options, timeZone: "UTC" }).format(
    utc(day),
  );
export const weekDays = (day: string) =>
  Array.from({ length: 7 }, (_, i) => shiftDay(day, i - dayIndex(day)));

export function monthDays(day: string) {
  const first = `${day.slice(0, 7)}-01`;
  const next = new Date(utc(first));
  next.setUTCMonth(next.getUTCMonth() + 1);
  const count = (Number(next) - utc(first)) / DAY;
  const start = dayIndex(first);
  return Array.from({ length: Math.ceil((start + count) / 7) * 7 }, (_, i) =>
    shiftDay(first, i - start),
  );
}

export function changeMonth(day: string, direction: number) {
  const value = new Date(utc(`${day.slice(0, 7)}-01`));
  value.setUTCMonth(value.getUTCMonth() + direction);
  return value.toISOString().slice(0, 10);
}

const hasDay = (mask: number, day: string) =>
  Boolean(mask & (1 << dayIndex(day)));
type Schedule = Pick<Habit, "startsOn" | "endsOn" | "weekdays" | "restDays">;
type CalendarLog = Pick<HabitLog, "status" | "day" | "movedTo">;
const inRange = (habit: Schedule, day: string) =>
  day >= habit.startsOn && (habit.endsOn === null || day <= habit.endsOn);
const weeklyMask = (habit: Schedule) => habit.weekdays & ~habit.restDays;
export function dayPlan(habit: Habit, logs: HabitLog[], day: string) {
  const log = logs.find((entry) => entry.day === day);
  const moved = logs.some((entry) => entry.movedTo === day);
  const scheduled =
    inRange(habit, day) && (hasDay(weeklyMask(habit), day) || moved);
  return {
    log,
    scheduled,
    rest:
      log?.status === "rest" ||
      (inRange(habit, day) && hasDay(habit.restDays, day) && !moved),
    moved,
  };
}

export const neutral = (log: CalendarLog | undefined) =>
  log?.status === "rest" ||
  log?.status === "skipped" ||
  log?.status === "rescheduled";

export function habitStats(
  habit: Schedule,
  logs: CalendarLog[],
  today: string,
  from = habit.startsOn,
  through = today,
) {
  const complete: string[] = [];
  const overrides = new Map<string, number>();
  const mask = weeklyMask(habit);
  const moved = new Set(
    logs.flatMap((log) => (log.movedTo ? [log.movedTo] : [])),
  );
  for (const day of moved)
    if (inRange(habit, day) && !hasDay(mask, day)) overrides.set(day, 1);
  for (const log of logs) {
    if (
      !inRange(habit, log.day) ||
      !(hasDay(mask, log.day) || moved.has(log.day))
    )
      continue;
    if (neutral(log)) overrides.set(log.day, (overrides.get(log.day) ?? 0) - 1);
    if (log.status === "complete" && log.day <= through && log.day >= from)
      complete.push(log.day);
  }
  function opportunities(from: string, to: string) {
    const first = from < habit.startsOn ? habit.startsOn : from;
    const last = habit.endsOn && to > habit.endsOn ? habit.endsOn : to;
    const days = (utc(last) - utc(first)) / DAY + 1;
    if (days <= 0) return 0;
    const full = Math.floor(days / 7);
    let sum =
      full * weekdayNames.filter((_, index) => mask & (1 << index)).length;
    for (let i = 0; i < days % 7; i++)
      if (hasDay(mask, shiftDay(first, i))) sum++;
    for (const [day, count] of overrides)
      if (day >= first && day <= last) sum += count;
    return sum;
  }
  complete.sort();
  let longest = 0,
    run = 0;
  let previous: string | undefined;
  for (const day of complete) {
    run =
      previous && opportunities(shiftDay(previous, 1), shiftDay(day, -1)) === 0
        ? run + 1
        : 1;
    longest = Math.max(longest, run);
    previous = day;
  }
  const lastClosed =
    through < today || previous === today ? through : shiftDay(today, -1);
  const current =
    previous && opportunities(shiftDay(previous, 1), lastClosed) === 0
      ? run
      : 0;
  const scheduled = opportunities(from, lastClosed);
  return {
    current,
    longest,
    completed: complete.length,
    scheduled,
    rate: scheduled ? Math.round((100 * complete.length) / scheduled) : null,
  };
}
