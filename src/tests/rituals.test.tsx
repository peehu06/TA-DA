import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  dayPlan,
  habitStats,
  monthDays,
  weekDays,
} from "../features/rituals/calendar";
import {
  ritualStorage,
  useRituals,
  type Habit,
  type HabitLog,
  type Rituals,
} from "../features/rituals/ritual-service";
import { TinyRituals } from "../pages/TinyRituals";

const habit: Habit = {
  id: "habit",
  name: "Practice words",
  description: "",
  category: "Language",
  icon: "📖",
  color: "lavender",
  startsOn: "2026-11-27",
  endsOn: null,
  weekdays: 31,
  restDays: 0,
  target: null,
  unit: "",
  archivedAt: null,
};
const log = (
  day: string,
  status: HabitLog["status"],
  movedTo: string | null = null,
): HabitLog => ({
  habitId: habit.id,
  day,
  status,
  amount: null,
  movedTo,
  meditationId: null,
});
const fixture = (): Rituals => ({
  today: "2026-12-04",
  habits: [habit],
  logs: [],
  books: [],
  hobbies: [],
  sessions: [],
  milestones: [],
  reminders: [],
  waterLogs: [],
  focusSources: [],
  meditationSources: [],
  selected: null,
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useRituals.setState({ data: null, busy: false, error: null });
});

it("switches book layouts while retaining the saved book and its progress", async () => {
  const data = fixture();
  data.books.push({
    id: "book",
    title: "Synthetic Almanac",
    author: "River",
    genre: "",
    totalPages: 160,
    currentPage: 24,
    status: "reading",
    startsOn: null,
    finishedOn: null,
    notes: "",
    favorite: false,
    goalPages: null,
    imageId: null,
    archivedAt: null,
  });
  vi.spyOn(ritualStorage, "data").mockResolvedValue(data);
  const user = userEvent.setup();
  const { container } = render(
    <MemoryRouter initialEntries={["/habits?tab=reading"]}>
      <TinyRituals />
    </MemoryRouter>,
  );
  expect(await screen.findByText("Page 24 of 160")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Compact list" }));
  expect(container.querySelector("[data-shelf-layout]")).toHaveAttribute(
    "data-shelf-layout",
    "compact",
  );
  expect(screen.getByText("Synthetic Almanac")).toBeVisible();
  expect(ritualStorage.data).not.toHaveBeenCalledWith(expect.anything());
});

describe("habit calendar", () => {
  it("uses Monday weeks and complete month grids across DST and leap days", () => {
    expect(weekDays("2026-11-01")).toEqual([
      "2026-10-26",
      "2026-10-27",
      "2026-10-28",
      "2026-10-29",
      "2026-10-30",
      "2026-10-31",
      "2026-11-01",
    ]);
    expect(monthDays("2028-02-21")).toContain("2028-02-29");
    expect(monthDays("2028-02-21").length % 7).toBe(0);
  });
  it("skips gaps outside the schedule and neutral days, but breaks after incomplete past scheduled days", () => {
    const logs = [
      log("2026-11-27", "complete"),
      log("2026-11-30", "complete"),
      log("2026-12-01", "rest"),
      log("2026-12-02", "skipped"),
      log("2026-12-03", "complete"),
    ];
    expect(habitStats(habit, logs, "2026-12-04")).toEqual({
      current: 3,
      longest: 3,
      completed: 3,
      scheduled: 3,
      rate: 100,
    });
    expect(habitStats(habit, logs, "2026-12-05")).toEqual({
      current: 0,
      longest: 3,
      completed: 3,
      scheduled: 4,
      rate: 75,
    });
  });
  it("counts a rescheduled day once, including an otherwise unscheduled Saturday", () => {
    const logs = [
      log("2026-12-04", "rescheduled", "2026-12-05"),
      log("2026-12-05", "complete"),
    ];
    expect(dayPlan(habit, logs, "2026-12-05").scheduled).toBe(true);
    const result = habitStats(
      { ...habit, startsOn: "2026-12-04" },
      logs,
      "2026-12-05",
    );
    expect(result).toMatchObject({
      current: 1,
      longest: 1,
      scheduled: 1,
      rate: 100,
    });
  });
});

it("completes one daily entry, displays a bloom, and undoes the entry", async () => {
  const data = fixture();
  const rpc = vi
    .spyOn(ritualStorage, "data")
    .mockImplementation(async (action) => {
      if (action?.type === "logHabit")
        data.logs = action.status ? [log(action.day, action.status)] : [];
      return { ...data };
    });
  render(
    <MemoryRouter>
      <TinyRituals />
    </MemoryRouter>,
  );
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole("button", { name: "Complete Practice words" }),
  );
  expect(await screen.findByRole("button", { name: "Bloom 1" })).toBeVisible();
  expect(screen.getByText("1 of 1 complete", { exact: false })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Undo" }));
  expect(
    await screen.findByRole("button", { name: "Complete Practice words" }),
  ).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Bloom 1" }),
  ).not.toBeInTheDocument();
  expect(rpc).toHaveBeenLastCalledWith(
    expect.objectContaining({
      type: "logHabit",
      status: null,
      day: "2026-12-04",
    }),
  );
});
