import { useEffect, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import {
  createAmbientMixer,
  type AmbientMixer,
} from "../meditation/ambient-mixer";
import { soundLabels } from "../meditation/meditation-service";
import {
  animationLabels,
  sceneLabels,
  type Ambience,
  type ComfortPreferences as Preferences,
} from "./comfort-service";
import { useComfort } from "./comfort-store";

export function CornerAmbience({
  ambience,
  volume,
}: {
  ambience: Ambience;
  volume: number;
}) {
  const mixer = useRef<AmbientMixer | null>(null);
  const [playing, setPlaying] = useState<Ambience | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const stopWhenHidden = () => {
      if (document.hidden) {
        mixer.current?.stop();
        setPlaying(null);
      }
    };
    document.addEventListener("visibilitychange", stopWhenHidden);
    return () => {
      document.removeEventListener("visibilitychange", stopWhenHidden);
      mixer.current?.stop();
    };
  }, []);
  useEffect(() => {
    if (!playing) return;
    if (playing !== ambience || ambience === "none") {
      mixer.current?.stop();
      setPlaying(null);
    } else {
      mixer.current?.apply(
        [{ sound: ambience, volume, enabled: true }],
        true,
        false,
      );
    }
  }, [ambience, volume, playing]);
  if (ambience === "none") return null;
  return (
    <div className="little-audio-control">
      <button
        type="button"
        className="button secondary"
        onClick={() => {
          if (playing) {
            mixer.current?.stop();
            setPlaying(null);
          } else {
            setError(false);
            mixer.current ??= createAmbientMixer(() => {
              setError(true);
              setPlaying(null);
            });
            mixer.current.stop();
            mixer.current.apply(
              [{ sound: ambience, volume, enabled: true }],
              true,
              false,
            );
            setPlaying(ambience);
          }
        }}
      >
        {playing ? (
          <VolumeX size={17} aria-hidden="true" />
        ) : (
          <Volume2 size={17} aria-hidden="true" />
        )}
        {playing
          ? "Stop ambience"
          : `Play ${soundLabels[ambience].toLocaleLowerCase()}`}
      </button>
      {error && (
        <p role="alert" className="field-error">
          The selected sound could not play.
        </p>
      )}
    </div>
  );
}

export function LittleStarPreferences({
  preferences,
}: {
  preferences: Preferences;
}) {
  const [draft, setDraft] = useState(preferences);
  const [saved, setSaved] = useState(false);
  const { busy, sync } = useComfort();
  function change<K extends keyof Preferences>(key: K, value: Preferences[K]) {
    setDraft((prior) => ({ ...prior, [key]: value }));
    setSaved(false);
  }
  return (
    <section
      className="surface little-card"
      aria-labelledby="little-preferences-title"
    >
      <div className="little-title">
        <h2 id="little-preferences-title">Little Star preferences</h2>
        <p>Choose how the corner looks, sounds, and keeps reflections.</p>
      </div>
      <form
        className="form-stack"
        onSubmit={async (event) => {
          event.preventDefault();
          if (await sync({ type: "preferences", input: draft })) setSaved(true);
        }}
      >
        <fieldset className="form-stack" disabled={busy}>
          <div className="little-preferences-grid">
            <label>
              Background scene
              <select
                value={draft.scene}
                onChange={(event) =>
                  change("scene", event.target.value as Preferences["scene"])
                }
              >
                {Object.entries(sceneLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Animation intensity
              <select
                value={draft.animation}
                onChange={(event) =>
                  change(
                    "animation",
                    event.target.value as Preferences["animation"],
                  )
                }
              >
                {Object.entries(animationLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Background ambience
              <select
                value={draft.ambience}
                onChange={(event) =>
                  change("ambience", event.target.value as Ambience)
                }
              >
                <option value="none">Off</option>
                {Object.entries(soundLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Sound volume <span className="muted">{draft.volume}%</span>
              <input
                type="range"
                min={0}
                max={100}
                value={draft.volume}
                aria-valuetext={`${draft.volume}%`}
                onChange={(event) =>
                  change("volume", Number(event.target.value))
                }
              />
            </label>
          </div>
          <label className="little-check">
            <input
              type="checkbox"
              checked={draft.reducedMotion}
              onChange={(event) =>
                change("reducedMotion", event.target.checked)
              }
            />{" "}
            Use reduced motion in Little Star
          </label>
          <p className="muted">
            Little Star also follows TA-DA and system motion settings.
          </p>
          <h3>Comfort messages</h3>
          <label className="little-check">
            <input
              type="checkbox"
              checked={draft.comfortMessages}
              onChange={(event) =>
                change("comfortMessages", event.target.checked)
              }
            />{" "}
            Show gentle messages during thought release
          </label>
          <label>
            Personal closing message (optional)
            <input
              maxLength={240}
              value={draft.personalMessage}
              onChange={(event) =>
                change("personalMessage", event.target.value)
              }
            />
          </label>
          <h3>Journal</h3>
          <label className="little-check">
            <input
              type="checkbox"
              checked={draft.retainJournal}
              onChange={(event) =>
                change("retainJournal", event.target.checked)
              }
            />{" "}
            Select “Keep this entry” for new journal drafts
          </label>
          <label className="little-check">
            <input
              type="checkbox"
              checked={draft.journalPreviews}
              onChange={(event) =>
                change("journalPreviews", event.target.checked)
              }
            />{" "}
            Show journal text and mood previews
          </label>
        </fieldset>
        <div className="little-actions">
          <button type="submit" className="button primary" disabled={busy}>
            Save preferences
          </button>
          <span role="status" className="muted">
            {saved ? "Little Star preferences saved." : ""}
          </span>
        </div>
      </form>
    </section>
  );
}
