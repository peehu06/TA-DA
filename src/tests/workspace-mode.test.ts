import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invoke, isTauri } = vi.hoisted(() => ({
  invoke: vi.fn(),
  isTauri: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke, isTauri }));

import { storage, call } from "../services/storage";
import {
  journeyStorage,
  initialQuery,
} from "../features/journey/journey-store";
import { updateFocus } from "../features/focus/focus-service";
import { updateMeditation } from "../features/meditation/meditation-service";
import { useReminders } from "../features/reminders/reminder-store";
import {
  learningStorage,
  type LearningAction,
} from "../features/learning/learning-service";
import {
  cancelConnectedRequests,
  forgetWorkspaceCredential,
  signOutWorkspace,
  useWorkspaceMode,
} from "../features/workspace/workspace-mode";

beforeEach(() => {
  vi.clearAllMocks();
  isTauri.mockReturnValue(true);
  invoke.mockResolvedValue([]);
  useWorkspaceMode.setState({
    mode: "standalone",
    origin: null,
    serverId: null,
    connection: "standalone",
    credentialSaved: false,
    initialized: true,
    initializationError: null,
    pendingOperations: 0,
    lastAuthoritativeResponseAt: null,
  });
});

afterEach(() => vi.clearAllMocks());

describe("desktop workspace transport", () => {
  it("keeps connected active timers in the dedicated local runtime and never calls standalone timer writes", async () => {
    useWorkspaceMode.setState({ mode: "connected" });
    const days = [0, 1, 2, 3, 4, 5, 6, 7];
    await updateFocus(
      {
        type: "start",
        phase: "focus",
        focusMinutes: 25,
        breakMinutes: 5,
        taskId: null,
      },
      days,
      0,
    );
    expect(invoke).toHaveBeenLastCalledWith("workspace_timer", {
      kind: "focus",
      action: expect.objectContaining({ type: "start" }),
      days,
      historyPage: 0,
    });
    await updateMeditation({ type: "stop", id: "synthetic" });
    expect(invoke).toHaveBeenLastCalledWith("workspace_timer", {
      kind: "meditation",
      action: { type: "stop", id: "synthetic" },
      days,
      historyPage: 0,
    });
    expect(
      invoke.mock.calls.every(([command]) => command === "workspace_timer"),
    ).toBe(true);
    expect(useWorkspaceMode.getState().pendingOperations).toBe(0);
  });
  it("does not fall back or automatically retry an unavailable connected completion", async () => {
    useWorkspaceMode.setState({ mode: "connected" });
    invoke.mockRejectedValueOnce("The shared server is unavailable.");
    await expect(
      updateFocus({ type: "retryPending" }, [0, 1, 2, 3, 4, 5, 6, 7], 0),
    ).rejects.toBe("The shared server is unavailable.");
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(useWorkspaceMode.getState().pendingOperations).toBe(0);
  });
  it("records a successful shared record response and distinguishes an identity change", async () => {
    useWorkspaceMode.setState({
      mode: "connected",
      origin: "https://synthetic.example.test",
      serverId: "11111111-1111-4111-8111-111111111111",
      connection: "connected",
      lastAuthoritativeResponseAt: null,
    });
    invoke.mockResolvedValueOnce([]);
    await storage.list();
    expect(
      useWorkspaceMode.getState().lastAuthoritativeResponseAt,
    ).not.toBeNull();

    invoke.mockRejectedValueOnce(
      "The server identifies a different workspace.",
    );
    await expect(storage.list()).rejects.toContain("different workspace");
    expect(useWorkspaceMode.getState().connection).toBe("identityChanged");
    expect(
      useWorkspaceMode.getState().lastAuthoritativeResponseAt,
    ).not.toBeNull();
  });
  it("keeps saved-key removal separate from explicit device sign-out", async () => {
    const snapshot = {
      mode: "connected" as const,
      origin: "https://synthetic.example.test",
      serverId: "11111111-1111-4111-8111-111111111111",
      connection: "authenticationRequired" as const,
      credentialSaved: false,
    };
    invoke.mockResolvedValueOnce(snapshot);
    await signOutWorkspace();
    expect(invoke).toHaveBeenLastCalledWith("workspace_sign_out");
    expect(useWorkspaceMode.getState().mode).toBe("connected");
    expect(useWorkspaceMode.getState().connection).toBe(
      "authenticationRequired",
    );

    invoke.mockResolvedValueOnce({
      ...snapshot,
      connection: "connected",
      credentialSaved: false,
    });
    await forgetWorkspaceCredential();
    expect(invoke).toHaveBeenLastCalledWith("workspace_forget_credential");
    expect(useWorkspaceMode.getState().connection).toBe("connected");
  });
  it("reuses a reminder receipt and original revision after a lost response, without local delivery calls", async () => {
    useWorkspaceMode.setState({ mode: "connected" });
    useReminders.setState({
      busy: false,
      data: {
        revision: "a".repeat(64),
        settings: {
          enabled: true,
          quietEnabled: false,
          quietStart: 1320,
          quietEnd: 420,
        },
        history: [],
        reminders: [],
      },
    });
    invoke.mockRejectedValueOnce("The request timed out.");
    const action = {
      type: "completeNext" as const,
      id: "synthetic-receipt-test",
    };
    expect(await useReminders.getState().save(action)).toBe(false);
    const first = invoke.mock.calls[0];
    invoke.mockResolvedValueOnce(useReminders.getState().data);
    expect(await useReminders.getState().save(action)).toBe(true);
    expect(invoke.mock.calls[1]).toEqual(first);
    expect(first[0]).toBe("workspace_call");
    expect(first[1].request.command).toBe("shared_reminders_update");
    useReminders.setState({ data: null, error: null, busy: false });
  });
  it("uses a fresh receipt for a changed reminder payload while preserving the editor revision", async () => {
    useWorkspaceMode.setState({ mode: "connected" });
    const revision = "b".repeat(64);
    useReminders.setState({
      busy: false,
      data: {
        revision,
        settings: {
          enabled: true,
          quietEnabled: false,
          quietStart: 1320,
          quietEnd: 420,
        },
        history: [],
        reminders: [],
      },
    });
    const identity = "11111111-1111-4111-8111-111111111111";
    const firstAction = {
      type: "toggle" as const,
      id: "synthetic",
      enabled: false,
    };
    const changedAction = { ...firstAction, enabled: true };
    invoke.mockRejectedValueOnce("The request timed out.");
    expect(
      await useReminders
        .getState()
        .save(firstAction, { revision, requestId: identity }),
    ).toBe(false);
    invoke.mockResolvedValueOnce(useReminders.getState().data);
    expect(
      await useReminders
        .getState()
        .save(changedAction, { revision, requestId: identity }),
    ).toBe(true);
    const first = invoke.mock.calls[0][1].request.args;
    const second = invoke.mock.calls[1][1].request.args;
    expect(second.expectedRevision).toBe(first.expectedRevision);
    expect(second.requestId).not.toBe(first.requestId);
    useReminders.setState({ data: null, error: null, busy: false });
  });
  it("routes academic reads and ordinary writes through the same authenticated Rust transport", async () => {
    useWorkspaceMode.setState({ mode: "connected" });
    await learningStorage.read();
    expect(invoke).toHaveBeenLastCalledWith("workspace_call", {
      request: { command: "academic_data", args: {} },
    });
    const actions: LearningAction[] = [
      { type: "delete", entity: "course", id: "synthetic" },
      { type: "revise", id: "synthetic", notes: "Review" },
      { type: "move", entity: "milestone", id: "synthetic", direction: "up" },
    ];
    for (const action of actions) {
      await learningStorage.update(action, "a".repeat(64), "synthetic-request");
      expect(invoke).toHaveBeenLastCalledWith("workspace_call", {
        request: {
          command: "academic_update",
          args: {
            action,
            expectedRevision: "a".repeat(64),
            requestId: "synthetic-request",
          },
        },
      });
    }
    expect(
      invoke.mock.calls.every(([command]) => command === "workspace_call"),
    ).toBe(true);
    invoke.mockResolvedValueOnce({
      name: "synthetic.pdf",
      payload: "c3ludGhldGlj",
    });
    await expect(learningStorage.attachment("synthetic")).resolves.toEqual({
      name: "synthetic.pdf",
      data: [...new TextEncoder().encode("synthetic")],
    });
    expect(invoke).toHaveBeenLastCalledWith("workspace_call", {
      request: {
        command: "connected_learning_attachment",
        args: { id: "synthetic" },
      },
    });
  });
  it("keeps task reads on the existing local command in Standalone mode", async () => {
    await storage.list();
    expect(invoke).toHaveBeenCalledWith("list_tasks", undefined);
    expect(useWorkspaceMode.getState().pendingOperations).toBe(0);
  });

  it("routes connected task reads and writes only through the Rust client", async () => {
    useWorkspaceMode.setState({ mode: "connected" });

    await storage.list();
    expect(invoke).toHaveBeenLastCalledWith("workspace_call", {
      request: { command: "list_tasks", args: {} },
    });

    await storage.save(
      {
        title: "Synthetic task",
        description: "",
        category: "study",
        priority: "normal",
        dueAt: null,
      },
      null,
    );
    expect(invoke).toHaveBeenLastCalledWith("workspace_call", {
      request: {
        command: "save_task",
        args: {
          input: {
            title: "Synthetic task",
            description: "",
            category: "study",
            priority: "normal",
            dueAt: null,
          },
          id: null,
        },
      },
    });
    expect(
      invoke.mock.calls.every(([command]) => command === "workspace_call"),
    ).toBe(true);
    expect(useWorkspaceMode.getState().pendingOperations).toBe(0);
  });

  it("routes connected Journey analytics through the server and keeps private reads blocked", async () => {
    useWorkspaceMode.setState({ mode: "connected" });
    const response = { totals: { tasks: 0 }, achievements: [] };
    invoke.mockResolvedValueOnce(response);
    await expect(journeyStorage.read(initialQuery)).resolves.toBe(response);
    expect(invoke).toHaveBeenLastCalledWith("workspace_call", {
      request: {
        command: "journey_data",
        args: { query: initialQuery },
      },
    });
    await expect(
      journeyStorage.privateEntries("2026-12-01", "2026-12-10", {
        planner: true,
        journal: true,
        mood: true,
      }),
    ).rejects.toThrow("This area is not connected yet");
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(useWorkspaceMode.getState().pendingOperations).toBe(0);
  });

  it("keeps connected report export and print on the local user-triggered dialog commands", async () => {
    useWorkspaceMode.setState({ mode: "connected" });
    invoke.mockResolvedValueOnce("journey.csv");
    await expect(
      journeyStorage.csv("journey.csv", '"Source","Workspace","Connected"\r\n'),
    ).resolves.toBe("journey.csv");
    expect(invoke).toHaveBeenLastCalledWith("export_journey_csv", {
      name: "journey.csv",
      csv: '"Source","Workspace","Connected"\r\n',
    });
    await journeyStorage.print();
    expect(invoke).toHaveBeenLastCalledWith("print_journey", undefined);
    expect(invoke.mock.calls.map(([command]) => command)).toEqual([
      "export_journey_csv",
      "print_journey",
    ]);
  });

  it("rejects unsupported connected records without falling back locally", async () => {
    useWorkspaceMode.setState({ mode: "connected" });

    await expect(call("update_learning", { action: null })).rejects.toThrow(
      "This area is not connected yet",
    );
    expect(invoke).not.toHaveBeenCalled();
    expect(useWorkspaceMode.getState().pendingOperations).toBe(0);
  });

  it("keeps device appearance preferences in the local database", async () => {
    useWorkspaceMode.setState({ mode: "connected" });

    await storage.preferences();
    expect(invoke).toHaveBeenCalledWith("get_preferences", undefined);
  });

  it("exposes explicit cancellation through the narrow Rust command", async () => {
    await cancelConnectedRequests();
    expect(invoke).toHaveBeenCalledWith("workspace_cancel_requests");
  });

  it.each([
    "The shared server is unavailable.",
    "Sign in to the shared workspace to continue.",
    "This address now identifies a different workspace.",
  ])("does not replay a failed connected write locally: %s", async (reason) => {
    useWorkspaceMode.setState({ mode: "connected" });
    invoke.mockRejectedValueOnce(new Error(reason));
    await expect(storage.complete("synthetic-task", true)).rejects.toThrow(
      reason,
    );
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith("workspace_call", {
      request: {
        command: "complete_task",
        args: { id: "synthetic-task", completed: true },
      },
    });
    expect(useWorkspaceMode.getState().mode).toBe("connected");
    expect(useWorkspaceMode.getState().pendingOperations).toBe(0);
  });
});
