import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { ActivityStatus } from "../features/activity/ActivityControls";
import {
  dateRange,
  deletionRange,
  useActivity,
} from "../features/activity/activity-store";
import { ActivityAvailability, PCActivity } from "../pages/PCActivity";

const { invoke } = vi.hoisted(() => {
  Object.defineProperty(navigator, "userAgent", {
    configurable: true,
    value: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
  });
  return { invoke: vi.fn() };
});

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true, invoke }));

const defaultStatus = {
  mode: "off" as const,
  consentAt: null,
  currentApp: null,
  idle: false,
  activeMs: 0,
  preferences: {
    idleSeconds: 300,
    retention: 30,
    showSummary: false,
    breakEnabled: false,
    breakMinutes: 60,
    breakStart: 540,
    breakEnd: 1080,
    breakMessage: "Time for a stretch.",
  },
};

afterEach(() => {
  cleanup();
  useActivity.setState({ status: null, error: null, revision: 0, busy: false });
  invoke.mockReset();
});

it("requires an affirmative local choice and exposes pause, resume, and stop", async () => {
  let state = {
    ...defaultStatus,
    mode: "off" as "off" | "tracking" | "paused",
  };
  invoke.mockImplementation((_command, { action }) => {
    if (action?.type === "enable" || action?.type === "resume")
      state = { ...state, mode: "tracking" };
    if (action?.type === "pause") state = { ...state, mode: "paused" };
    if (action?.type === "stop") state = { ...state, mode: "off" };
    return Promise.resolve(state);
  });
  useActivity.setState({ status: state });
  const user = userEvent.setup();
  render(<ActivityStatus />);
  const enable = screen.getByRole("button", { name: "Enable tracking" });
  expect(enable).toBeDisabled();
  expect(invoke).toHaveBeenCalledTimes(0);
  await user.click(screen.getByRole("checkbox", { name: /agree to local/ }));
  await user.click(enable);
  expect(invoke).toHaveBeenCalledWith("activity_status", {
    action: { type: "enable", confirmed: true },
  });
  await user.click(await screen.findByRole("button", { name: "Pause" }));
  expect(await screen.findByText("Tracking paused")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Resume" }));
  expect(await screen.findByText("Tracking on")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Stop" }));
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Enable tracking" }),
    ).toBeDisabled(),
  );
});

it("explains the browser limitation without showing invented PC usage", () => {
  render(
    <MemoryRouter>
      <ActivityAvailability />
    </MemoryRouter>,
  );
  expect(
    screen.getByRole("heading", { name: "Available on Windows desktop" }),
  ).toBeVisible();
  expect(
    screen.getByText(/Browsers can’t see which other installed applications/),
  ).toBeVisible();
  expect(document.querySelector(".activity-chart")).not.toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: /Privacy and data notes/ }),
  ).toHaveAttribute("href", "/privacy");
});

it("uses inclusive local dates and allows deletion ranges longer than reports", () => {
  const weekend = dateRange("2026-03-07", "2026-03-09");
  expect(weekend?.boundaries).toEqual([
    +new Date(2026, 2, 7),
    +new Date(2026, 2, 8),
    +new Date(2026, 2, 9),
    +new Date(2026, 2, 10),
  ]);
  expect(dateRange("2026-03-09", "2026-03-07")).toBeNull();
  expect(dateRange("2023-01-01", "2026-01-01")).toBeNull();
  expect(deletionRange("2023-01-01", "2026-01-01")?.end).toBe(
    +new Date(2026, 0, 2),
  );
});

it("keeps consent controls visible in application views and shows actual usage share", async () => {
  const report = {
    activeMs: 120_000,
    idleMs: 60_000,
    appCount: 1,
    applications: [
      {
        id: "editor",
        identity: "editor.exe",
        name: "Editor",
        categoryId: "work",
        duration: 60_000,
      },
    ],
    categories: [{ id: "work", name: "Work", color: "#a78bfa" }],
    periods: [],
    timeline: [],
    exclusions: [],
    goals: [],
  };
  invoke.mockImplementation((command) =>
    Promise.resolve(command === "activity_report" ? report : defaultStatus),
  );
  useActivity.setState({ status: defaultStatus });
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <PCActivity />
    </MemoryRouter>,
  );
  await user.click(screen.getByRole("button", { name: "Applications" }));
  expect(
    await screen.findByRole("meter", {
      name: "Editor share of active time",
    }),
  ).toHaveAttribute("aria-valuenow", "50");
  expect(screen.getByRole("button", { name: "Enable tracking" })).toBeVisible();
  expect(
    screen.getByRole("heading", { name: "Tracking controls" }),
  ).toBeVisible();
});
