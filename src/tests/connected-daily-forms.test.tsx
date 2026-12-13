import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => true,
  invoke: vi.fn(),
}));
import { HabitForm, BookForm } from "../features/rituals/RitualForms";
import { PlanForm } from "../features/planner/PlannerForms";
import {
  useRituals,
  ritualStorage,
  type Rituals,
} from "../features/rituals/ritual-service";
import { usePlanner, plannerStorage } from "../features/planner/planner-store";
import { useWorkspaceMode } from "../features/workspace/workspace-mode";

const data = (): Rituals => ({
  revision: "a".repeat(64),
  today: "2026-12-10",
  habits: [],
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
beforeEach(() => {
  useWorkspaceMode.setState({ mode: "connected" });
  useRituals.setState({ data: data(), error: null, busy: false });
  usePlanner.setState({
    data: {
      revision: "a".repeat(64),
      today: "2026-12-10",
      plans: [],
      detail: null,
    },
    selected: null,
    error: null,
    busy: false,
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useWorkspaceMode.setState({ mode: "standalone" });
});

it("preserves a ritual draft and its original revision/request ID after conflict and refresh", async () => {
  const rpc = vi
    .spyOn(ritualStorage, "data")
    .mockImplementation(async (action) => {
      if (action) throw "Shared records changed. Your draft is preserved.";
      return { ...data(), revision: "b".repeat(64) };
    });
  const close = vi.fn();
  const user = userEvent.setup();
  render(<HabitForm today="2026-12-10" close={close} />);
  const dialog = screen.getByRole("dialog");
  await user.type(
    within(dialog).getByLabelText("Habit name"),
    "My draft habit",
  );
  act(() =>
    useRituals.setState({ data: { ...data(), revision: "b".repeat(64) } }),
  );
  await user.click(within(dialog).getByRole("button", { name: "Save habit" }));
  expect(within(dialog).getByRole("alert")).toHaveTextContent(
    "Your draft is preserved",
  );
  await user.click(
    within(dialog).getByRole("button", {
      name: "Retrieve latest records (keep draft)",
    }),
  );
  await user.click(within(dialog).getByRole("button", { name: "Save habit" }));
  const writes = rpc.mock.calls.filter(([action]) => action);
  expect(writes).toHaveLength(2);
  expect(writes[0][1]?.revision).toBe("a".repeat(64));
  expect(writes[1][1]).toEqual(writes[0][1]);
  expect(within(dialog).getByLabelText("Habit name")).toHaveValue(
    "My draft habit",
  );
  expect(close).not.toHaveBeenCalled();
});

it("preserves a planner draft and keeps its original request across refresh", async () => {
  const rpc = vi
    .spyOn(plannerStorage, "data")
    .mockImplementation(async (_selected, action) => {
      if (action) throw "Shared records changed. Your draft is preserved.";
      return {
        revision: "b".repeat(64),
        today: "2026-12-10",
        plans: [],
        detail: null,
      };
    });
  const close = vi.fn();
  const user = userEvent.setup();
  render(<PlanForm today="2026-12-10" close={close} />);
  const dialog = screen.getByRole("dialog");
  await user.type(within(dialog).getByLabelText("Plan name"), "My draft plan");
  act(() =>
    usePlanner.setState({
      data: {
        revision: "b".repeat(64),
        today: "2026-12-10",
        plans: [],
        detail: null,
      },
    }),
  );
  await user.click(within(dialog).getByRole("button", { name: "Save plan" }));
  expect(within(dialog).getByRole("alert")).toHaveTextContent(
    "Your draft is preserved",
  );
  await user.click(
    within(dialog).getByRole("button", {
      name: "Retrieve latest records (keep draft)",
    }),
  );
  await user.click(within(dialog).getByRole("button", { name: "Save plan" }));
  const writes = rpc.mock.calls.filter(([, action]) => action);
  expect(writes).toHaveLength(2);
  expect(writes[0][2]?.revision).toBe("a".repeat(64));
  expect(writes[1][2]).toEqual(writes[0][2]);
  expect(within(dialog).getByLabelText("Plan name")).toHaveValue(
    "My draft plan",
  );
  expect(close).not.toHaveBeenCalled();
});

it("does not offer private reading notes in Connected book editing", () => {
  render(<BookForm close={vi.fn()} />);
  expect(screen.queryByLabelText("Personal notes")).not.toBeInTheDocument();
  expect(screen.getByRole("dialog")).toHaveTextContent(
    "Private notes remain on the server",
  );
});
