import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { MyJourney } from "../pages/MyJourney";
import {
  initialQuery,
  journeyStorage,
  useJourney,
  type Snapshot,
} from "../features/journey/journey-store";
import { formatValue } from "../features/planner/planner-store";
import {
  habitRows,
  meditationStreak,
  reportRows,
  toCsv,
} from "../features/journey/report";
import { trend } from "../features/journey/JourneyCharts";
import { useWorkspaceMode } from "../features/workspace/workspace-mode";

const data: Snapshot = {
  today: "2026-12-04",
  start: "2026-11-30",
  end: "2026-12-04",
  totals: { tasks: 2 },
  dates: {
    "2026-12-02": {
      tasks: 2,
      focusMinutes: 0,
      studyMinutes: 0,
      practiceMinutes: 0,
      meditationMinutes: 0,
      readingMinutes: 0,
      pages: 0,
      habits: 0,
      hobbies: 0,
    },
  },
  reopened: 0,
  deadlines: [],
  exams: [],
  certificates: [],
  courses: [],
  subjects: [],
  skills: [],
  tasks: [],
  books: [],
  habits: [],
  logs: [],
  meditationDays: [],
  history: [],
  breakdowns: {
    taskCategories: [],
    taskPriorities: [],
    studySubjects: [],
    skillPractice: [],
    skillMilestones: [],
    focusTasks: [],
    focusSubjects: [],
    focusSkills: [],
  },
  plans: [],
  sources: [],
  achievements: [],
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useJourney.setState({
    data: null,
    query: initialQuery,
    applied: null,
    busy: false,
    error: null,
  });
  useWorkspaceMode.setState({ mode: "standalone" });
});

it("fills unrecorded dates and groups weeks starting Monday", () => {
  expect(trend(data, "tasks", false).rows.map((row) => row.value)).toEqual([
    0, 0, 2, 0, 0,
  ]);
  expect(trend(data, "tasks", true).rows).toEqual([
    { day: "2026-11-30", value: 2 },
  ]);
  expect(
    meditationStreak(["2026-11-30", "2026-12-01", "2026-12-03"], data.today),
  ).toEqual({ current: 1, longest: 2 });
});

it("formats zero without a negative sign", () => {
  expect(formatValue(-0)).toBe("0");
});

it("filters the Journey Timeline from saved history without loading private notes", async () => {
  const snapshot: Snapshot = {
    ...data,
    history: [
      {
        id: "focus-1",
        family: "focus",
        day: "2026-12-02",
        duration: 25,
        quantity: 0,
        title: "Drafted a chapter",
        ownerId: null,
      },
      {
        id: "reading-1",
        family: "reading",
        day: "2026-12-03",
        duration: 20,
        quantity: 12,
        title: "Read twelve pages",
        ownerId: null,
      },
    ],
  };
  vi.spyOn(journeyStorage, "read").mockResolvedValue(snapshot);
  const privateRead = vi.spyOn(journeyStorage, "privateEntries");
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <MyJourney />
    </MemoryRouter>,
  );
  await user.click(
    await screen.findByRole("button", { name: "Journey Timeline" }),
  );
  expect(await screen.findByText("Drafted a chapter")).toBeVisible();
  expect(screen.getByText("Read twelve pages")).toBeVisible();
  await user.selectOptions(screen.getByLabelText("Activity category"), "focus");
  expect(screen.getByText("Drafted a chapter")).toBeVisible();
  expect(screen.queryByText("Read twelve pages")).not.toBeInTheDocument();
  expect(privateRead).not.toHaveBeenCalled();
});

it("does not spin up another request loop when the initial Journey read fails", async () => {
  const read = vi
    .spyOn(journeyStorage, "read")
    .mockRejectedValue("The workspace is unavailable.");
  render(
    <MemoryRouter>
      <MyJourney />
    </MemoryRouter>,
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "The workspace is unavailable.",
  );
  await new Promise((resolve) => window.setTimeout(resolve, 25));
  expect(read).toHaveBeenCalledTimes(1);
});

it("applies the Tiny Rituals schedule and ignores unscheduled and rest days", () => {
  const habit = {
    id: "habit",
    name: "Read",
    startsOn: "2026-11-30",
    endsOn: null,
    weekdays: 31,
    restDays: 2,
    archivedAt: null,
  };
  const logs: Snapshot["logs"] = [
    {
      habitId: "habit",
      day: "2026-11-30",
      status: "complete",
      movedTo: null,
      amount: null,
    },
    {
      habitId: "habit",
      day: "2026-12-02",
      status: "rest",
      movedTo: null,
      amount: null,
    },
    {
      habitId: "habit",
      day: "2026-12-03",
      status: "complete",
      movedTo: null,
      amount: null,
    },
  ];
  expect(habitRows({ ...data, habits: [habit], logs })[0]).toMatchObject({
    completed: 2,
    scheduled: 2,
    restDays: 1,
    rate: 100,
    current: 2,
    longest: 2,
  });
});

it("quotes CSV fields and prevents spreadsheet formula interpretation", () => {
  const output = toCsv([
    ["=SUM(1,2)", 'notes "with quotes"\nnext line', -1],
    ["  +123", "plain", 2],
  ]);
  expect(output).toContain('"\'=SUM(1,2)"');
  expect(output).toContain('"notes ""with quotes""\nnext line"');
  expect(output).toContain('"-1"');
  expect(output).toContain('"\'  +123"');
  expect(reportRows(data).some((row) => row[0] === "Report reflection")).toBe(
    false,
  );
  expect(reportRows(data, "Connected workspace")).toContainEqual([
    "Source",
    "Workspace",
    "Connected workspace",
  ]);
});

it("previews private report rows by request and excludes them from exports", async () => {
  vi.spyOn(journeyStorage, "read").mockResolvedValue(data);
  const getPrivate = vi
    .spyOn(journeyStorage, "privateEntries")
    .mockResolvedValue([
      { day: "2026-12-02", kind: "Journal entry", text: "A private example" },
    ]);
  const save = vi.spyOn(journeyStorage, "csv").mockResolvedValue("saved.csv");
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <MyJourney />
    </MemoryRouter>,
  );
  await user.click(await screen.findByRole("button", { name: "Reports" }));
  const preview = await screen.findByRole("article", {
    name: "Report preview",
  });
  expect(getPrivate).not.toHaveBeenCalled();
  await user.click(screen.getByText("Preview private content"));
  await user.click(screen.getByLabelText("Little Star journal entries"));
  expect(getPrivate).not.toHaveBeenCalled();
  await user.click(
    screen.getByRole("button", { name: "Preview selected content" }),
  );
  expect(await within(preview).findByText("A private example")).toBeVisible();
  await user.type(
    screen.getByLabelText("Report reflection (optional)"),
    "A private draft",
  );
  const print = document.querySelector(".journey-print-report");
  expect(print).toBeInTheDocument();
  expect(print).not.toHaveTextContent(/A private example|A private draft/);
  await user.click(
    screen.getByRole("button", { name: /Save CSV|Download CSV/ }),
  );
  expect(save).toHaveBeenCalledWith(
    "ta-da-journey-2026-11-30-to-2026-12-04.csv",
    expect.not.stringContaining("A private example"),
  );
  expect(save.mock.calls[0]?.[1]).not.toContain("A private draft");
  await user.click(screen.getByLabelText("Little Star journal entries"));
  expect(
    within(preview).queryByText("A private example"),
  ).not.toBeInTheDocument();
});

it("labels the authoritative connected source and pauses stale report output", async () => {
  useWorkspaceMode.setState({ mode: "connected" });
  useJourney.setState({
    data,
    query: initialQuery,
    applied: initialQuery,
    busy: false,
    error: "The shared workspace is temporarily unavailable.",
  });
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <MyJourney />
    </MemoryRouter>,
  );
  expect(screen.getByText("PC Activity stays on this device")).toBeVisible();
  expect(
    screen.getByText(/last confirmed statistics.*out of date/i),
  ).toBeVisible();
  await user.click(await screen.findByRole("button", { name: "Reports" }));
  expect(screen.getByText(/Connected workspace ·/)).toBeVisible();
  expect(screen.getByText(/export and print are paused/i)).toBeVisible();
  expect(screen.queryByText("Preview private content")).not.toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: /Save CSV|Download CSV/ }),
  ).toBeDisabled();
  expect(
    screen.getByRole("button", { name: /Print \/ Save as PDF/ }),
  ).toBeDisabled();
});
