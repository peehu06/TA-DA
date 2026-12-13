import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, expect, test, vi } from "vitest";
import { FocusRuntime } from "../features/focus/FocusRuntime";
import {
  updateFocus,
  type FocusSnapshot,
} from "../features/focus/focus-service";
import { useFocus } from "../features/focus/focus-store";
import {
  clockLabel,
  remainingTime,
  useRemainingTime,
  weekBoundaries,
} from "../features/focus/focus-time";
import { StarGarden } from "../pages/StarGarden";
import { useLearning } from "../features/learning/learning-store";
import { useUniverse } from "../stores/universe";

vi.mock("../features/focus/focus-service", () => ({ updateFocus: vi.fn() }));

const minutes = [0, 0, 0, 0, 0, 0, 0];
const ready: FocusSnapshot = {
  timer: {
    phase: "focus",
    focusMinutes: 25,
    breakMinutes: 5,
    soundEnabled: false,
    taskId: null,
    timerId: null,
    endsAt: null,
    pausedMs: null,
  },
  history: [],
  historyPage: 0,
  stars: 0,
  dailyMinutes: minutes,
  completion: null,
};

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.restoreAllMocks();
  useFocus.setState({
    snapshot: null,
    busy: false,
    days: [],
    notice: null,
    error: null,
    failedAt: 0,
  });
  useUniverse.setState({ tasks: [], preferences: null });
  useLearning.setState({ data: null, error: null, busy: false });
});

test("full-screen focus keeps the same timer and Escape returns focus to the entry control", async () => {
  vi.mocked(updateFocus).mockResolvedValue(ready);
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <StarGarden />
    </MemoryRouter>,
  );
  const timer = await screen.findByRole("timer");
  const trigger = screen.getByRole("button", { name: "Full-screen focus" });
  await user.click(trigger);
  expect(
    screen.getByRole("button", { name: "Exit full screen" }),
  ).toHaveFocus();
  expect(screen.getByRole("timer")).toBe(timer);
  expect(
    screen.queryByRole("heading", { name: "Your constellation" }),
  ).not.toBeInTheDocument();
  await user.keyboard("{Escape}");
  expect(
    await screen.findByRole("heading", { name: "Your constellation" }),
  ).toBeVisible();
  expect(screen.getByRole("timer")).toBe(timer);
  expect(updateFocus).toHaveBeenCalledExactlyOnceWith(
    null,
    expect.any(Array),
    0,
  );
});

test("selects presets and starts a validated custom timer linked to a task", async () => {
  const user = userEvent.setup();
  vi.mocked(updateFocus).mockResolvedValue(ready);
  useUniverse.setState({
    tasks: [
      {
        id: "task",
        title: "Read a chapter",
        description: "",
        category: "",
        priority: "normal",
        createdAt: 0,
        updatedAt: 0,
        completedAt: null,
        dueAt: null,
      },
    ],
  });
  render(
    <MemoryRouter>
      <StarGarden />
    </MemoryRouter>,
  );
  const timer = await screen.findByRole("timer", {
    name: "Focus time remaining",
  });
  expect(timer).toHaveTextContent("25:00");
  await user.click(screen.getByRole("button", { name: "50 / 10" }));
  expect(timer).toHaveTextContent("50:00");
  await user.click(screen.getByRole("button", { name: "25 / 5" }));
  expect(timer).toHaveTextContent("25:00");
  await user.click(screen.getByRole("button", { name: "Custom" }));
  const focus = screen.getByLabelText("Focus minutes");
  const rest = screen.getByLabelText("Break minutes");
  await user.clear(focus);
  await user.type(focus, "0");
  await user.click(screen.getByRole("button", { name: "Start focus" }));
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Enter 1–180 focus minutes",
  );
  await user.clear(focus);
  await user.type(focus, "2");
  await user.clear(rest);
  await user.type(rest, "3");
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Task" }),
    "task",
  );
  await user.click(screen.getByRole("button", { name: "Start focus" }));
  expect(updateFocus).toHaveBeenLastCalledWith(
    {
      type: "start",
      phase: "focus",
      focusMinutes: 2,
      breakMinutes: 3,
      taskId: "task",
    },
    expect.any(Array),
    0,
  );
});

test("starts a focus interval with a subject and topic passed from Study Galaxy", async () => {
  const user = userEvent.setup();
  vi.mocked(updateFocus).mockResolvedValue(ready);
  useLearning.setState({
    data: {
      courses: [
        {
          id: "course",
          title: "Physics",
          description: "",
          period: "",
          archived: false,
          accent: "lavender",
          icon: "lucide:book",
          emblem: "shooting-star",
        },
      ],
      semesters: [],
      subjects: [
        {
          id: "subject",
          courseId: "course",
          semesterId: null,
          title: "Mechanics",
          icon: "book",
          color: "lavender",
          examOn: null,
          weeklyMinutes: 60,
          difficulty: "moderate",
          notes: "",
          resource: "",
        },
      ],
      units: [{ id: "unit", title: "Motion", subjectId: "subject" }],
      chapters: [{ id: "chapter", title: "First laws", unitId: "unit" }],
      topics: [
        {
          id: "topic",
          title: "Newton’s first law",
          chapterId: "chapter",
          notes: "",
          difficulty: "hard",
          estimatedMinutes: 30,
          revisionInterval: 7,
          reminderMinute: null,
          completed: false,
        },
      ],
      exams: [],
      studySessions: [],
      skills: [],
      milestones: [],
      steps: [],
      practiceSessions: [],
      certificates: [],
      topicSchedules: [],
      revisions: [],
      focusSessions: [],
      practiceReminders: [],
      attachments: [],
    },
    error: null,
    busy: false,
  });
  render(
    <MemoryRouter initialEntries={["/focus?subjectId=subject&topicId=topic"]}>
      <StarGarden />
    </MemoryRouter>,
  );
  expect(
    await screen.findByRole("combobox", { name: "Learning target" }),
  ).toHaveValue("subject");
  expect(screen.getByRole("combobox", { name: "Topic" })).toHaveValue("topic");
  await user.click(screen.getByRole("button", { name: "Start focus" }));
  expect(updateFocus).toHaveBeenLastCalledWith(
    {
      type: "start",
      phase: "focus",
      focusMinutes: 25,
      breakMinutes: 5,
      taskId: null,
      subjectId: "subject",
      topicId: "topic",
    },
    expect.any(Array),
    0,
  );
});

test("reconciles a restored timer on window focus and shows one new star and linked history", async () => {
  const now = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  const running: FocusSnapshot = {
    ...ready,
    timer: { ...ready.timer, timerId: "live", endsAt: now + 18_000 },
  };
  const completed: FocusSnapshot = {
    ...ready,
    timer: { ...ready.timer, phase: "break" },
    stars: 1,
    history: [
      {
        id: "live",
        taskId: "task",
        taskTitle: "Read a chapter",
        durationMinutes: 25,
        completedAt: now + 18_000,
      },
    ],
    dailyMinutes: [0, 0, 0, 0, 0, 0, 25],
    completion: { timerId: "live", phase: "focus" },
  };
  vi.mocked(updateFocus)
    .mockResolvedValueOnce(running)
    .mockResolvedValueOnce(completed);
  render(
    <MemoryRouter>
      <FocusRuntime />
      <StarGarden />
    </MemoryRouter>,
  );
  expect(await screen.findByRole("timer")).toHaveTextContent("00:18");
  clock.mockReturnValue(now + 30_000);
  act(() => window.dispatchEvent(new Event("focus")));
  expect(
    await screen.findByText("Focus complete. A new star is yours."),
  ).toBeVisible();
  expect(
    screen.getByRole("timer", { name: "Break time remaining" }),
  ).toHaveTextContent("05:00");
  expect(screen.getByRole("button", { name: "Start break" })).toBeEnabled();
  expect(screen.getByText("1 of 7 stars lit")).toBeVisible();
  expect(
    within(screen.getByRole("region", { name: "Session history" })).getByText(
      "Read a chapter",
    ),
  ).toBeVisible();
  expect(
    within(screen.getByRole("region", { name: "Focus activity" })).getAllByText(
      "25 min",
    ),
  ).toHaveLength(2);
});

test("requests pause, resume, reset, skip, and a persistent sound toggle", async () => {
  const user = userEvent.setup();
  const running: FocusSnapshot = {
    ...ready,
    timer: { ...ready.timer, timerId: "live", endsAt: Date.now() + 200_000 },
  };
  const paused: FocusSnapshot = {
    ...ready,
    timer: { ...running.timer, endsAt: null, pausedMs: 200_000 },
  };
  vi.mocked(updateFocus)
    .mockResolvedValueOnce(running)
    .mockResolvedValueOnce(paused)
    .mockResolvedValueOnce(running)
    .mockResolvedValueOnce(ready)
    .mockResolvedValueOnce(running)
    .mockResolvedValueOnce({
      ...ready,
      timer: { ...ready.timer, phase: "break" },
    })
    .mockResolvedValueOnce({
      ...ready,
      timer: { ...ready.timer, phase: "break", soundEnabled: true },
    });
  render(
    <MemoryRouter>
      <StarGarden />
    </MemoryRouter>,
  );
  await user.click(await screen.findByRole("button", { name: "Pause" }));
  expect(updateFocus).toHaveBeenLastCalledWith(
    { type: "pause", timerId: "live" },
    expect.any(Array),
    0,
  );
  expect(screen.getByRole("timer")).toHaveTextContent("03:20");
  await user.click(screen.getByRole("button", { name: "Resume" }));
  expect(updateFocus).toHaveBeenLastCalledWith(
    { type: "resume", timerId: "live" },
    expect.any(Array),
    0,
  );
  await user.click(screen.getByRole("button", { name: "Reset" }));
  expect(updateFocus).toHaveBeenLastCalledWith(
    { type: "reset", timerId: "live" },
    expect.any(Array),
    0,
  );
  await user.click(screen.getByRole("button", { name: "Start focus" }));
  await user.click(screen.getByRole("button", { name: "Skip" }));
  expect(updateFocus).toHaveBeenLastCalledWith(
    { type: "skip", timerId: "live" },
    expect.any(Array),
    0,
  );
  const sound = screen.getByRole("button", { name: "Completion sound" });
  await user.click(sound);
  expect(updateFocus).toHaveBeenLastCalledWith(
    { type: "sound", enabled: true },
    expect.any(Array),
    0,
  );
  expect(sound).toHaveAttribute("aria-pressed", "true");
});

test("computes clock display from timestamps and uses local calendar boundaries", () => {
  expect(remainingTime({ ...ready.timer, endsAt: 80_000 }, 55_000)).toBe(
    25_000,
  );
  expect(remainingTime({ ...ready.timer, endsAt: 80_000 }, 500_000)).toBe(0);
  expect(remainingTime({ ...ready.timer, pausedMs: 2_345 }, 500_000)).toBe(
    2_345,
  );
  expect(clockLabel(2_345)).toBe("00:03");
  const days = weekBoundaries(new Date(2026, 10, 3, 15));
  expect(days).toHaveLength(8);
  expect(days[6]).toBe(+new Date(2026, 10, 3));
  expect(days[7]).toBe(+new Date(2026, 10, 4));
});

test("updates the running display once per second and catches up on window focus", () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date(2026, 0, 1, 12));
    const startedAt = Date.now();
    const timer = {
      ...ready.timer,
      timerId: "running",
      endsAt: startedAt + 5_000,
    };
    const { result } = renderHook(() => useRemainingTime(timer));
    expect(result.current).toBe(5_000);

    act(() => vi.advanceTimersByTime(999));
    expect(result.current).toBe(5_000);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe(4_000);

    act(() => vi.advanceTimersByTime(2_000));
    expect(result.current).toBe(2_000);
    vi.setSystemTime(new Date(timer.endsAt! + 1_000));
    act(() => window.dispatchEvent(new Event("focus")));
    expect(result.current).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
