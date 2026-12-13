import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke, isTauri: () => true }));
import {
  useRituals,
  ritualStorage,
  type Rituals,
} from "../features/rituals/ritual-service";
import { usePlanner, type Snapshot } from "../features/planner/planner-store";
import { useWorkspaceMode } from "../features/workspace/workspace-mode";

const rituals = (): Rituals => ({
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
const planner = (): Snapshot => ({
  revision: "b".repeat(64),
  today: "2026-12-10",
  plans: [],
  detail: null,
});
beforeEach(() => {
  vi.clearAllMocks();
  useWorkspaceMode.setState({ mode: "connected", pendingOperations: 0 });
  useRituals.setState({ data: rituals(), error: null, busy: false });
  usePlanner.setState({
    data: planner(),
    selected: null,
    error: null,
    busy: false,
  });
});
afterEach(() => useWorkspaceMode.setState({ mode: "standalone" }));

describe("connected daily-life transport", () => {
  it("routes ordinary completion and planner actions through the authenticated Rust client", async () => {
    invoke.mockResolvedValueOnce(rituals());
    const action = { type: "logWater" as const, id: "synthetic", undo: false };
    await useRituals
      .getState()
      .act(action, { revision: "a".repeat(64), requestId: "same-request" });
    expect(invoke).toHaveBeenCalledWith("workspace_call", {
      request: {
        command: "daily_update",
        args: {
          domain: "rituals",
          selected: null,
          action,
          expectedRevision: "a".repeat(64),
          requestId: "same-request",
        },
      },
    });
    invoke.mockResolvedValueOnce(planner());
    const complete = {
      type: "completeGoal" as const,
      id: "goal",
      completed: true,
    };
    await usePlanner
      .getState()
      .act(complete, { revision: "b".repeat(64), requestId: "plan-request" });
    expect(invoke).toHaveBeenLastCalledWith("workspace_call", {
      request: {
        command: "daily_update",
        args: {
          domain: "planner",
          selected: null,
          action: complete,
          expectedRevision: "b".repeat(64),
          requestId: "plan-request",
        },
      },
    });
    expect(
      invoke.mock.calls.every(([command]) => command === "workspace_call"),
    ).toBe(true);
  });
  it.each([
    "Sign in to the shared workspace to continue.",
    "The shared server is unavailable.",
    "The workspace changed before this response arrived.",
  ])("does not replay failures locally: %s", async (reason) => {
    const prior = useRituals.getState().data;
    invoke.mockRejectedValueOnce(reason);
    expect(
      await useRituals
        .getState()
        .act({ type: "logWater", id: "synthetic", undo: false }),
    ).toBeNull();
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(useRituals.getState().data).toBe(prior);
    expect(useRituals.getState().error).toBe(reason);
    expect(useWorkspaceMode.getState().pendingOperations).toBe(0);
  });
  it("blocks private reflections, notes, and hobby files before any IPC transmission", async () => {
    expect(
      await usePlanner.getState().act({
        type: "saveReflection",
        planId: "plan",
        day: "2026-12-10",
        period: "day",
        body: "Synthetic private reflection",
      }),
    ).toBe(false);
    expect(
      await useRituals.getState().act({
        type: "logSession",
        kind: "hobby",
        ownerId: "hobby",
        id: "session",
        day: "2026-12-10",
        minutes: 15,
        pages: 0,
        notes: "Synthetic private note",
        focusId: null,
      }),
    ).toBeNull();
    expect(
      await useRituals
        .getState()
        .upload("hobby", "hobby", new File(["synthetic"], "private.png")),
    ).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
  });
  it("routes Reading Shelf covers through the connected media commands", async () => {
    invoke.mockResolvedValueOnce(rituals());
    const uploaded = await useRituals
      .getState()
      .upload("book", "book-id", new File(["synthetic"], "cover.png"));
    expect(uploaded).toEqual(rituals());
    expect(invoke).toHaveBeenLastCalledWith("workspace_call", {
      request: {
        command: "daily_update",
        args: {
          domain: "rituals",
          selected: null,
          action: {
            type: "saveImage",
            kind: "book",
            id: "book-id",
            name: "cover.png",
            payload: "c3ludGhldGlj",
          },
          expectedRevision: "a".repeat(64),
          requestId: expect.any(String),
        },
      },
    });

    invoke.mockResolvedValueOnce("c3ludGhldGlj");
    const image = await ritualStorage.image("book-cover-id");
    expect(image.type).toBe("image/png");
    expect(invoke).toHaveBeenLastCalledWith("workspace_call", {
      request: {
        command: "connected_ritual_image",
        args: { id: "book-cover-id" },
      },
    });
  });
  it("keeps visible records when a refresh fails", async () => {
    const prior = usePlanner.getState().data;
    invoke.mockRejectedValueOnce("Server disconnected");
    await usePlanner.getState().refresh();
    expect(usePlanner.getState().data).toBe(prior);
    expect(usePlanner.getState().error).toBe("Server disconnected");
  });
});
