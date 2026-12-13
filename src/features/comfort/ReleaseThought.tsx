import { useRef, useState, type CSSProperties, type FormEvent } from "react";
import { ArrowRight, Pause, Play, RotateCcw, Sparkles } from "lucide-react";
import type { ComfortPreferences } from "./comfort-service";
import { releaseDuration, releaseFrame } from "./comfort-selectors";
import { useComfort } from "./comfort-store";
import { LittleSky, starPath } from "./LittleSky";
import { useElapsedClock } from "./useElapsedClock";
import { webWorkspace } from "../../services/web-workspace";

export function ReleaseThought({
  preferences,
  motion,
}: {
  preferences: ComfortPreferences;
  motion: boolean;
}) {
  const [body, setBody] = useState("");
  const [retained, setRetained] = useState(false);
  const [kept, setKept] = useState(false);
  const [pending, setPending] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const finish = useRef<HTMLButtonElement>(null);
  const pauseButton = useRef<HTMLButtonElement>(null);
  const sync = useComfort((state) => state.sync);
  const busy = useComfort((state) => state.busy);
  const clock = useElapsedClock(motion ? 200 : 400, releaseDuration);
  const frame = releaseFrame(clock.elapsed, preferences.personalMessage);
  const complete = clock.active && frame.progress >= 1;

  async function release(event: FormEvent) {
    event.preventDefault();
    if (!body.trim() || pending) return;
    setPending(true);
    try {
      if (retained && !(await sync({ type: "saveThought", body }))) return;
      setKept(retained);
      setBody("");
      setRetained(false);
      clock.begin();
      requestAnimationFrame(() => pauseButton.current?.focus());
    } finally {
      setPending(false);
    }
  }
  function reset() {
    clock.stop();
    requestAnimationFrame(() => area.current?.focus());
  }
  return (
    <section
      className="surface little-card little-release"
      aria-labelledby="little-release-title"
      data-stardust-quiet={clock.active && !complete ? "" : undefined}
    >
      <div className="little-title">
        <h2 id="little-release-title">Release a thought</h2>
        <p>Give a thought a shape, then watch it drift into the sky.</p>
      </div>
      <LittleSky
        className={`little-release-sky ${clock.active ? "has-released-star" : ""}`}
      >
        <div
          className="little-release-stage"
          style={{ "--release-progress": frame.progress } as CSSProperties}
        >
          <button
            type="button"
            className="little-central-star"
            aria-label={
              !clock.active
                ? "Focus the thought composer"
                : complete
                  ? "Restart the star experience"
                  : clock.running
                    ? "Pause the star experience"
                    : "Resume the star experience"
            }
            onClick={() =>
              !clock.active
                ? area.current?.focus()
                : complete
                  ? clock.begin()
                  : clock.running
                    ? clock.pause()
                    : clock.resume()
            }
          >
            <svg
              viewBox="-35 -35 70 70"
              aria-hidden="true"
              style={
                {
                  "--release-opacity": complete ? 0 : 1 - 0.91 * frame.progress,
                  "--release-scale": 1 - 0.72 * frame.progress,
                  "--release-travel": `${-23 * frame.progress}px`,
                } as CSSProperties
              }
              className={`little-star-shape ${clock.active ? "is-released" : ""} ${complete ? "is-finished" : ""}`}
            >
              <path d={starPath} />
              <path
                d={starPath}
                transform="scale(.46)"
                className="little-star-core"
              />
            </svg>
          </button>
          <p className="little-release-status" role="status">
            {!clock.active
              ? "A quiet place for a thought"
              : complete
                ? "Released into the stars"
                : clock.running
                  ? "Your thought is drifting"
                  : "Paused"}
          </p>
          {clock.active && !complete && (
            <progress
              className="little-release-progress"
              max={100}
              value={Math.round(frame.progress * 100)}
              aria-label="Thought release progress"
            />
          )}
          {clock.active && preferences.comfortMessages && (
            <p className="little-release-message">{frame.message}</p>
          )}
        </div>
      </LittleSky>
      {!clock.active ? (
        <form
          className="form-stack little-thought-form"
          onSubmit={(event) => void release(event)}
        >
          <label>
            What would you like to let go of?
            <textarea
              ref={area}
              required
              rows={4}
              maxLength={4000}
              spellCheck={false}
              value={body}
              onChange={(event) => setBody(event.target.value)}
              disabled={pending}
            />
          </label>
          <label className="little-check">
            <input
              type="checkbox"
              checked={retained}
              onChange={(event) => setRetained(event.target.checked)}
              disabled={pending}
            />{" "}
            Keep this thought in my journal
          </label>
          <p className="muted">
            {retained
              ? webWorkspace
                ? "This reflection will be saved in your shared workspace."
                : "This reflection will be saved on this device."
              : "Your thought will be discarded when you release it."}
          </p>
          <button
            type="submit"
            className="button primary"
            disabled={busy || pending || !body.trim()}
          >
            <Sparkles size={17} aria-hidden="true" /> Release into the Stars
          </button>
        </form>
      ) : (
        <div className="little-release-controls">
          <p className="muted">
            {kept ? "Saved to your journal." : "Thought discarded."}
          </p>
          <div className="little-actions">
            {!complete && (
              <>
                <button
                  type="button"
                  ref={pauseButton}
                  className="button secondary"
                  onClick={clock.running ? clock.pause : clock.resume}
                >
                  {clock.running ? (
                    <Pause size={16} aria-hidden="true" />
                  ) : (
                    <Play size={16} aria-hidden="true" />
                  )}
                  {clock.running ? "Pause" : "Resume"}
                </button>
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => {
                    clock.finish();
                    requestAnimationFrame(() => finish.current?.focus());
                  }}
                >
                  Skip
                </button>
              </>
            )}
            <button
              type="button"
              className="button secondary"
              onClick={clock.begin}
            >
              <RotateCcw size={16} aria-hidden="true" /> Restart
            </button>
            <button
              type="button"
              ref={finish}
              className="button secondary"
              onClick={reset}
            >
              <ArrowRight size={16} aria-hidden="true" />{" "}
              {complete ? "Write another thought" : "End release"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
