import "@testing-library/jest-dom/vitest";
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SessionConnection } from "../features/workspace/SessionConnection";
import { useMeditation } from "../features/meditation/meditation-store";
import { useWorkspaceMode } from "../features/workspace/workspace-mode";
import type { MeditationSnapshot } from "../features/meditation/meditation-service";
import { DailyMeditationReminder } from "../features/meditation/MeditationSettings";
import { MemoryRouter } from "react-router";
import { useReminders } from "../features/reminders/reminder-store";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke, isTauri: () => true }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  useWorkspaceMode.setState({ mode: "standalone", pendingOperations: 0 });
  useMeditation.setState({
    snapshot: null,
    busy: false,
    error: null,
    completedId: null,
  });
});

test("pending completion requests explicit retry and a separate discard confirmation", async () => {
  const user = userEvent.setup();
  const act = vi.fn();
  render(
    <SessionConnection
      status={{
        pendingCompletion: { id: "synthetic", durationMinutes: 25 },
        historyUnavailable: true,
        syncError: "Server unavailable.",
      }}
      busy={false}
      act={act}
    />,
  );
  expect(act).not.toHaveBeenCalled();
  expect(screen.getByText(/Totals and rewards are hidden/)).toBeVisible();
  await user.click(
    screen.getByRole("button", { name: "Retry saving completion" }),
  );
  expect(act).toHaveBeenLastCalledWith("retryPending");
  await user.click(
    screen.getByRole("button", { name: "Discard pending completion…" }),
  );
  expect(act).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "Confirm discard" }));
  expect(act).toHaveBeenLastCalledWith("discardPending");
});

test("meditation Stop remains effective during an outstanding connected history refresh", async () => {
  useWorkspaceMode.setState({ mode: "connected" });
  const snapshot: MeditationSnapshot = {
    active: {
      id: "synthetic",
      durationMinutes: 5,
      startedAt: 1,
      endsAt: 300001,
      pausedMs: null,
      moodBefore: null,
    },
    sessions: [],
    preferences: {
      defaultMinutes: 5,
      breathSeconds: 4,
      animate: true,
      celebrate: true,
    },
    tracks: [],
    muted: false,
    reminder: { id: null, minute: 1200, nextAt: null },
  };
  useMeditation.setState({ snapshot, busy: false });
  let finish!: (value: MeditationSnapshot) => void;
  invoke.mockImplementationOnce(
    () =>
      new Promise<MeditationSnapshot>((resolve) => {
        finish = resolve;
      }),
  );
  const refreshing = useMeditation.getState().sync();
  invoke.mockResolvedValueOnce({ ...snapshot, active: null });
  expect(
    await useMeditation.getState().sync({ type: "stop", id: "synthetic" }),
  ).toBe(true);
  expect(useMeditation.getState().snapshot?.active).toBeNull();
  finish(snapshot);
  await refreshing;
  expect(useMeditation.getState().snapshot?.active).toBeNull();
  expect(useWorkspaceMode.getState().pendingOperations).toBe(0);
});

test("the Connected daily meditation schedule uses the protected reminder operation", async () => {
  const user = userEvent.setup();
  useWorkspaceMode.setState({ mode: "connected" });
  const data = {
    revision: "c".repeat(64),
    settings: {
      enabled: true,
      quietEnabled: false,
      quietStart: 1320,
      quietEnd: 420,
      snoozeMinutes: 10,
    },
    reminders: [],
    history: [],
    meditationReminder: { id: null, minute: 1200, nextAt: null },
  };
  useReminders.setState({ data, busy: false, error: null });
  invoke.mockResolvedValue(data);
  render(
    <MemoryRouter>
      <DailyMeditationReminder
        reminder={{ id: null, minute: 1200, nextAt: null }}
      />
    </MemoryRouter>,
  );
  await user.click(
    screen.getByRole("checkbox", { name: "Enable daily meditation reminder" }),
  );
  await user.click(screen.getByRole("button", { name: "Save reminder" }));
  expect(await screen.findByText("Daily reminder saved.")).toBeVisible();
  expect(invoke).toHaveBeenCalledWith("workspace_call", {
    request: {
      command: "shared_reminders_update",
      args: {
        action: { type: "meditationReminder", enabled: true, minute: 1200 },
        expectedRevision: data.revision,
        requestId: expect.any(String),
      },
    },
  });
  expect(
    invoke.mock.calls.every(([command]) => command === "workspace_call"),
  ).toBe(true);
});
