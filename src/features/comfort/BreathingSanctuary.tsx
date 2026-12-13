import { useEffect, useRef, useState } from "react";
import { Pause, Play, Square } from "lucide-react";
import { BreathingOrb } from "../meditation/BreathingOrb";
import { breathingPhase } from "../meditation/meditation-time";
import type { ComfortPreferences } from "./comfort-service";
import { useComfort } from "./comfort-store";
import { useElapsedClock } from "./useElapsedClock";

export function BreathingSanctuary({
  preferences,
  motion,
}: {
  preferences: ComfortPreferences;
  motion: boolean;
}) {
  const [pace, setPace] = useState(preferences.breathSeconds);
  const [cues, setCues] = useState(preferences.breathCues);
  const [audioError, setAudioError] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const tone = useRef<OscillatorNode | null>(null);
  const sync = useComfort((state) => state.sync);
  const busy = useComfort((state) => state.busy);
  const clock = useElapsedClock(motion ? 95 : 200);
  const phase = breathingPhase(clock.elapsed, pace);

  async function unlock() {
    try {
      audio.current ??= new AudioContext();
      if (audio.current.state !== "running") await audio.current.resume();
      setAudioError(false);
    } catch {
      setAudioError(true);
    }
  }

  function silence() {
    const current = tone.current;
    tone.current = null;
    if (current) current.stop();
  }

  useEffect(() => {
    const context = audio.current;
    if (!cues || !clock.running || !context || preferences.volume === 0) return;
    let current: OscillatorNode | undefined;
    let live = true;
    const play = () => {
      if (!live || document.hidden) return;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const now = context.currentTime;
      oscillator.type = "sine";
      oscillator.frequency.value = phase.label === "Inhale" ? 440 : 330;
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(
        (preferences.volume / 100) * 0.07,
        now + 0.035,
      );
      gain.gain.linearRampToValueAtTime(0, now + 0.22);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.onended = () => {
        if (tone.current === oscillator) tone.current = null;
        oscillator.disconnect();
        gain.disconnect();
      };
      current = oscillator;
      tone.current = oscillator;
      oscillator.start(now);
      oscillator.stop(now + 0.24);
    };
    if (context.state === "running") play();
    else
      void context
        .resume()
        .then(play)
        .catch(() => {
          if (live) setAudioError(true);
        });
    return () => {
      live = false;
      if (current && tone.current === current) {
        tone.current = null;
        current.stop();
      }
    };
  }, [cues, clock.running, phase.label, preferences.volume]);

  useEffect(
    () => () => {
      if (audio.current) void audio.current.close().catch(() => {});
    },
    [],
  );

  return (
    <section
      className="surface little-card little-breath"
      aria-labelledby="little-breath-title"
      data-stardust-quiet={clock.active ? "" : undefined}
    >
      <div className="little-title">
        <h2 id="little-breath-title">Breathing sanctuary</h2>
        <p>Let the guide follow a pace that feels comfortable.</p>
      </div>
      <div className="little-breath-body">
        <div className="little-orb-backdrop">
          <BreathingOrb
            expansion={phase.expansion}
            animated={clock.active && motion}
          />
        </div>
        <div className="little-breath-fields">
          <h3 role="status" aria-live="polite" aria-atomic="true">
            {!clock.active
              ? "Ready to breathe"
              : clock.running
                ? phase.label
                : "Paused"}
          </h3>
          <p className="muted">
            {pace} seconds in · {pace} seconds out
          </p>
          <label className="little-field">
            Seconds per breath phase
            <input
              type="range"
              min={3}
              max={10}
              value={pace}
              aria-valuetext={`${pace} seconds`}
              onChange={(event) => {
                setPace(Number(event.target.value));
                if (clock.active) clock.stop();
              }}
            />
          </label>
          <label className="little-check">
            <input
              type="checkbox"
              checked={cues}
              onChange={(event) => {
                const value = event.target.checked;
                setCues(value);
                if (value) void unlock();
                else silence();
              }}
            />{" "}
            Play a soft cue at each transition
          </label>
        </div>
      </div>
      <div className="little-actions">
        {!clock.active ? (
          <button
            type="button"
            className="button primary"
            onClick={() => {
              if (cues) void unlock();
              clock.begin();
            }}
          >
            <Play size={17} aria-hidden="true" /> Start breathing
          </button>
        ) : (
          <>
            <button
              type="button"
              className="button primary"
              onClick={() => {
                if (clock.running) {
                  silence();
                  clock.pause();
                } else {
                  if (cues) void unlock();
                  clock.resume();
                }
              }}
            >
              {clock.running ? (
                <Pause size={17} aria-hidden="true" />
              ) : (
                <Play size={17} aria-hidden="true" />
              )}
              {clock.running ? "Pause breathing" : "Resume breathing"}
            </button>
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                silence();
                clock.stop();
              }}
            >
              <Square size={16} aria-hidden="true" /> Stop breathing
            </button>
          </>
        )}
        <button
          className="text-link"
          type="button"
          disabled={
            busy ||
            (pace === preferences.breathSeconds &&
              cues === preferences.breathCues)
          }
          onClick={() =>
            void sync({
              type: "preferences",
              input: { ...preferences, breathSeconds: pace, breathCues: cues },
            })
          }
        >
          Save breathing preferences
        </button>
      </div>
      {!motion && (
        <p className="muted">
          The orb stays still and the breathing instructions continue.
        </p>
      )}
      {audioError && (
        <p role="alert" className="field-error">
          The breathing cues could not play. You can follow the text guide.
        </p>
      )}
    </section>
  );
}
