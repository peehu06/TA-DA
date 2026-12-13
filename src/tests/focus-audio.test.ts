import { expect, test, vi } from "vitest";
import {
  playFocusChime,
  unlockFocusAudio,
} from "../features/focus/focus-audio";

test("schedules the local chime after the Web Audio context is unlocked", async () => {
  const start = vi.fn();
  const stop = vi.fn();
  const createOscillator = vi.fn(() => ({
    type: "",
    frequency: { value: 0 },
    connect: (gain: unknown) => gain,
    start,
    stop,
  }));

  class FakeAudioContext {
    currentTime = 1;
    state = "suspended";
    destination = {};
    createOscillator = createOscillator;
    async resume() {
      this.state = "running";
    }
    createGain() {
      return {
        connect: vi.fn(),
        gain: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
      };
    }
  }

  vi.stubGlobal("AudioContext", FakeAudioContext);
  try {
    playFocusChime();
    expect(createOscillator).not.toHaveBeenCalled();
    expect(await unlockFocusAudio()).toBe(true);
    playFocusChime();
    expect(createOscillator).toHaveBeenCalledTimes(3);
    expect(start).toHaveBeenNthCalledWith(1, 1);
    expect(start.mock.calls[1]?.[0]).toBeCloseTo(1.14);
    expect(start.mock.calls[2]?.[0]).toBeCloseTo(1.28);
    expect(stop).toHaveBeenCalledTimes(3);
  } finally {
    vi.unstubAllGlobals();
  }
});
