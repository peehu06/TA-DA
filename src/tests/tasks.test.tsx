import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { App } from "../App";
import { dashboardData, visibleTasks } from "../features/tasks/task-selectors";
import { storage, type Task } from "../services/storage";
import { useUniverse } from "../stores/universe";

vi.mock("../services/storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../services/storage")>();
  return {
    ...actual,
    storage: {
      list: vi.fn(),
      taskSnapshot: vi.fn(),
      updateTasks: vi.fn(),
      preferences: vi.fn(),
      save: vi.fn(),
      complete: vi.fn(),
      remove: vi.fn(),
      setPreferences: vi.fn(),
    },
  };
});

const preferences = {
  displayName: "",
  theme: "dark",
  reducedMotion: false,
} as const;
const task: Task = {
  id: "task-1",
  title: "Read chapter one",
  category: "Study",
  description: "",
  priority: "high",
  dueAt: null,
  completedAt: null,
  createdAt: 1,
  updatedAt: 1,
};

async function waitForDashboardReady() {
  await waitFor(
    () => {
      expect(useUniverse.getState().preferences).toEqual(preferences);
      expect(screen.getByText("A little room to breathe")).toBeVisible();
    },
    { timeout: 5_000 },
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  useUniverse.setState({
    tasks: [],
    preferences: null,
    loading: false,
    loadError: null,
  });
  vi.mocked(storage.list).mockResolvedValue([]);
  vi.mocked(storage.taskSnapshot).mockImplementation(async () => ({
    tasks: await storage.list(),
  }));
  vi.mocked(storage.preferences).mockResolvedValue(preferences);
});

afterEach(cleanup);

test("creates, edits, completes, searches, and confirms deletion", async () => {
  vi.mocked(storage.save)
    .mockResolvedValueOnce(task)
    .mockResolvedValueOnce({ ...task, title: "Read chapter two" });
  vi.mocked(storage.complete).mockResolvedValue({
    ...task,
    title: "Read chapter two",
    completedAt: Date.now(),
  });
  vi.mocked(storage.remove).mockResolvedValue(undefined);

  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <App />
    </MemoryRouter>,
  );
  await waitForDashboardReady();
  await user.click(screen.getByRole("button", { name: "Quick add" }));
  const create = await screen.findByRole(
    "dialog",
    { name: "A new task" },
    { timeout: 5_000 },
  );
  await user.click(within(create).getByRole("button", { name: "Add task" }));
  expect(await within(create).findByText("Enter a task name.")).toBeVisible();
  expect(storage.save).not.toHaveBeenCalled();
  await user.type(within(create).getByLabelText(/Task name/), task.title);
  await user.type(within(create).getByLabelText("Category"), task.category);
  await user.selectOptions(within(create).getByLabelText("Priority"), "high");
  await user.click(within(create).getByRole("button", { name: "Add task" }));
  expect(await screen.findByText(task.title)).toBeVisible();
  expect(storage.save).toHaveBeenCalledWith(
    {
      title: task.title,
      description: "",
      category: "Study",
      priority: "high",
      dueAt: null,
    },
    null,
  );

  await user.click(screen.getByRole("link", { name: "View tasks" }));
  await user.click(
    await screen.findByRole("button", { name: `Edit ${task.title}` }),
  );
  const edit = screen.getByRole("dialog", { name: "Edit task" });
  const name = within(edit).getByLabelText("Task name");
  await user.clear(name);
  await user.type(name, "Read chapter two");
  await user.click(within(edit).getByRole("button", { name: "Save changes" }));
  await user.click(
    await screen.findByRole("checkbox", { name: "Complete Read chapter two" }),
  );
  expect(await screen.findByText("1 of 1 complete")).toBeVisible();
  expect(storage.complete).toHaveBeenCalledWith(task.id, true);
  expect(document.querySelector(".task-sparkle")).toBeInTheDocument();

  await user.type(screen.getByLabelText("Search all tasks"), "study{Enter}");
  await user.click(screen.getByRole("button", { name: "Completed" }));
  expect(screen.getByText("Read chapter two")).toBeVisible();
  await user.click(
    screen.getByRole("button", { name: "Delete Read chapter two" }),
  );
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(storage.remove).not.toHaveBeenCalled();
  await user.click(
    screen.getByRole("button", { name: "Delete Read chapter two" }),
  );
  await user.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "Delete task",
    }),
  );
  expect(await screen.findByText("No matching tasks")).toBeVisible();
  expect(storage.remove).toHaveBeenCalledWith(task.id);
}, 15_000);

test("filters tasks at local day boundaries and counts the rolling week", () => {
  const today = new Date(2026, 10, 29, 12);
  const start = +new Date(2026, 10, 29);
  const tomorrow = +new Date(2026, 10, 30);
  const tasks = [
    { ...task, id: "overdue", dueAt: start - 1 },
    { ...task, id: "today", dueAt: start },
    { ...task, id: "future", dueAt: tomorrow },
    { ...task, id: "done", dueAt: start, completedAt: start },
    { ...task, id: "yesterday", completedAt: start - 1 },
  ];
  expect(
    visibleTasks(tasks, "Today", "", "due", today).map(({ id }) => id),
  ).toEqual(["today"]);
  expect(
    visibleTasks(tasks, "Upcoming", "", "due", today).map(({ id }) => id),
  ).toEqual(["future"]);
  expect(visibleTasks(tasks, "Completed", "other", "due", today)).toEqual([]);
  const data = dashboardData(tasks, today);
  expect(data).toMatchObject({ open: 3, dueToday: 1, completedToday: 1 });
  expect(data.week.map(({ count }) => count)).toEqual([0, 0, 0, 0, 0, 1, 1]);
});

test("filters tasks by category, priority, due date, and open status", () => {
  const today = new Date(2026, 10, 29, 12);
  const start = +new Date(2026, 10, 29);
  const tasks: Task[] = [
    { ...task, id: "study-overdue", category: "Study", dueAt: start - 1 },
    { ...task, id: "study-today", category: "Study", dueAt: start },
    {
      ...task,
      id: "home-upcoming",
      category: "Home",
      priority: "normal",
      dueAt: +new Date(2026, 10, 30),
    },
    {
      ...task,
      id: "home-no-date",
      category: "Home",
      priority: "low",
      dueAt: null,
    },
    {
      ...task,
      id: "study-complete",
      category: "Study",
      dueAt: start,
      completedAt: start,
    },
  ];
  expect(
    visibleTasks(tasks, "Open tasks", "", "due", today, {
      category: "Study",
      priority: "high",
      due: "today",
    }).map(({ id }) => id),
  ).toEqual(["study-today"]);
  expect(
    visibleTasks(tasks, "Open tasks", "", "due", today, {
      category: "",
      priority: "all",
      due: "overdue",
    }).map(({ id }) => id),
  ).toEqual(["study-overdue"]);
  expect(
    visibleTasks(tasks, "All tasks", "", "recent", today, {
      category: "Home",
      priority: "low",
      due: "no-date",
    }).map(({ id }) => id),
  ).toEqual(["home-no-date"]);
  expect(
    visibleTasks(tasks, "Completed", "", "recent", today, {
      category: "Study",
      priority: "high",
      due: "today",
    }).map(({ id }) => id),
  ).toEqual(["study-complete"]);
});

test("exposes compact category, priority, and due-date task filters", async () => {
  const user = userEvent.setup();
  const study = {
    ...task,
    id: "study",
    title: "Review moon phases",
    dueAt: Date.now() + 86_400_000,
  };
  const home = {
    ...task,
    id: "home",
    title: "Water the herbs",
    category: "Home",
    priority: "low" as const,
    dueAt: null,
  };
  vi.mocked(storage.list).mockResolvedValue([study, home]);
  render(
    <MemoryRouter>
      <App />
    </MemoryRouter>,
  );
  await screen.findByText(study.title);
  await user.click(screen.getByRole("link", { name: "TA-DA Tasks" }));
  await user.click(screen.getByText("Filters"));
  await user.selectOptions(
    screen.getByLabelText("Filter by category"),
    "Study",
  );
  await user.selectOptions(screen.getByLabelText("Filter by priority"), "high");
  await user.selectOptions(
    screen.getByLabelText("Filter by due date"),
    "upcoming",
  );
  expect(screen.getByText(study.title)).toBeVisible();
  expect(screen.queryByText(home.title)).not.toBeInTheDocument();
  await user.selectOptions(screen.getByLabelText("Filter by category"), "Home");
  await user.selectOptions(screen.getByLabelText("Filter by priority"), "low");
  await user.selectOptions(
    screen.getByLabelText("Filter by due date"),
    "no-date",
  );
  expect(screen.getByText(home.title)).toBeVisible();
  expect(screen.queryByText(study.title)).not.toBeInTheDocument();
});

test("shows storage errors and retries without showing invented totals", async () => {
  vi.mocked(storage.list).mockRejectedValueOnce("Local data is unavailable.");
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <App />
    </MemoryRouter>,
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Local data is unavailable.",
  );
  expect(screen.getAllByText("—")).toHaveLength(3);
  expect(screen.getByRole("button", { name: "Quick add" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Try again" }));
  await waitForDashboardReady();
});

test("saves profile and appearance settings and navigates to planned modules", async () => {
  const next = {
    displayName: "River",
    theme: "light",
    reducedMotion: true,
  } as const;
  vi.mocked(storage.setPreferences).mockResolvedValue(next);
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <App />
    </MemoryRouter>,
  );
  await waitForDashboardReady();
  const navigation = screen.getByRole("navigation", {
    name: "Main navigation",
  });
  expect(within(navigation).getAllByRole("link")).toHaveLength(15);
  await user.click(
    within(navigation).getByRole("link", { name: "Tiny Rituals" }),
  );
  expect(
    await screen.findByRole("heading", { name: "Tiny Rituals" }),
  ).toBeVisible();
  await user.click(
    within(navigation).getByRole("link", { name: "My Journey" }),
  );
  expect(
    await screen.findByRole("heading", { name: "My Journey" }),
  ).toBeVisible();
  await user.click(
    within(navigation).getByRole("link", { name: "PC Activity" }),
  );
  expect(
    await screen.findByRole("heading", {
      name: "Available on Windows desktop",
    }),
  ).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Enable tracking" }),
  ).not.toBeInTheDocument();
  await user.click(within(navigation).getByRole("link", { name: "Settings" }));
  await user.type(
    await screen.findByLabelText("Display name", {}, { timeout: 5_000 }),
    next.displayName,
  );
  await user.click(screen.getByRole("button", { name: "Lavender Daydream" }));
  await user.click(screen.getByRole("checkbox", { name: "Reduce motion" }));
  await user.click(screen.getByRole("button", { name: "Save settings" }));
  expect(await screen.findByText("Settings saved")).toBeVisible();
  expect(storage.setPreferences).toHaveBeenCalledWith(
    expect.objectContaining(next),
  );
  expect(document.documentElement).toHaveAttribute("data-theme", "light");
  expect(document.documentElement).toHaveAttribute("data-motion", "reduced");
  await user.click(
    within(navigation).getByRole("link", { name: "My Universe" }),
  );
  expect(
    screen.getByRole("heading", {
      name: /Good (morning|afternoon|evening), River\./,
    }),
  ).toBeVisible();
});

test("shows real task counts and saves widget visibility and order", async () => {
  vi.mocked(storage.list).mockResolvedValue([task]);
  vi.mocked(storage.setPreferences).mockImplementation(async (input) => input);
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <App />
    </MemoryRouter>,
  );
  expect(await screen.findByText(task.title)).toBeVisible();
  expect(screen.getByText("Open tasks").parentElement).toHaveTextContent("1");
  await user.click(screen.getByRole("button", { name: "Arrange widgets" }));
  const dialog = screen.getByRole("dialog", { name: "Arrange your universe" });
  await user.click(
    within(dialog).getByRole("button", { name: "Move Next reminder up" }),
  );
  await user.click(
    within(dialog).getByRole("checkbox", { name: "Reading today" }),
  );
  await user.click(within(dialog).getByRole("button", { name: "Save layout" }));
  expect(storage.setPreferences).toHaveBeenCalledWith(
    expect.objectContaining({
      studio: expect.objectContaining({
        dashboard: expect.objectContaining({
          order: expect.arrayContaining(["priorities", "reminders"]),
          hidden: ["reading"],
        }),
      }),
    }),
  );
  expect(document.querySelector(".universe-widget")).toHaveAttribute(
    "data-widget",
    "reminders",
  );
  expect(
    screen.queryByRole("heading", { name: "Reading today" }),
  ).not.toBeInTheDocument();
});
