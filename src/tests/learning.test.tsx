import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { StudyGalaxy } from "../pages/StudyGalaxy";
import { SkillConstellation } from "../pages/SkillConstellation";
import {
  activityWeek,
  countdown,
  practiceActivity,
  progress,
  revisionSummary,
  studyActivity,
  upcomingExams,
} from "../features/learning/learning-selectors";
import {
  learningStorage,
  type LearningData,
} from "../features/learning/learning-service";
import { useLearning } from "../features/learning/learning-store";
import { useWorkspaceMode } from "../features/workspace/workspace-mode";

const today = new Date(2026, 10, 29, 12);
const time = today.getTime();
const fixtures = (): LearningData => ({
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
      examOn: "2026-11-30",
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
  studySessions: [
    {
      id: "manual-study",
      subjectId: "subject",
      topicId: null,
      startedAt: time - 120 * 60_000,
      endedAt: time,
      notes: "",
    },
  ],
  skills: [
    {
      id: "skill",
      title: "Piano",
      category: "Music",
      description: "",
      goal: "Learn one piece",
      deadline: null,
      weeklyMinutes: 90,
      archived: false,
    },
  ],
  milestones: [
    {
      id: "milestone",
      title: "First scale",
      skillId: "skill",
      targetOn: null,
      completed: false,
      resource: "",
      notes: "",
    },
  ],
  steps: [],
  practiceSessions: [
    {
      id: "manual-practice",
      skillId: "skill",
      startedAt: time - 35 * 60_000,
      endedAt: time,
      notes: "",
    },
  ],
  certificates: [],
  topicSchedules: [],
  revisions: [],
  attachments: [],
  practiceReminders: [],
  focusSessions: [
    {
      id: "focus-study",
      subjectId: "subject",
      topicId: "topic",
      skillId: null,
      durationMinutes: 25,
      endedAt: time,
      startedAt: time - 25 * 60_000,
    },
    {
      id: "focus-practice",
      subjectId: null,
      topicId: null,
      skillId: "skill",
      durationMinutes: 25,
      endedAt: time,
      startedAt: time - 25 * 60_000,
    },
  ],
});

beforeEach(() => {
  useWorkspaceMode.setState({ mode: "standalone" });
  useLearning.setState({ data: fixtures(), error: null, busy: false });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useWorkspaceMode.setState({ mode: "standalone" });
});

describe("learning statistics", () => {
  it("combines manual and linked focus records with separate local study and practice totals", () => {
    const data = fixtures();
    expect(activityWeek(studyActivity(data), today).minutes).toBe(145);
    expect(activityWeek(practiceActivity(data), today).minutes).toBe(60);
    expect(
      activityWeek(studyActivity(data), new Date(2026, 11, 7)).minutes,
    ).toBe(0);
    expect(
      progress([
        { completed: true },
        { completed: false },
        { completed: true },
      ]),
    ).toEqual({ complete: 2, total: 3, percent: 67 });
  });

  it("uses local calendar dates for exams and revision consistency", () => {
    const data = fixtures();
    expect(upcomingExams(data, today)[0].title).toBe("Mechanics exam");
    expect(countdown(today, "2026-11-30")).toBe("Tomorrow");
    expect(countdown(new Date(2026, 2, 7, 23, 59), "2026-03-09")).toBe(
      "2 days away",
    );
    expect(
      revisionSummary(
        [
          {
            id: "r1",
            topicId: "topic",
            completedAt: time,
            scheduledOn: "2026-11-29",
            notes: "",
          },
          {
            id: "r2",
            topicId: "topic",
            completedAt: time,
            scheduledOn: "2026-11-28",
            notes: "",
          },
        ],
        today,
      ),
    ).toEqual({ recent: 2, activeDays: 1, scheduled: 2, onTime: 1 });
  });
});

describe("learning workspaces", () => {
  it("keeps a connected draft revision and request ID across refresh and conflict", async () => {
    useWorkspaceMode.setState({ mode: "connected" });
    useLearning.setState({ data: { ...fixtures(), revision: "a".repeat(64) } });
    const update = vi
      .spyOn(learningStorage, "update")
      .mockRejectedValue(
        "Academic records changed on the server. Your draft is preserved.",
      );
    vi.spyOn(learningStorage, "read").mockResolvedValue({
      ...fixtures(),
      revision: "b".repeat(64),
    });
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <StudyGalaxy today={today} />
      </MemoryRouter>,
    );
    await user.click(screen.getByRole("button", { name: "Add course" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText("Name"), "Preserved draft");
    act(() =>
      useLearning.setState({
        data: { ...fixtures(), revision: "b".repeat(64) },
      }),
    );
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByLabelText("Name")).toHaveValue(
      "Preserved draft",
    );
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "Your draft is preserved",
    );
    await user.click(
      within(dialog).getByRole("button", {
        name: "Retrieve latest records (keep draft)",
      }),
    );
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(update).toHaveBeenCalledTimes(2);
    expect(update.mock.calls[0][1]).toBe("a".repeat(64));
    expect(update.mock.calls[1][1]).toBe("a".repeat(64));
    expect(update.mock.calls[1][2]).toBe(update.mock.calls[0][2]);
    expect(within(dialog).getByLabelText("Name")).toHaveValue(
      "Preserved draft",
    );
  });
  it("guards an edited learning form before discarding it", async () => {
    const update = vi.spyOn(learningStorage, "update");
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <StudyGalaxy today={today} />
      </MemoryRouter>,
    );
    await user.click(screen.getByRole("button", { name: "Add course" }));
    const dialog = screen.getByRole("dialog", { name: "Add course" });
    await user.type(within(dialog).getByLabelText("Name"), "A draft course");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "Some changes are not saved yet.",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Keep editing" }),
    );
    expect(within(dialog).getByLabelText("Name")).toHaveValue("A draft course");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await user.click(
      within(dialog).getByRole("button", { name: "Discard changes" }),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();
  });

  it("submits a new course through Zustand and displays the saved course", async () => {
    const update = vi
      .spyOn(learningStorage, "update")
      .mockImplementation(async (action) => {
        if (action.type !== "save" || action.record.entity !== "course")
          throw Error("Expected course");
        const data = fixtures();
        data.courses.push({ id: "new", ...action.record.input });
        return data;
      });
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <StudyGalaxy today={today} />
      </MemoryRouter>,
    );
    await user.click(screen.getByRole("button", { name: "Add course" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText("Name"), "Astronomy");
    await user.type(
      within(dialog).getByLabelText("Academic year or study period"),
      "2026–27",
    );
    within(dialog).getByRole("radio", { name: "Lavender" }).focus();
    await user.keyboard("{ArrowRight}{ArrowRight}");
    expect(within(dialog).getByRole("radio", { name: "Sage" })).toBeChecked();
    await user.click(within(dialog).getByRole("radio", { name: "Moon" }));
    await user.click(
      within(dialog).getByRole("radio", { name: "Lavender sprig" }),
    );
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    const astronomyButtons = await screen.findAllByRole("button", {
      name: /Astronomy/,
    });
    expect(
      astronomyButtons.some((button) =>
        button.classList.contains("learning-course-card-select"),
      ),
    ).toBe(true);
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "save",
        id: null,
        record: {
          entity: "course",
          input: {
            title: "Astronomy",
            period: "2026–27",
            description: "",
            archived: false,
            accent: "sage",
            icon: "lucide:moon",
            emblem: "lavender-sprig",
          },
        },
      }),
    );
    const astronomyButton = astronomyButtons.find((button) =>
      button.classList.contains("learning-course-card-select"),
    );
    const astronomy = astronomyButton?.closest(
      ".learning-course-card",
    ) as HTMLElement | null;
    expect(astronomy).not.toBeNull();
    expect(astronomy).toHaveAttribute("data-course-accent", "sage");
    if (!astronomy) throw new Error("Astronomy course card was not rendered.");
    await user.click(
      within(astronomy).getByRole("button", { name: "Edit Astronomy" }),
    );
    const edit = screen.getByRole("dialog", { name: "Edit course" });
    expect(within(edit).getByRole("radio", { name: "Sage" })).toBeChecked();
    expect(within(edit).getByRole("radio", { name: "Moon" })).toBeChecked();
    expect(
      within(edit).getByRole("radio", { name: "Lavender sprig" }),
    ).toBeChecked();
  });

  it("shows course and subject cards, exam timing, compact subjects, and a focus shortcut", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <StudyGalaxy today={today} />
      </MemoryRouter>,
    );
    const physicsButtons = await screen.findAllByRole("button", {
      name: /Physics/,
    });
    expect(
      physicsButtons.some((button) =>
        button.classList.contains("learning-course-card-select"),
      ),
    ).toBe(true);
    const physicsButton = physicsButtons.find((button) =>
      button.classList.contains("learning-course-card-select"),
    );
    expect(physicsButton?.closest(".learning-course-card")).toHaveAttribute(
      "data-course-accent",
      "lavender",
    );
    expect(screen.getByText(/Mechanics exam · Tomorrow/)).toBeVisible();
    expect(screen.getByText(/1 subject/)).toBeVisible();
    expect(
      screen.getByRole("button", { name: /Mechanics.*moderate difficulty/ }),
    ).toBeVisible();
    expect(
      screen.getAllByText(/145 min \/ 60 min in the last 7 days/)[0],
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Focus in Star Garden" }),
    ).toHaveAttribute("href", "/focus?subjectId=subject");
    expect(
      screen.getByRole("link", { name: "Focus this topic" }),
    ).toHaveAttribute("href", "/focus?subjectId=subject&topicId=topic");

    await user.click(
      screen.getByRole("button", { name: "Compact list layout" }),
    );
    const compactSubjectButtons = screen.getAllByRole("button", {
      name: /Mechanics/,
    });
    expect(
      compactSubjectButtons.find((button) =>
        button.classList.contains("learning-subject-compact-select"),
      ),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Card layout" }));
    expect(screen.getByRole("button", { name: "Log study" })).toBeVisible();
  });

  it("shows saved revisions in a seven-day calendar and keeps revision actions", async () => {
    const data = fixtures();
    data.topics.push({
      ...data.topics[0],
      id: "topic-later",
      title: "Momentum",
      completed: false,
    });
    data.topicSchedules = [
      { topicId: "topic", dueOn: "2026-11-30", reminderId: null },
      { topicId: "topic-later", dueOn: "2026-12-01", reminderId: null },
    ];
    useLearning.setState({ data });
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <StudyGalaxy today={today} />
      </MemoryRouter>,
    );
    await user.click(screen.getByRole("button", { name: "Revision planner" }));

    const calendar = screen.getByRole("list", {
      name: "Revisions by due date for the next seven days",
    });
    const tomorrow = within(calendar).getByRole("listitem", {
      name: "Revisions due 2026-11-30",
    });
    expect(within(tomorrow).getByText("Newton’s first law")).toBeVisible();
    expect(within(tomorrow).getByText("Mechanics")).toBeVisible();
    await user.click(
      within(tomorrow).getByRole("button", {
        name: "Show revisions due 2026-11-30",
      }),
    );
    expect(
      screen.getByRole("button", { name: "Show all scheduled revisions" }),
    ).toBeVisible();
    expect(
      screen.getAllByRole("button", { name: "Record revision" }),
    ).toHaveLength(1);
    await user.click(
      screen.getByRole("button", { name: "Show all scheduled revisions" }),
    );
    expect(
      screen.getAllByRole("button", { name: "Record revision" }),
    ).toHaveLength(2);
    await user.click(
      screen.getAllByRole("button", { name: "Record revision" })[0],
    );
    expect(screen.getByRole("dialog")).toBeVisible();
  });

  it("marks a milestone complete and updates the accessible constellation star", async () => {
    vi.spyOn(learningStorage, "update").mockImplementation(async (action) => {
      if (action.type !== "save" || action.record.entity !== "milestone")
        throw Error("Expected milestone");
      const data = fixtures();
      data.milestones = [{ id: "milestone", ...action.record.input }];
      return data;
    });
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <SkillConstellation today={today} />
      </MemoryRouter>,
    );
    await user.click(
      screen.getByRole("button", { name: "Show First scale, in progress" }),
    );
    await user.click(
      screen.getByRole("checkbox", { name: "First scale Completed" }),
    );
    expect(
      await screen.findByRole("button", {
        name: "Show First scale, completed",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("progressbar", { name: "Piano roadmap progress" }),
    ).toHaveAttribute("value", "100");
  });

  it("provides a keyboard friendly skill list alongside the constellation map", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <SkillConstellation today={today} />
      </MemoryRouter>,
    );
    await user.click(screen.getByRole("button", { name: "List view" }));
    expect(
      screen.getByRole("list", { name: "Skills and milestones" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Piano.*0 of 1 milestones/ }),
    ).toBeVisible();
    await user.click(
      screen.getByRole("button", { name: /First scale.*In progress/ }),
    );
    expect(screen.getByRole("heading", { name: "Roadmap" })).toBeVisible();
  });
});
