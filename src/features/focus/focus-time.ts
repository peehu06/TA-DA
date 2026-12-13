import { useEffect, useState } from "react";
import { dayStart } from "../tasks/task-dates";
import type { FocusTimer } from "./focus-service";

export const MINUTE_MS = 60_000;
export const HISTORY_PAGE_SIZE = 10;
const DISPLAY_TICK_MS = 1_000;

export function weekBoundaries(today = new Date()) {
  return Array.from({ length: 8 }, (_, index) => +dayStart(today, index - 6));
}

export function intervalMinutes(timer: FocusTimer) {
  return timer.phase === "focus" ? timer.focusMinutes : timer.breakMinutes;
}

export function remainingTime(timer: FocusTimer, now: number) {
  const total = intervalMinutes(timer) * MINUTE_MS;
  if (timer.pausedMs !== null) return timer.pausedMs;
  if (timer.endsAt === null) return total;
  return Math.max(0, Math.min(total, timer.endsAt - now));
}

export function clockLabel(milliseconds: number) {
  const seconds = Math.ceil(milliseconds / 1000);
  return [Math.floor(seconds / 60), seconds % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

export function durationLabel(minutes: number) {
  const hours = Math.floor(minutes / 60);
  return hours
    ? `${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`
    : `${minutes} min`;
}

export function useRemainingTime(timer: FocusTimer) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (timer.endsAt === null) return;
    const tick = () => setNow(Date.now());
    tick();
    const clock = window.setInterval(tick, DISPLAY_TICK_MS);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(clock);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [timer.endsAt]);
  return remainingTime(timer, now);
}
