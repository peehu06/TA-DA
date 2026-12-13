import { useEffect, useState } from "react";
import { Play, Square, Wind } from "lucide-react";
import type { MeditationPreferences } from "./meditation-service";
import { useMeditation } from "./meditation-store";
import { breathingPhase } from "./meditation-time";
import { BreathingOrb } from "./BreathingOrb";
import { playFocusChime, unlockFocusAudio } from "../focus/focus-audio";
import { useUniverse } from "../../stores/universe";

export function BreathingGuide({
  preferences,
  motion,
}: {
  preferences: MeditationPreferences;
  motion: boolean;
}) {
  const [pace, setPace] = useState(preferences.breathSeconds);
  const [start, setStart] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const sync = useMeditation((state) => state.sync);
  const busy = useMeditation((state) => state.busy);
  const phase = breathingPhase(elapsed, pace);
  const cues = useUniverse(
    (state) => state.preferences?.studio?.audio.breathing,
  );
  useEffect(() => {
    if (start !== null && cues) playFocusChime("breathing");
  }, [phase.label, start, cues]);

  useEffect(() => {
    if (start === null) return;
    const begun = start;
    const tick = () => setElapsed(performance.now() - begun);
    const stopWhenHidden = () => {
      if (!document.hidden) return;
      setStart(null);
      setElapsed(0);
    };
    const interval = window.setInterval(tick, 90);
    document.addEventListener("visibilitychange", stopWhenHidden);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", stopWhenHidden);
    };
  }, [start]);

  function begin() {
    setElapsed(0);
    setStart(performance.now());
  }

  return (
    <section
      className="surface moon-card moon-breath"
      aria-labelledby="moon-breath-heading"
    >
      <div className="moon-card-header">
        <h2 id="moon-breath-heading">
          <Wind size={19} aria-hidden="true" /> Breathing guide
        </h2>
        <p>Breathe at a pace that feels comfortable.</p>
      </div>
      <div className="moon-breath-body">
        <BreathingOrb
          expansion={phase.expansion}
          animated={start !== null && motion}
        />
        <div className="moon-breath-controls">
          <div
            className="moon-phase"
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            {start !== null ? phase.label : "Ready to breathe"}
          </div>
          <p className="muted">
            {pace} seconds in · {pace} seconds out
          </p>
          <label className="moon-pace">
            Seconds per breath phase
            <input
              type="range"
              min="3"
              max="10"
              value={pace}
              aria-valuetext={`${pace} seconds`}
              onChange={(event) => {
                setPace(Number(event.target.value));
                if (start !== null) begin();
              }}
            />
          </label>
        </div>
      </div>
      <div className="moon-actions">
        {start === null ? (
          <button
            type="button"
            className="button secondary"
            onClick={() => {
              if (cues) void unlockFocusAudio().then(begin);
              else begin();
            }}
          >
            <Play size={16} aria-hidden="true" /> Start breathing
          </button>
        ) : (
          <button
            type="button"
            className="button secondary"
            onClick={() => {
              setStart(null);
              setElapsed(0);
            }}
          >
            <Square size={15} aria-hidden="true" /> Stop breathing
          </button>
        )}
        <button
          type="button"
          className="text-link"
          disabled={busy || pace === preferences.breathSeconds}
          onClick={() =>
            void sync({
              type: "preferences",
              input: { ...preferences, breathSeconds: pace },
            })
          }
        >
          Save breathing pace
        </button>
      </div>
      {!motion && (
        <p className="muted moon-motion-note">
          Breathing instructions are shown with a still orb.
        </p>
      )}
    </section>
  );
}
