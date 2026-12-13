import "@testing-library/jest-dom/vitest";
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { call } from "../services/storage";
import { useReminders } from "../features/reminders/reminder-store";
import { ReminderCenter } from "../pages/ReminderCenter";
import { NotificationSettings } from "../features/reminders/NotificationSettings";

vi.mock("../services/storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/storage")>()),
  call: vi.fn(),
}));

const settings = {
  enabled: true,
  quietEnabled: false,
  quietStart: 1320,
  quietEnd: 420,
};
const desktop = {
  permission: "enabled",
  launchAtLogin: false,
  trayAvailable: true,
  openRequest: 0,
};
const empty = { settings, reminders: [], history: [] };
const reminder = {
  id: "reminder",
  title: "Make time to read",
  description: "",
  kind: "reading",
  repeat: "weekly",
  weekdays: 5,
  localDate: "2030-01-01",
  localMinute: 600,
  nextAt: Date.UTC(2030, 0, 2, 10),
  completedAt: null,
};

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  useReminders.setState({
    data: null,
    desktop: null,
    error: null,
    busy: false,
  });
});

test("validates weekdays, creates a scheduled reminder, and responds to its history", async () => {
  const user = userEvent.setup();
  const entry = {
    id: "entry",
    reminderId: reminder.id,
    title: reminder.title,
    scheduledAt: reminder.nextAt,
    deliverAt: reminder.nextAt,
    status: "sent",
  };
  vi.mocked(call).mockImplementation(async (command, args) => {
    if (command === "reminders_data") return empty;
    if (command === "reminder_desktop") return desktop;
    if ((args?.action as { type: string }).type === "save")
      return { ...empty, reminders: [reminder], history: [entry] };
    return {
      ...empty,
      reminders: [reminder],
      history: [{ ...entry, status: "snoozed" }],
    };
  });
  render(
    <MemoryRouter>
      <ReminderCenter />
    </MemoryRouter>,
  );
  await user.click(await screen.findByRole("button", { name: "New reminder" }));
  const dialog = screen.getByRole("dialog");
  await user.selectOptions(
    within(dialog).getByLabelText("Category"),
    "reading",
  );
  expect(within(dialog).getByLabelText("Title")).toHaveValue(reminder.title);
  await user.selectOptions(within(dialog).getByLabelText("Repeat"), "weekly");
  await user.click(
    within(dialog).getByRole("button", { name: "Save reminder" }),
  );
  expect(within(dialog).getByRole("alert")).toHaveTextContent(
    "select at least one day",
  );
  await user.click(within(dialog).getByLabelText("Mon"));
  await user.click(within(dialog).getByLabelText("Wed"));
  await user.click(
    within(dialog).getByRole("button", { name: "Save reminder" }),
  );
  expect(await screen.findByText("Reading · Mon, Wed · 10:00")).toBeVisible();
  expect(call).toHaveBeenCalledWith("update_reminders", {
    action: {
      type: "save",
      id: null,
      input: expect.objectContaining({
        kind: "reading",
        repeat: "weekly",
        weekdays: 5,
      }),
    },
  });
  await user.click(screen.getByRole("button", { name: "Snooze 10 min" }));
  expect(await screen.findByText("Snoozed")).toBeVisible();
  expect(call).toHaveBeenCalledWith("update_reminders", {
    action: { type: "respond", id: "entry", response: "snooze" },
  });
});

test("shows the Windows setting and persists quiet hours with launch at login initially off", async () => {
  const user = userEvent.setup();
  vi.mocked(call).mockImplementation(async (command) => {
    if (command === "reminder_desktop") return desktop;
    return empty;
  });
  render(
    <MemoryRouter>
      <NotificationSettings />
    </MemoryRouter>,
  );
  expect(await screen.findByText("Allowed by Windows")).toBeVisible();
  expect(
    screen.getByRole("checkbox", { name: "Launch TA-DA in the tray at login" }),
  ).not.toBeChecked();
  await user.click(screen.getByRole("checkbox", { name: "Use quiet hours" }));
  await user.click(
    screen.getByRole("button", { name: "Save notification preferences" }),
  );
  expect(
    await screen.findByText("Notification preferences saved."),
  ).toBeVisible();
  expect(call).toHaveBeenCalledWith("update_reminders", {
    action: {
      type: "settings",
      input: {
        ...settings,
        quietEnabled: true,
        recoverMissed: true,
        snoozeMinutes: 10,
        sound: "system",
      },
    },
  });
});
import { MemoryRouter } from "react-router";
