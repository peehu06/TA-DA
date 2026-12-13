// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { WelcomeGuide } from "../features/settings/WelcomeGuide";
import { initialStudio, needsWelcomeGuide } from "../features/settings/studio";
import { storage, type Preferences } from "../services/storage";
import { useUniverse } from "../stores/universe";

afterEach(() => {
  cleanup();
  useUniverse.setState({ preferences: null });
  vi.restoreAllMocks();
});

function freshPreferences(): Preferences {
  return {
    displayName: "",
    theme: "dark",
    reducedMotion: false,
    studio: { ...initialStudio(), welcomeComplete: false },
  };
}

it("shows the guide only when a fresh workspace has its explicit incomplete marker", () => {
  expect(needsWelcomeGuide({ welcomeComplete: false })).toBe(true);
  expect(needsWelcomeGuide({ welcomeComplete: true })).toBe(false);
  expect(needsWelcomeGuide(undefined)).toBe(false);
  expect(needsWelcomeGuide(initialStudio())).toBe(false);
});

it("lets a new workspace skip without persisting partial setup choices", async () => {
  const saved: Preferences[] = [];
  vi.spyOn(storage, "setPreferences").mockImplementation(async (input) => {
    saved.push(input);
    return input;
  });
  useUniverse.setState({ preferences: freshPreferences() });
  const onClose = vi.fn();
  render(
    <MemoryRouter>
      <WelcomeGuide onClose={onClose} />
    </MemoryRouter>,
  );

  await userEvent.click(screen.getByRole("button", { name: "Skip setup" }));

  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(saved).toHaveLength(1);
  expect(saved[0].displayName).toBe("");
  expect(saved[0].studio?.preset).toBe("midnight");
  expect(saved[0].studio?.welcomeComplete).toBe(true);
});

it("persists the selected theme, optional name and effect choices on completion", async () => {
  const saved: Preferences[] = [];
  vi.spyOn(storage, "setPreferences").mockImplementation(async (input) => {
    saved.push(input);
    return input;
  });
  useUniverse.setState({ preferences: freshPreferences() });
  const onClose = vi.fn();
  render(
    <MemoryRouter>
      <WelcomeGuide onClose={onClose} />
    </MemoryRouter>,
  );
  const user = userEvent.setup();

  await user.click(screen.getByRole("button", { name: /Continue/i }));
  await user.click(screen.getByRole("button", { name: /Peach Sunset/i }));
  await user.click(screen.getByRole("button", { name: /Continue/i }));
  await user.type(screen.getByRole("textbox"), "Nova");
  await user.click(screen.getByRole("button", { name: /Continue/i }));
  await user.click(screen.getByRole("button", { name: /Enhanced/i }));
  await user.click(screen.getByRole("button", { name: /Continue/i }));

  expect(
    screen.getByText(/does not turn on notifications/i),
  ).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /Enter My Universe/i }));

  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(saved[0]).toMatchObject({
    displayName: "Nova",
    theme: "light",
    studio: {
      preset: "peach",
      welcomeComplete: true,
      mascotVisible: true,
      effects: { intensity: "enhanced" },
    },
  });
});

it("allows Escape to skip and persist completion", async () => {
  const saved: Preferences[] = [];
  vi.spyOn(storage, "setPreferences").mockImplementation(async (input) => {
    saved.push(input);
    return input;
  });
  useUniverse.setState({ preferences: freshPreferences() });
  render(<WelcomeGuide onClose={() => undefined} />);

  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

  await waitFor(() => expect(saved[0]?.studio?.welcomeComplete).toBe(true));
});
