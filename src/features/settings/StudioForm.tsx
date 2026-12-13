import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  AudioLines,
  Palette,
  Sparkles,
  Timer,
  UserRound,
  Eye,
} from "lucide-react";
import { DataError } from "../../components/State";
import { LittleStarMascot } from "../../components/LittleStarMascot";
import { Sticker, type StickerName } from "../../components/Sticker";
import {
  message,
  type ImageKind,
  type Preferences,
} from "../../services/storage";
import { useUniverse } from "../../stores/universe";
import { windowsActivity } from "../activity/activity-store";
import { playFocusChime, unlockFocusAudio } from "../focus/focus-audio";
import { StardustCursor } from "../effects/StardustCursor";
import { usePreferenceImage } from "./AppearanceRuntime";
import {
  initialStudio,
  cursorDefaults,
  cursorPreferences,
  presets,
  type CursorPreferences,
  type Effects,
  type FocusDefaults,
  type Sound,
  type Studio,
} from "./studio";

function Choice<T extends string>({
  label,
  value,
  options,
  change,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  change: (value: T) => void;
}) {
  return (
    <label>
      {label}
      <select
        value={value}
        onChange={(event) => change(event.target.value as T)}
      >
        {options.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}
function Toggle({
  children,
  checked,
  change,
}: {
  children: ReactNode;
  checked: boolean;
  change: (checked: boolean) => void;
}) {
  return (
    <label className="checkbox-label">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => change(event.target.checked)}
      />
      {children}
    </label>
  );
}

function ImageControl({ kind, id }: { kind: ImageKind; id?: string }) {
  const url = usePreferenceImage(id);
  const update = useUniverse((state) => state.updatePreferenceImage);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const label = kind === "avatar" ? "Profile image" : "Background image";
  async function change(file?: File) {
    setBusy(true);
    setError("");
    try {
      if (file) {
        if (!file.size || file.size > 6 * 1024 * 1024)
          throw "Choose an image up to 6 MiB.";
        const payload = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject("Could not read this image.");
          reader.onload = () =>
            resolve(String(reader.result).split(",")[1] ?? "");
          reader.readAsDataURL(file);
        });
        await update({ type: "save", kind, name: file.name, payload });
      } else {
        await update({ type: "remove", kind });
      }
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="form-stack studio-image" data-image-kind={kind}>
      <div className="studio-image-preview">
        {url ? (
          <img src={url} alt={`Current ${label.toLowerCase()}`} />
        ) : (
          <Sticker
            name={kind === "avatar" ? "sleepy-moon" : "constellation"}
            size={44}
          />
        )}
      </div>
      <label>
        {label}
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp,.jfif"
          disabled={busy}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void change(file);
          }}
        />
      </label>
      {id && (
        <div>
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={() => void change()}
          >
            Remove {label.toLowerCase()}
          </button>
        </div>
      )}
      {busy && <p role="status">Saving image…</p>}
      {error && <DataError error={error} />}
    </div>
  );
}

const effectsLabels: Record<
  Exclude<keyof Effects, "intensity" | "cursor">,
  string
> = {
  starfield: "Starfield background",
  twinkle: "Twinkling stars",
  shooting: "Shooting stars",
  stickers: "Floating stickers",
  artwork: "Celestial illustrations",
  hover: "Card hover animation",
  celebration: "Task completion celebration",
  transitions: "Page transitions",
};
const audioLabels: Record<Exclude<keyof Sound, "volume" | "mute">, string> = {
  notifications: "Windows notification sound",
  focus: "Pomodoro completion chimes",
  ambience: "Meditation ambience",
  breathing: "Breathing guide cues",
  tasks: "Task completion sound",
};
const themeArt = {
  midnight: "sleepy-moon",
  lavender: "lavender-sprig",
  forest: "rose-mushroom",
  peach: "morning-sun",
} satisfies Record<Studio["preset"], StickerName>;
const focusInitial = { focus: 25, shortBreak: 5, longBreak: 10 };

function MagicalCursor({
  value,
  disabled,
  theme,
  change,
}: {
  value: CursorPreferences;
  disabled: boolean;
  theme: Pick<Studio, "preset" | "followSystem" | "accent">;
  change: (value: CursorPreferences) => void;
}) {
  const touchOnly =
    typeof window !== "undefined" &&
    Boolean(window.matchMedia?.("(pointer: coarse)").matches) &&
    !Boolean(window.matchMedia?.("(any-pointer: fine)").matches);
  const previewAccent =
    theme.accent ??
    (!theme.followSystem ? presets[theme.preset].accent : undefined);
  return (
    <section className="form-stack" aria-labelledby="settings-cursor-title">
      <h3 id="settings-cursor-title">Magical Cursor</h3>
      <Choice
        label="Cursor preset"
        value={value.preset}
        options={[
          ["off", "Off"],
          ["glitter", "Subtle Glitter"],
          ["stardust", "Dreamy Stardust"],
          ["galaxy", "Magical Galaxy"],
        ]}
        change={(preset) => change({ ...value, preset })}
      />
      <div className="studio-fields cursor-settings-fields">
        {(
          [
            ["size", "Particle size"],
            ["intensity", "Glitter intensity"],
            ["length", "Trail length"],
            ["glow", "Glow intensity"],
          ] as const
        ).map(([key, label]) => (
          <label key={key}>
            {label}
            <input
              type="range"
              min={0}
              max={100}
              value={value[key]}
              onChange={(event) =>
                change({ ...value, [key]: Number(event.target.value) })
              }
            />
            <output aria-hidden="true">{value[key]}%</output>
          </label>
        ))}
        <Toggle
          checked={value.clickSparkle}
          change={(clickSparkle) => change({ ...value, clickSparkle })}
        >
          Click sparkle
        </Toggle>
        <Toggle
          checked={value.themeColors}
          change={(themeColors) => change({ ...value, themeColors })}
        >
          Match theme colors
        </Toggle>
        <label>
          Custom glitter color
          <input
            type="color"
            value={value.color}
            disabled={value.themeColors}
            onChange={(event) =>
              change({ ...value, color: event.target.value })
            }
          />
        </label>
      </div>
      <div
        className="stardust-preview"
        data-stardust-preview
        style={
          previewAccent
            ? ({ "--accent": previewAccent } as CSSProperties)
            : undefined
        }
      >
        <StardustCursor preferences={value} disabled={disabled} preview />
        <p className="muted">
          {value.preset === "off" || disabled
            ? "Cursor effects are off."
            : "Move your mouse here to preview the trail."}
        </p>
        <button
          type="button"
          className="button secondary"
          disabled={disabled || value.preset === "off" || !value.clickSparkle}
        >
          Try click sparkle
        </button>
      </div>
      <div>
        <button
          type="button"
          className="button secondary"
          onClick={() => change(cursorDefaults)}
        >
          Restore cursor defaults
        </button>
      </div>
      <p className="muted">
        {touchOnly
          ? "Mouse glitter trails are unavailable on touch-only devices. Finger movement never simulates a cursor."
          : "Cursor effects pause during quiet activities and follow your motion and contrast settings."}
      </p>
    </section>
  );
}

export function StudioForm({
  initial,
  save,
}: {
  initial: Preferences;
  save: (input: Preferences) => Promise<void>;
}) {
  const [studio, setStudio] = useState(
    () => initial.studio ?? initialStudio(initial.theme),
  );
  const [name, setName] = useState(initial.displayName);
  const [reduced, setReduced] = useState(initial.reducedMotion);
  const welcomeMarker = useRef(initial.studio?.welcomeComplete);
  useEffect(() => {
    const marker = initial.studio?.welcomeComplete;
    if (marker !== welcomeMarker.current) {
      welcomeMarker.current = marker;
      setStudio(initial.studio ?? initialStudio(initial.theme));
      setName(initial.displayName);
      setReduced(initial.reducedMotion);
    }
  }, [initial]);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [audioStatus, setAudioStatus] = useState("");
  const avatarId = useUniverse((state) => state.preferences?.avatarId);
  const backgroundId = useUniverse((state) => state.preferences?.backgroundId);
  function patch(next: Partial<Studio>) {
    setStatus("");
    setStudio((prior) => ({ ...prior, ...next }));
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const theme =
        studio.preset === "lavender" || studio.preset === "peach"
          ? "light"
          : "dark";
      await save({
        displayName: name.trim(),
        theme,
        reducedMotion: reduced,
        studio,
      });
      setStatus("Settings saved");
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="studio-form" onSubmit={(event) => void submit(event)}>
      <section className="surface form-stack" id="settings-appearance">
        <h2>
          <Palette size={20} aria-hidden="true" /> Appearance
        </h2>
        <div
          className="studio-presets"
          role="group"
          aria-label="Theme previews"
        >
          {(Object.keys(presets) as Studio["preset"][]).map((preset) => (
            <button
              key={preset}
              type="button"
              className="studio-preset theme-sample"
              data-preset={preset}
              data-theme={
                preset === "lavender" || preset === "peach" ? "light" : "dark"
              }
              aria-pressed={studio.preset === preset && !studio.followSystem}
              aria-label={presets[preset].name}
              onClick={() => patch({ preset, followSystem: false })}
            >
              <span className="theme-sample-scene" aria-hidden="true">
                <span className="theme-sample-name">My Universe</span>
                <Sticker name={themeArt[preset]} size={42} />
                <span className="theme-sample-card">
                  <span>Today</span>
                  <i />
                </span>
              </span>
              <span className="theme-sample-caption">
                {presets[preset].name}
              </span>
            </button>
          ))}
        </div>
        <Toggle
          checked={studio.followSystem}
          change={(followSystem) => patch({ followSystem })}
        >
          Follow system light or dark appearance
        </Toggle>
        <div className="studio-fields">
          <label>
            Accent color
            <input
              type="color"
              value={studio.accent ?? presets[studio.preset].accent}
              onChange={(event) => patch({ accent: event.target.value })}
            />
          </label>
          <Choice
            label="Background"
            value={studio.background}
            options={[
              ["celestial", "Celestial"],
              ["plain", "Plain"],
              ["image", "Personal image"],
            ]}
            change={(background) => patch({ background })}
          />
        </div>
        <ImageControl kind="background" id={backgroundId} />
        <div>
          <button
            className="button secondary"
            type="button"
            onClick={() =>
              patch({
                preset: "midnight",
                followSystem: false,
                accent: null,
                background: "celestial",
              })
            }
          >
            Restore default theme
          </button>
        </div>
      </section>
      <section className="surface form-stack" id="settings-profile">
        <h2>
          <UserRound size={20} aria-hidden="true" /> Profile
        </h2>
        <div className="studio-fields">
          <label>
            Display name
            <input
              value={name}
              maxLength={40}
              onChange={(event) => {
                setName(event.target.value);
                setStatus("");
              }}
            />
          </label>
          <label>
            Profile color
            <input
              type="color"
              value={studio.profileColor}
              onChange={(event) => patch({ profileColor: event.target.value })}
            />
          </label>
        </div>
        <label>
          Optional motivational greeting
          <input
            maxLength={100}
            value={studio.greeting}
            onChange={(event) => patch({ greeting: event.target.value })}
          />
        </label>
        <Toggle
          checked={studio.showGreeting !== false}
          change={(showGreeting) => patch({ showGreeting })}
        >
          Show my motivational greeting on My Universe
        </Toggle>
        <div className="studio-fields">
          <Choice
            label="First day of the week"
            value={studio.weekStart}
            options={[
              ["monday", "Monday"],
              ["sunday", "Sunday"],
            ]}
            change={(weekStart) => patch({ weekStart })}
          />
          <Choice
            label="Date display"
            value={studio.dateStyle}
            options={[
              ["long", "Long"],
              ["short", "Short"],
              ["numeric", "Numeric"],
            ]}
            change={(dateStyle) => patch({ dateStyle })}
          />
          <Choice
            label="Time display"
            value={studio.clock}
            options={[
              ["system", "System"],
              ["twelve", "12-hour"],
              ["twentyfour", "24-hour"],
            ]}
            change={(clock) => patch({ clock })}
          />
        </div>
        <ImageControl kind="avatar" id={avatarId} />
      </section>
      <section className="surface form-stack" id="settings-effects">
        <h2>
          <Sparkles size={20} aria-hidden="true" /> Effects and Sounds
        </h2>
        <Choice
          label="Animation intensity"
          value={studio.effects.intensity}
          options={[
            ["off", "Off"],
            ["subtle", "Subtle"],
            ["enhanced", "Enhanced"],
          ]}
          change={(intensity) =>
            patch({ effects: { ...studio.effects, intensity } })
          }
        />
        <div className="studio-fields">
          {(Object.keys(effectsLabels) as (keyof typeof effectsLabels)[]).map(
            (key) => (
              <Toggle
                key={key}
                checked={studio.effects[key]}
                change={(checked) =>
                  patch({ effects: { ...studio.effects, [key]: checked } })
                }
              >
                {effectsLabels[key]}
              </Toggle>
            ),
          )}
        </div>
        <div className="studio-mascot-preference">
          <Toggle
            checked={studio.mascotVisible !== false}
            change={(mascotVisible) => patch({ mascotVisible })}
          >
            Show the optional Little Star mascot on My Universe
          </Toggle>
          {studio.mascotVisible !== false && (
            <LittleStarMascot state="flower" size={60} />
          )}
        </div>
        <p className="muted">
          Little Star is a decorative illustration. It stays off Star Garden and
          Moonlight Meditation.
        </p>
        <MagicalCursor
          value={cursorPreferences(studio.effects.cursor)}
          theme={studio}
          disabled={
            reduced || studio.contrast || studio.effects.intensity === "off"
          }
          change={(cursor) => patch({ effects: { ...studio.effects, cursor } })}
        />
      </section>
      <section className="surface form-stack" id="settings-sound">
        <h2>
          <AudioLines size={20} aria-hidden="true" /> Sound Studio
        </h2>
        <label>
          Master volume · {studio.audio.volume}%
          <input
            type="range"
            min={0}
            max={100}
            value={studio.audio.volume}
            onChange={(event) =>
              patch({
                audio: { ...studio.audio, volume: Number(event.target.value) },
              })
            }
          />
        </label>
        <Toggle
          checked={studio.audio.mute}
          change={(mute) => patch({ audio: { ...studio.audio, mute } })}
        >
          Mute all TA-DA sounds
        </Toggle>
        <div className="studio-fields">
          {(Object.keys(audioLabels) as (keyof typeof audioLabels)[])
            .filter((key) => key !== "notifications" || windowsActivity)
            .map((key) => (
              <Toggle
                key={key}
                checked={studio.audio[key]}
                change={(checked) =>
                  patch({ audio: { ...studio.audio, [key]: checked } })
                }
              >
                {audioLabels[key]}
              </Toggle>
            ))}
        </div>
        <div className="studio-fields">
          <button
            className="button secondary"
            type="button"
            disabled={studio.audio.mute || studio.audio.volume === 0}
            onClick={async () => {
              const ready = await unlockFocusAudio();
              setAudioStatus(ready ? "" : "Audio preview is unavailable.");
              if (ready) playFocusChime("focus", studio.audio.volume / 100);
            }}
          >
            Preview chime
          </button>
          <p role="status">{audioStatus}</p>
        </div>
      </section>
      <section className="surface form-stack" id="settings-focus">
        <h2>
          <Timer size={20} aria-hidden="true" /> Focus preferences
        </h2>
        <Toggle
          checked={studio.focusDefaults !== null}
          change={(enabled) =>
            patch({ focusDefaults: enabled ? focusInitial : null })
          }
        >
          Use custom Pomodoro defaults
        </Toggle>
        {studio.focusDefaults && (
          <div className="studio-fields">
            {(
              [
                ["focus", "Focus minutes", 180],
                ["shortBreak", "Short break minutes", 60],
                ["longBreak", "Long break minutes", 60],
              ] as const
            ).map(([key, label, max]) => (
              <label key={key}>
                {label}
                <input
                  type="number"
                  min={1}
                  max={max}
                  required
                  value={studio.focusDefaults?.[key] || ""}
                  onChange={(event) =>
                    patch({
                      focusDefaults: {
                        ...(studio.focusDefaults as FocusDefaults),
                        [key]: Number(event.target.value),
                      },
                    })
                  }
                />
              </label>
            ))}
          </div>
        )}
        <p className="muted">
          Defaults apply when opening Star Garden for a new focus interval.
          Running or paused sessions keep their original timing.
        </p>
      </section>
      <section className="surface form-stack" id="settings-accessibility">
        <h2>
          <Eye size={20} aria-hidden="true" /> Accessibility
        </h2>
        <Choice
          label="Text size"
          value={studio.textSize}
          options={[
            ["standard", "Standard"],
            ["large", "Large"],
            ["larger", "Extra large"],
          ]}
          change={(textSize) => patch({ textSize })}
        />
        <Toggle
          checked={studio.contrast}
          change={(contrast) => patch({ contrast })}
        >
          High contrast
        </Toggle>
        <Toggle
          checked={reduced}
          change={(value) => {
            setReduced(value);
            setStatus("");
          }}
        >
          Reduce motion
        </Toggle>
        <p className="muted">
          TA-DA also honors your system’s reduced-motion preference. Timers use
          visible status and stage text alongside optional sounds.
        </p>
        <dl className="studio-shortcuts">
          <div>
            <dt>Tab / Shift + Tab</dt>
            <dd>Move through controls</dd>
          </div>
          <div>
            <dt>Enter / Space</dt>
            <dd>Activate buttons</dd>
          </div>
          <div>
            <dt>Escape</dt>
            <dd>Close a dialog or the mobile navigation</dd>
          </div>
        </dl>
      </section>
      <div className="surface form-actions studio-save">
        {error && <DataError error={error} />}
        <span role="status">{status}</span>
        <button className="button primary" disabled={busy}>
          {busy ? "Saving…" : "Save settings"}
        </button>
      </div>
    </form>
  );
}
