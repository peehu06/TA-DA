import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { calendarState } from "../features/planner/PlannerViews";
import {
  coverStyles,
  covers,
  formatValue,
  goalDone,
  plannerStorage,
  usePlanner,
  type Activity,
  type Goal,
  type Plan,
} from "../features/planner/planner-store";
import {
  MonthlyPlanner,
  plannerInitialView,
  planStatus,
} from "../pages/MonthlyPlanner";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  usePlanner.setState({ data: null, selected: null, error: null, busy: false });
});

it("labels calendar rest and completed dates using the date’s own records", () => {
  const day = "2026-12-04";
  const activity: Activity = {
    id: "row",
    planId: "plan",
    day,
    completedAt: 123,
    title: "Reading",
    kind: "reading",
    notes: "",
    minute: null,
    priority: "normal",
    goalId: null,
    taskId: null,
    position: 1,
  };
  expect(calendarState({ days: [], activities: [activity] }, day)).toBe(
    "Complete",
  );
  expect(
    calendarState(
      { days: [{ day, rest: true, notes: "" }], activities: [activity] },
      day,
    ),
  ).toBe("Rest day");
  expect(
    calendarState(
      { days: [], activities: [{ ...activity, completedAt: null }] },
      day,
    ),
  ).toBe("1 planned");
  expect(
    calendarState({ days: [], activities: [activity] }, "2026-12-05"),
  ).toBe("Open day");
  const goal = { value: 0.1 + 0.2, target: 0.3, completedAt: null } as Goal;
  expect(goalDone(goal)).toBe(true);
});

it("opens the daily plan on compact screens while preserving explicit views", () => {
  expect(plannerInitialView("Overview", true)).toBe("Daily Planner");
  expect(plannerInitialView("Overview", false)).toBe("Overview");
  expect(plannerInitialView("Goals", true)).toBe("Goals");
});

it("offers the five named covers and reports plan state from saved dates and goals", () => {
  expect(coverStyles.map((style) => covers[style])).toEqual([
    "Celestial Night",
    "Lavender Journal",
    "Botanical Garden",
    "Peach Daydream",
    "Minimal Cream",
  ]);
  const plan = {
    id: "plan",
    title: "A season",
    description: "",
    startsOn: "2026-11-01",
    endsOn: "2026-11-30",
    color: "lavender",
    cover: "celestialNight",
    rewards: true,
    status: "active",
    dayNumber: 30,
    dayCount: 30,
    goalCount: 2,
    goalsComplete: 2,
    todayActivities: [],
    nextMilestone: null,
  } as Plan;
  expect(planStatus(plan, "2026-12-01")).toBe("Completed");
  expect(planStatus({ ...plan, goalsComplete: 1 }, "2026-12-01")).toBe("Ended");
  expect(planStatus({ ...plan, status: "paused" }, "2026-12-01")).toBe(
    "Paused",
  );
  expect(formatValue(-0)).toBe("0");
});

it("creates a plan using an inclusive 30-day preset", async () => {
  const rpc = vi
    .spyOn(plannerStorage, "data")
    .mockResolvedValue({ today: "2026-12-04", plans: [], detail: null });
  render(
    <MemoryRouter>
      <MonthlyPlanner />
    </MemoryRouter>,
  );
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "New plan" }));
  await user.type(screen.getByLabelText("Plan name"), "A December plan");
  await user.click(screen.getByRole("button", { name: "Use 30 days" }));
  expect(screen.getByLabelText("End date")).toHaveValue("2027-01-02");
  await user.click(screen.getByRole("button", { name: "Lavender Journal" }));
  expect(
    screen.getByRole("button", { name: "Lavender Journal" }),
  ).toHaveAttribute("aria-pressed", "true");
  await user.click(screen.getByRole("button", { name: "Save plan" }));
  expect(rpc).toHaveBeenCalledWith(
    null,
    expect.objectContaining({
      type: "savePlan",
      input: expect.objectContaining({
        startsOn: "2026-12-04",
        endsOn: "2027-01-02",
        cover: "lavenderJournal",
      }),
    }),
  );
});
