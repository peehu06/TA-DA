import { dayStart } from "../tasks/task-dates";
import { MINUTE_MS } from "../focus/focus-time";
import type { ActiveMeditation, MeditationSession } from "./meditation-service";

export const presets = [1, 3, 5, 10, 15, 20, 30];

export function remaining(active: ActiveMeditation, now: number) {
  const total = active.durationMinutes * MINUTE_MS;
  return (
    active.pausedMs ??
    Math.max(0, Math.min(total, (active.endsAt ?? now) - now))
  );
}

export function breathingPhase(elapsedMs: number, seconds: number) {
  const phaseMs = seconds * 1000;
  const cycle = Math.max(0, elapsedMs) % (2 * phaseMs);
  const inhale = cycle < phaseMs;
  return {
    label: inhale ? "Inhale" : "Exhale",
    expansion: inhale ? cycle / phaseMs : (2 * phaseMs - cycle) / phaseMs,
  };
}

export function meditationDay(day: Date) {
  return [day.getFullYear(), day.getMonth() + 1, day.getDate()]
    .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, "0"))
    .join("-");
}

type DayTotal = { count: number; minutes: number };

export function meditationSummary(sessions: MeditationSession[], today: Date) {
  const days = new Map<string, DayTotal>();
  let total = 0;
  for (const session of sessions) {
    const date = meditationDay(new Date(session.completedAt));
    const row = days.get(date) ?? { count: 0, minutes: 0 };
    days.set(date, {
      count: row.count + 1,
      minutes: row.minutes + session.durationMinutes,
    });
    total += session.durationMinutes;
  }

  const todayKey = meditationDay(today);
  const activeDays = [...days.keys()].filter((key) => key <= todayKey).sort();
  let longest = 0;
  let run = 0;
  let previous = NaN;
  for (const key of activeDays) {
    const ordinal = Date.parse(key + "T00:00:00Z") / 86_400_000;
    run = ordinal === previous + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = ordinal;
  }
  const latest = activeDays[activeDays.length - 1];
  const yesterday = meditationDay(dayStart(today, -1));
  const current = latest === todayKey || latest === yesterday ? run : 0;
  const week = Array.from({ length: 7 }, (_, index) => {
    const day = dayStart(today, index - 6);
    return { day, minutes: days.get(meditationDay(day))?.minutes ?? 0 };
  });
  return { days, total, current, longest, week };
}
