import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { GenieSettings } from "../features/settings/GenieSettings";
import { initialStudio } from "../features/settings/studio";
import { useUniverse } from "../stores/universe";
import type { Preferences } from "../services/storage";

vi.mock("../services/web-workspace", () => ({ webWorkspace: true }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useUniverse.setState({ preferences: null });
});

function jsonResponse(value: unknown) {
  return {
    ok: true,
    status: 200,
    json: async () => value,
  } as Response;
}

const disabledSettings = {
  model: "gemini-3.5-flash-lite",
  configured: false,
  enabled: false,
  confirmedFreeTierNoBilling: false,
  requestsPerDay: 5,
  requestsUsedToday: 0,
  requestsRemaining: 5,
  maxInputChars: 2000,
  maxOutputTokens: 256,
};

test("Gemini key setup sends the key once and does not display it again", async () => {
  const user = userEvent.setup();
  const configuredSettings = {
    ...disabledSettings,
    configured: true,
    enabled: true,
    confirmedFreeTierNoBilling: true,
  };
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(jsonResponse(disabledSettings))
    .mockResolvedValueOnce(jsonResponse(configuredSettings));
  vi.stubGlobal("fetch", fetchMock);

  render(<GenieSettings />);
  const keyField = await screen.findByLabelText(/Gemini API key/);
  await user.type(keyField, "synthetic-provider-key");
  expect(keyField).toHaveValue("synthetic-provider-key");
  const enable = screen.getByRole("checkbox", { name: /Enable Little Genie/ });
  await user.click(enable);
  expect(enable).toBeChecked();
  const confirmation = screen.getByRole("checkbox", {
    name: /I checked that this project is eligible/,
  });
  await user.click(confirmation);
  expect(confirmation).toBeChecked();
  await user.click(
    screen.getByRole("button", { name: "Save Little Genie settings" }),
  );

  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  expect(await screen.findByText(/TA-DA's local controls/)).toBeVisible();
  expect(
    screen.getByText(/cannot verify them or guarantee zero provider charges/),
  ).toBeVisible();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  const saveRequest = fetchMock.mock.calls[1][1] as RequestInit;
  const body = JSON.parse(saveRequest.body as string) as {
    apiKey: string;
    enabled: boolean;
  };
  expect(body.apiKey).toBe("synthetic-provider-key");
  expect(body.enabled).toBe(true);
  expect(screen.getByLabelText(/Replace Gemini API key/)).toHaveValue("");
});

test("Settings reports measured TA-DA limits without inventing provider quota or billing", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      jsonResponse({
        ...disabledSettings,
        configured: true,
        enabled: true,
        requestsUsedToday: 3,
        requestsRemaining: 2,
        maxOutputTokens: 384,
      }),
    ),
  );

  render(<GenieSettings />);

  expect(await screen.findByText("gemini-3.5-flash-lite")).toBeVisible();
  expect(screen.getByText("Enabled")).toBeVisible();
  expect(screen.getByText("3 of 5; 2 remaining")).toBeVisible();
  expect(screen.getByText("384 output tokens")).toBeVisible();
  expect(
    screen.getByText(
      /do not show Google's actual quota, token use, credits, billing status, or charges/,
    ),
  ).toBeVisible();
});

test("removing the configured key deletes it through the authenticated settings route", async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    "confirm",
    vi.fn(() => true),
  );
  const fetchMock = vi.fn((_url: string, init?: RequestInit) =>
    Promise.resolve(
      jsonResponse(
        init?.method === "DELETE"
          ? disabledSettings
          : { ...disabledSettings, configured: true, enabled: true },
      ),
    ),
  );
  vi.stubGlobal("fetch", fetchMock);

  render(<GenieSettings />);
  await user.click(await screen.findByRole("button", { name: "Remove key" }));

  expect(
    await screen.findByText(
      "The encrypted Gemini key was removed. Little Genie is paused.",
    ),
  ).toBeVisible();
  expect(fetchMock.mock.calls.map(([, init]) => init?.method ?? "GET")).toEqual(
    ["GET", "DELETE"],
  );
  expect(
    screen.getByPlaceholderText("Enter a key from Google AI Studio"),
  ).toHaveValue("");
});

test("floating assistant visibility is saved in the existing workspace preferences", async () => {
  const user = userEvent.setup();
  const preferences = {
    displayName: "Little Star",
    theme: "dark" as const,
    reducedMotion: false,
    studio: initialStudio("dark"),
  };
  const savePreferences = vi.fn(async (input: Preferences) => {
    useUniverse.setState({ preferences: input });
  });
  useUniverse.setState({ preferences, setPreferences: savePreferences });
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(jsonResponse(disabledSettings)),
  );

  render(<GenieSettings />);
  const launcherPreference = await screen.findByRole("checkbox", {
    name: "Show the floating Little Genie button",
  });
  expect(launcherPreference).toBeChecked();
  await user.click(launcherPreference);

  expect(savePreferences).toHaveBeenCalledWith(
    expect.objectContaining({
      studio: expect.objectContaining({ genieLauncherVisible: false }),
    }),
  );
  expect(launcherPreference).not.toBeChecked();
});
