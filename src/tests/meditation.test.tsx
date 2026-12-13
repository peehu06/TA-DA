import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AmbientMixer,
  type AmbientPlayer,
} from "../features/meditation/ambient-mixer";
import { useMeditation } from "../features/meditation/meditation-store";
import {
  breathingPhase,
  meditationSummary,
  remaining,
} from "../features/meditation/meditation-time";
import type {
  MeditationAction,
  MeditationSession,
  MeditationSnapshot,
} from "../features/meditation/meditation-service";
import { MoonlightMeditation } from "../pages/MoonlightMeditation";
import { useUniverse } from "../stores/universe";

const today = new Date(2026, 10, 29, 12);
const syncOriginal = useMeditation.getState().sync;
const preferencesOriginal = useUniverse.getState().preferences;
const sample = (): MeditationSnapshot => ({
  active: null,
  sessions: [],
  preferences: {
    defaultMinutes: 5,
    breathSeconds: 4,
    animate: true,
    celebrate: true,
  },
  tracks: [
    { sound: "rain", enabled: true, volume: 35 },
    { sound: "forest", enabled: false, volume: 35 },
    { sound: "ocean", enabled: false, volume: 35 },
    { sound: "wind", enabled: false, volume: 35 },
    { sound: "night", enabled: false, volume: 35 },
  ],
  muted: false,
  reminder: { id: null, minute: 1200, nextAt: null },
});

function session(
  id: string,
  day: number,
  durationMinutes = 5,
): MeditationSession {
  const completedAt = new Date(2026, 10, day, 12).getTime();
  return {
    id,
    completedAt,
    startedAt: completedAt - durationMinutes * 60000,
    durationMinutes,
    moodBefore: null,
    moodAfter: null,
  };
}

function setup() {
  const user = userEvent.setup();
  const sync = vi.fn(async (action?: MeditationAction): Promise<boolean> => {
    const data = useMeditation.getState().snapshot!;
    if (action?.type === "preferences") {
      useMeditation.setState({
        snapshot: { ...data, preferences: action.input },
      });
    }
    if (action?.type === "reminder") {
      useMeditation.setState({
        snapshot: {
          ...data,
          reminder: {
            id: action.enabled ? "meditation-reminder" : null,
            minute: action.minute,
            nextAt: null,
          },
        },
      });
    }
    if (action?.type === "start") {
      const now = Date.now();
      useMeditation.setState({
        snapshot: {
          ...data,
          active: {
            id: "active",
            durationMinutes: action.durationMinutes,
            moodBefore: action.moodBefore,
            startedAt: now,
            pausedMs: null,
            endsAt: now + action.durationMinutes * 60000,
          },
        },
      });
    }
    if (action?.type === "pause" && data.active) {
      useMeditation.setState({
        snapshot: {
          ...data,
          active: { ...data.active, endsAt: null, pausedMs: 210_000 },
        },
      });
    }
    if (action?.type === "resume" && data.active) {
      useMeditation.setState({
        snapshot: {
          ...data,
          active: {
            ...data.active,
            endsAt: Date.now() + (data.active.pausedMs ?? 0),
            pausedMs: null,
          },
        },
      });
    }
    if (action?.type === "stop")
      useMeditation.setState({ snapshot: { ...data, active: null } });
    return true;
  });
  useMeditation.setState({ sync });
  render(
    <MemoryRouter>
      <MoonlightMeditation today={today} />
    </MemoryRouter>,
  );
  return { user, sync };
}

beforeEach(() => {
  useMeditation.setState({
    snapshot: sample(),
    completedId: null,
    busy: false,
    error: null,
  });
  useUniverse.setState({
    preferences: { displayName: "", theme: "dark", reducedMotion: false },
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useMeditation.setState({
    snapshot: null,
    completedId: null,
    sync: syncOriginal,
  });
  useUniverse.setState({ preferences: preferencesOriginal });
});

describe("meditation time and history", () => {
  it("reads deadlines across missed ticks and preserves paused time", () => {
    const active = {
      id: "x",
      durationMinutes: 5,
      moodBefore: null,
      startedAt: 0,
      endsAt: 300_000,
      pausedMs: null,
    };
    expect(remaining(active, 8_500)).toBe(291_500);
    expect(remaining(active, 850_000)).toBe(0);
    expect(
      remaining({ ...active, endsAt: null, pausedMs: 245_897 }, 850_000),
    ).toBe(245_897);
    expect(remaining({ ...active, endsAt: 400_000 }, 50)).toBe(300_000);
  });

  it("alternates immediately from inhale to exhale with no hold", () => {
    expect(breathingPhase(3000, 3)).toEqual({ label: "Exhale", expansion: 1 });
    expect(breathingPhase(4500, 3)).toEqual({
      label: "Exhale",
      expansion: 0.5,
    });
    expect(breathingPhase(6000, 3)).toEqual({ label: "Inhale", expansion: 0 });
    expect(breathingPhase(3000, 6)).toEqual({
      label: "Inhale",
      expansion: 0.5,
    });
  });

  it("counts distinct local dates, keeping a streak through the day after the last session", () => {
    const data = [
      session("first", 18),
      session("second", 19),
      session("third", 20),
      session("fourth", 27, 4),
      session("fifth", 28, 3),
      session("sixth", 28, 5),
    ];
    const record = meditationSummary(data, today);
    expect(record.current).toBe(2);
    expect(record.longest).toBe(3);
    expect(record.total).toBe(27);
    expect(record.days.get("2026-11-28")).toEqual({ count: 2, minutes: 8 });
    expect(record.week.map((day) => day.minutes)).toEqual([
      0, 0, 0, 0, 4, 8, 0,
    ]);
    expect(meditationSummary(data, new Date(2026, 10, 30)).current).toBe(0);
  });
});

describe("Moonlight Meditation workspace", () => {
  it("starts a custom interval with an optional mood, then pauses, resumes, and stops", async () => {
    const { user, sync } = setup();
    await user.click(screen.getByRole("button", { name: "Custom" }));
    const custom = screen.getByRole("spinbutton", { name: "Custom minutes" });
    await user.clear(custom);
    await user.type(custom, "7");
    await user.selectOptions(
      screen.getByLabelText("Mood before (optional)"),
      "steady",
    );
    await user.click(screen.getByRole("button", { name: "Start meditation" }));
    expect(sync).toHaveBeenCalledWith({
      type: "start",
      durationMinutes: 7,
      moodBefore: "steady",
    });
    await user.click(screen.getByRole("button", { name: "Pause" }));
    expect(screen.getByRole("timer")).toHaveTextContent("03:30");
    await user.click(screen.getByRole("button", { name: "Resume" }));
    await user.click(screen.getByRole("button", { name: "Stop meditation" }));
    expect(sync).toHaveBeenLastCalledWith({ type: "stop", id: "active" });
    expect(screen.getByText("No completed sessions yet")).toBeInTheDocument();
  });

  it("keeps the breathing instructions available with reduced motion and allows stopping", async () => {
    useUniverse.setState({
      preferences: { displayName: "", theme: "dark", reducedMotion: true },
    });
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "Start breathing" }));
    expect(screen.getByText("Inhale")).toBeInTheDocument();
    expect(document.querySelector(".moon-page")).toHaveAttribute(
      "data-moon-motion",
      "reduced",
    );
    expect(document.querySelector(".moon-orb")).not.toHaveClass("is-breathing");
    await user.click(screen.getByRole("button", { name: "Stop breathing" }));
    expect(screen.getByText("Ready to breathe")).toBeInTheDocument();
  });

  it("saves an after-session mood and browses the monthly calendar", async () => {
    const completed = session("finished", 29, 1);
    useMeditation.setState({
      snapshot: { ...sample(), sessions: [completed] },
      completedId: "finished",
    });
    const { user, sync } = setup();
    const panel = screen.getByRole("region", { name: "After your session" });
    await user.selectOptions(
      within(panel).getByLabelText("Mood after (optional)"),
      "bright",
    );
    await user.click(within(panel).getByRole("button", { name: "Save mood" }));
    expect(sync).toHaveBeenCalledWith({
      type: "moodAfter",
      id: "finished",
      mood: "bright",
    });
    await waitFor(() => expect(panel).not.toBeInTheDocument());
    expect(screen.getByRole("table")).toHaveAccessibleName(
      "November 2026 meditation calendar",
    );
    expect(
      within(screen.getByRole("table")).getByText("1 session, 1 min"),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Previous month" }));
    expect(screen.getByRole("table")).toHaveAccessibleName(
      "October 2026 meditation calendar",
    );
  });

  it("submits the preferred time to the native reminder and exposes Reminder Center", async () => {
    const { user, sync } = setup();
    await user.click(
      screen.getByRole("checkbox", {
        name: "Enable daily meditation reminder",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Save reminder" }));
    expect(sync).toHaveBeenCalledWith({
      type: "reminder",
      enabled: true,
      minute: 1200,
    });
    expect(
      screen.getByRole("link", { name: "Open Reminder Center" }),
    ).toHaveAttribute("href", "/reminders");
    await user.click(
      screen.getByRole("checkbox", {
        name: "Enable daily meditation reminder",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Save reminder" }));
    expect(sync).toHaveBeenLastCalledWith({
      type: "reminder",
      enabled: false,
      minute: 1200,
    });
  });
});

function player(): AmbientPlayer {
  return {
    loop: false,
    muted: false,
    volume: 0,
    currentTime: 0,
    paused: true,
    async play() {
      this.paused = false;
    },
    pause() {
      this.paused = true;
    },
  };
}

describe("ambient mixer", () => {
  it("plays selected loops, adjusts volume independently, mutes, and rewinds", () => {
    const sounds = {
      rain: player(),
      forest: player(),
      ocean: player(),
      wind: player(),
      night: player(),
    };
    const create = vi.fn((sound: keyof typeof sounds) => sounds[sound]);
    const mixer = new AmbientMixer(create, vi.fn());
    const tracks = sample().tracks;
    mixer.apply(tracks, true, false);
    expect(create).toHaveBeenCalledTimes(1);
    expect(sounds.rain.loop).toBe(true);
    expect(sounds.rain.paused).toBe(false);
    const mixed = tracks.map((track) =>
      track.sound === "forest"
        ? { ...track, enabled: true, volume: 60 }
        : track,
    );
    mixer.apply(mixed, true, true);
    expect(sounds.rain.muted).toBe(true);
    expect(sounds.rain.volume).toBeCloseTo(0.175);
    expect(sounds.forest.muted).toBe(true);
    expect(sounds.forest.volume).toBeCloseTo(0.3);
    mixer.apply(mixed, true, false);
    expect(sounds.forest.muted).toBe(false);
    sounds.rain.currentTime = 6;
    mixer.stop();
    expect(sounds.rain.currentTime).toBe(0);
    expect(sounds.rain.paused).toBe(true);
    expect(sounds.forest.paused).toBe(true);
  });
});
