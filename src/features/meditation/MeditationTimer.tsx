import { connectedDaily } from "../workspace/daily-life";
import {
  useEffect,
  useId,
  useState,
  type CSSProperties,
  type FormEvent,
} from "react";
import { Pause, Play, Square } from "lucide-react";
import { clockLabel, MINUTE_MS } from "../focus/focus-time";
import {
  moodLabels,
  type MeditationSnapshot,
  type Mood,
} from "./meditation-service";
import { useMeditation } from "./meditation-store";
import { presets, remaining } from "./meditation-time";
import type { MeditationScene } from "../settings/studio";

const stars = [
  [29, 35, 1.8],
  [54, 106, 1.3],
  [83, 22, 2.3],
  [108, 81, 1.4],
  [126, 153, 1.2],
  [181, 30, 1.7],
  [237, 15, 1.4],
  [255, 73, 1.8],
  [318, 45, 1.3],
  [342, 113, 2.2],
  [374, 29, 2.3],
  [404, 72, 1.3],
  [377, 152, 1.4],
  [53, 199, 1.5],
  [320, 170, 1.7],
];
const earnedStar = "M0-8C1-3 3-1 8 0C3 1 1 3 0 8C-1 3-3 1-8 0C-3-1-1-3 0-8Z";

function MoonVista({
  progress,
  completed,
  count,
  celebration,
  scene,
}: {
  progress: number;
  completed: boolean;
  count: number;
  celebration: boolean;
  scene: MeditationScene;
}) {
  const id = useId();
  const recent = Math.min(count, 12);
  return (
    <figure
      className="moon-vista"
      data-meditation-scene={scene}
      style={
        {
          "--moon-light": 0.34 + progress * 0.66,
          "--moon-aura": 0.48 + progress * 0.52,
        } as CSSProperties
      }
    >
      <svg viewBox="0 0 430 280" aria-hidden="true" focusable="false">
        <defs>
          <radialGradient id={`${id}-aura`}>
            <stop stopColor="#d6c6ff" stopOpacity=".46" />
            <stop offset=".64" stopColor="#ad9ae9" stopOpacity=".14" />
            <stop offset="1" stopColor="#9e8bd4" stopOpacity="0" />
          </radialGradient>
          <linearGradient
            id={`${id}-disc`}
            x1=".2"
            y1="0"
            x2=".9"
            y2="1"
            gradientUnits="objectBoundingBox"
          >
            <stop stopColor="#fff4ff" />
            <stop offset=".52" stopColor="#ddceff" />
            <stop offset="1" stopColor="#a28ddc" />
          </linearGradient>
          <linearGradient id={`${id}-cloud`} x2="0" y2="1">
            <stop stopColor="#a391cb" stopOpacity=".42" />
            <stop offset="1" stopColor="#7e68ad" stopOpacity=".06" />
          </linearGradient>
        </defs>
        <g className="moon-sky-stars" fill="#e7dcff">
          {stars.map(([x, y, r], index) => (
            <circle
              cx={x}
              cy={y}
              r={r}
              key={x}
              style={{ animationDelay: `${-(index % 7)}s` }}
            />
          ))}
          <path d={earnedStar} transform="translate(343 69) scale(.8)" />
          <path
            d={earnedStar}
            transform="translate(84 66) scale(.62)"
            opacity=".74"
          />
        </g>
        <circle
          className="moon-aura"
          cx="211"
          cy="114"
          r="122"
          fill={`url(#${id}-aura)`}
        />
        <g className="moon-disc">
          <circle cx="211" cy="114" r="61" fill="#ad9cc5" opacity=".6" />
          <g className="moon-disc-light">
            <circle cx="211" cy="114" r="61" fill={`url(#${id}-disc)`} />
            <circle
              cx="211"
              cy="114"
              r="60.5"
              fill="none"
              stroke="#f1e7ff"
              strokeOpacity=".64"
            />
            <g fill="#8d79be" opacity=".32">
              <path d="M185 88q3-12 16-13 15 2 16 12-1 10-17 14-13-1-15-13Zm27 45q6-12 21-9 12 4 12 13-4 10-18 10-14-2-15-14Z" />
              <ellipse cx="181" cy="119" rx="8" ry="6" />
              <ellipse cx="221" cy="106" rx="12" ry="8" />
              <circle cx="251" cy="109" r="6" />
              <circle cx="200" cy="147" r="6" />
            </g>
            <path
              d="M159 119a53 53 0 0 1 65-55"
              fill="none"
              stroke="#fff6ff"
              strokeLinecap="round"
              strokeOpacity=".46"
            />
          </g>
        </g>
        {scene === "cloudscape" && (
          <g className="moon-cloud moon-cloud-back" fill={`url(#${id}-cloud)`}>
            <path d="M-11 175q31-18 68-12 17-26 54-20 34-16 60 10 46-9 74 15 48 0 76 26l-332 10Z" />
          </g>
        )}
        {scene !== "forest" && (
          <g className="moon-cloud moon-cloud-front" fill={`url(#${id}-cloud)`}>
            <path d="M37 228q45-23 91-13 27-31 73-25 24-20 51-15 32 1 50 19 21-10 45 7 35-10 83 6l42 45-435 3Z" />
          </g>
        )}
        <path
          d="M0 247 55 232l33 5 37-10 62 18 62-8 34 4 62-14 85 17v36H0Z"
          fill="#271e45"
          fillOpacity=".8"
        />
        <path
          d="M0 261 46 255l54 6 76-4 34 8 57-12 82 8 81-6v25H0Z"
          fill="#19162e"
        />
        {scene === "lake" && (
          <g className="moon-reflection">
            <path d="M86 243q61 4 117 1t130 0M111 251q111 9 202 0m-166 11q60 4 139 0m-100 8h46m-31 5h21" />
            <path
              d="M211 211q13 12 32 19-31 8-62 0 17-7 30-19Z"
              fill="#cdb6ed"
              stroke="none"
              opacity=".36"
            />
          </g>
        )}
        {scene === "forest" && (
          <g className="moon-forest">
            {[
              [-14, 137, 1.4],
              [24, 163, 1],
              [63, 177, 0.79],
              [318, 173, 0.89],
              [352, 150, 1.16],
              [399, 133, 1.48],
            ].map(([x, y, scale]) => (
              <g key={x} transform={`translate(${x} ${y}) scale(${scale})`}>
                <path d="m27 0 21 37H38l19 29H43l14 14H0l14-14H2l16-29H8Z" />
                <path d="M28 29v62" className="moon-tree-line" />
              </g>
            ))}
          </g>
        )}
      </svg>
      <figcaption
        className={`moon-earned ${completed && celebration ? "moon-celebrate" : ""}`}
        aria-label={`${count} completed meditation sessions`}
      >
        <div className="moon-earned-stars" aria-hidden="true">
          {Array.from({ length: recent || 1 }, (_, index) => (
            <svg
              className={
                index === recent - 1 ? "moon-earned-latest" : undefined
              }
              viewBox="-9 -9 18 18"
              key={index}
            >
              <path
                d={earnedStar}
                fill={recent ? "currentColor" : "none"}
                stroke="currentColor"
                strokeWidth={recent ? 0 : 1}
              />
            </svg>
          ))}
        </div>
        <span>
          {count === 1 ? "1 completed session" : `${count} completed sessions`}
        </span>
      </figcaption>
    </figure>
  );
}

export function MoodSelect({
  label,
  value,
  set,
}: {
  label: string;
  value: Mood | null;
  set: (mood: Mood | null) => void;
}) {
  return (
    <label className="moon-field">
      {label}
      <select
        value={value ?? ""}
        onChange={(event) => {
          const choice = event.target.value;
          set(
            Object.prototype.hasOwnProperty.call(moodLabels, choice)
              ? (choice as Mood)
              : null,
          );
        }}
      >
        <option value="">Skip check-in</option>
        {Object.entries(moodLabels).map(([mood, name]) => (
          <option value={mood} key={mood}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function MeditationTimer({
  snapshot,
  completedId,
  motion,
  scene = "lake",
}: {
  snapshot: MeditationSnapshot;
  completedId: string | null;
  motion: boolean;
  scene?: MeditationScene;
}) {
  const { active, preferences, sessions } = snapshot;
  const [choice, setChoice] = useState<number | "custom" | null>(null);
  const [custom, setCustom] = useState<string | null>(null);
  const [mood, setMood] = useState<Mood | null>(null);
  const [now, setNow] = useState(Date.now);
  const busy = useMeditation((state) => state.busy);
  const sync = useMeditation((state) => state.sync);
  const deadline = active?.endsAt ?? null;
  const selected =
    choice ??
    (presets.includes(preferences.defaultMinutes)
      ? preferences.defaultMinutes
      : "custom");
  const customValue = custom ?? String(preferences.defaultMinutes);
  const minutes = selected === "custom" ? Number(customValue) : selected;
  const completed = !active && completedId !== null;
  const countdown = active ? remaining(active, now) : minutes * MINUTE_MS;
  const total = (active?.durationMinutes ?? minutes) * MINUTE_MS;
  const progress = active ? 1 - countdown / total : completed ? 1 : 0;
  const paused = active?.pausedMs != null;
  const valid = Number.isInteger(minutes) && minutes >= 1 && minutes <= 180;

  useEffect(() => {
    if (deadline === null) return;
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 200);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
    };
  }, [deadline]);

  async function start(event: FormEvent) {
    event.preventDefault();
    if (
      !active &&
      valid &&
      (await sync({
        type: "start",
        durationMinutes: minutes,
        moodBefore: connectedDaily() ? null : mood,
      }))
    )
      setMood(null);
  }

  return (
    <section className="surface moon-hero" aria-labelledby="moon-title">
      <div className="moon-hero-content">
        <header>
          <h1 id="moon-title">Moonlight Meditation</h1>
          <p>Take a quiet moment at your own pace.</p>
        </header>
        <div className="moon-timer-display">
          <span
            className="moon-clock"
            role="timer"
            aria-label="Meditation time remaining"
          >
            {clockLabel(active || valid ? countdown : 0)}
          </span>
          <span className="moon-timer-status" role="status">
            {paused
              ? "Paused"
              : active
                ? "In progress"
                : completed
                  ? "Session complete"
                  : "Ready when you are"}
          </span>
        </div>
        <progress
          className="moon-progress"
          max={100}
          value={progress * 100}
          aria-label="Meditation progress"
        />
        {active ? (
          <div className="moon-actions">
            <button
              type="button"
              className="button primary"
              disabled={busy}
              onClick={() =>
                void sync({ type: paused ? "resume" : "pause", id: active.id })
              }
            >
              {paused ? (
                <Play size={17} aria-hidden="true" />
              ) : (
                <Pause size={17} aria-hidden="true" />
              )}
              {paused ? "Resume" : "Pause"}
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={busy && !connectedDaily()}
              onClick={() => void sync({ type: "stop", id: active.id })}
            >
              <Square size={15} aria-hidden="true" /> Stop meditation
            </button>
          </div>
        ) : (
          <form
            className="moon-start-form"
            onSubmit={(event) => void start(event)}
          >
            <div
              className="moon-presets"
              role="group"
              aria-label="Meditation duration"
            >
              {presets.map((preset) => (
                <button
                  className="button secondary"
                  key={preset}
                  type="button"
                  aria-pressed={selected === preset}
                  onClick={() => setChoice(preset)}
                >
                  {preset} min
                </button>
              ))}
              <button
                className="button secondary"
                type="button"
                aria-pressed={selected === "custom"}
                onClick={() => setChoice("custom")}
              >
                Custom
              </button>
            </div>
            {selected === "custom" && (
              <label className="moon-field">
                Custom minutes
                <input
                  type="number"
                  min="1"
                  max="180"
                  step="1"
                  required
                  value={customValue}
                  onChange={(event) => setCustom(event.target.value)}
                />
              </label>
            )}
            <div className="moon-start-row">
              {!connectedDaily() && (
                <MoodSelect
                  label="Mood before (optional)"
                  value={mood}
                  set={setMood}
                />
              )}
              <button
                type="submit"
                className="button primary"
                disabled={busy || !valid || !!snapshot.pendingCompletion}
              >
                <Play size={18} aria-hidden="true" /> Start meditation
              </button>
            </div>
          </form>
        )}
      </div>
      <MoonVista
        count={sessions.length}
        progress={progress}
        completed={completed}
        celebration={motion && preferences.celebrate}
        scene={scene}
      />
    </section>
  );
}
