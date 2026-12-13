import { useState } from "react";
import { ArrowLeft, ArrowRight, Sparkles } from "lucide-react";
import { Dialog } from "../../components/ui/dialog";
import { LittleStarMascot } from "../../components/LittleStarMascot";
import { message, type Preferences } from "../../services/storage";
import { useUniverse } from "../../stores/universe";
import { NotificationSettings } from "../reminders/NotificationSettings";
import {
  cursorPreferences,
  initialStudio,
  presets,
  type CursorPreferences,
  type Studio,
} from "./studio";

const stepNames = [
  "Welcome",
  "Choose a theme",
  "Your display name",
  "Magical effects",
  "Optional reminders",
] as const;

const effectChoices = [
  ["off", "Off", "A quiet, still workspace."],
  ["subtle", "Subtle", "Soft ambient details."],
  ["enhanced", "Enhanced", "A little more celestial movement."],
] as const satisfies readonly (readonly [
  Studio["effects"]["intensity"],
  string,
  string,
])[];

export function WelcomeGuide({ onClose }: { onClose: () => void }) {
  const preferences = useUniverse((state) => state.preferences);
  const savePreferences = useUniverse((state) => state.setPreferences);
  const [step, setStep] = useState(0);
  const savedStudio = preferences?.studio ?? initialStudio(preferences?.theme);
  const [preset, setPreset] = useState<Studio["preset"]>(savedStudio.preset);
  const [displayName, setDisplayName] = useState(
    preferences?.displayName ?? "",
  );
  const [intensity, setIntensity] = useState<Studio["effects"]["intensity"]>(
    savedStudio.effects.intensity,
  );
  const [cursor, setCursor] = useState<CursorPreferences>(
    cursorPreferences(savedStudio.effects.cursor),
  );
  const [includeMascot, setIncludeMascot] = useState(
    savedStudio.mascotVisible !== false,
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function finish(skip: boolean) {
    if (!preferences || busy) return;
    setBusy(true);
    setError("");
    try {
      const studio = skip
        ? {
            ...(preferences.studio ?? initialStudio(preferences.theme)),
            welcomeComplete: true,
          }
        : {
            ...savedStudio,
            preset,
            followSystem: false,
            mascotVisible: includeMascot,
            welcomeComplete: true,
            effects: {
              ...savedStudio.effects,
              intensity,
              cursor,
            },
          };
      const next: Preferences = skip
        ? { ...preferences, studio }
        : {
            ...preferences,
            displayName: displayName.trim(),
            theme:
              preset === "lavender" || preset === "peach" ? "light" : "dark",
            studio,
          };
      await savePreferences(next);
      onClose();
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={stepNames[step] ?? stepNames[0]}
      description="A few optional choices to make TA-DA feel like your own. You can skip this guide or change everything later in Settings."
      onClose={() => void finish(true)}
      busy={busy}
    >
      <div className="welcome-guide">
        <p className="welcome-step-count">
          Step {step + 1} of {stepNames.length}
        </p>
        {step === 0 && (
          <>
            <div className="welcome-guide-intro">
              <LittleStarMascot state="welcoming" size={76} />
              <p>
                A personal space for plans, focus, learning, and the small
                rituals that make a day feel like yours.
              </p>
            </div>
            <p className="muted">
              Nothing here is required. Your workspace stays in control of your
              records and settings.
            </p>
          </>
        )}
        {step === 1 && (
          <div
            className="welcome-theme-grid"
            role="group"
            aria-label="Choose a theme"
          >
            {(Object.keys(presets) as Studio["preset"][]).map((option) => (
              <button
                className="welcome-choice"
                type="button"
                key={option}
                aria-pressed={preset === option}
                onClick={() => setPreset(option)}
              >
                <span
                  className="welcome-theme-chip"
                  aria-hidden="true"
                  style={{
                    background: `linear-gradient(90deg, ${presets[option].accent}, #f6d293, ${presets[option].background})`,
                  }}
                />
                <strong>{presets[option].name}</strong>
              </button>
            ))}
          </div>
        )}
        {step === 2 && (
          <label>
            Display name <span className="muted">(optional)</span>
            <input
              data-initial-focus
              maxLength={40}
              autoComplete="nickname"
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              placeholder="Little star"
            />
          </label>
        )}
        {step === 3 && (
          <div className="form-stack">
            <fieldset className="form-stack">
              <legend>Ambient effects</legend>
              <div className="welcome-effect-grid">
                {effectChoices.map(([value, title, description]) => (
                  <button
                    className="welcome-choice"
                    type="button"
                    key={value}
                    aria-pressed={intensity === value}
                    onClick={() => setIntensity(value)}
                  >
                    <strong>{title}</strong>
                    <span className="muted">{description}</span>
                  </button>
                ))}
              </div>
            </fieldset>
            <label>
              Magical Cursor
              <select
                value={cursor.preset}
                onChange={(event) =>
                  setCursor({
                    ...cursor,
                    preset: event.target.value as CursorPreferences["preset"],
                  })
                }
              >
                <option value="off">Off</option>
                <option value="glitter">Subtle Glitter</option>
                <option value="stardust">Dreamy Stardust</option>
                <option value="galaxy">Magical Galaxy</option>
              </select>
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={includeMascot}
                onChange={(event) => setIncludeMascot(event.target.checked)}
              />
              Show the optional Little Star mascot on My Universe
            </label>
            <p className="muted">
              Reduced-motion and touch settings still take priority over visual
              effects.
            </p>
          </div>
        )}
        {step === 4 && (
          <div className="form-stack">
            <div className="welcome-guide-reminders">
              <strong>
                <Sparkles size={16} aria-hidden="true" /> Reminders are yours to
                choose
              </strong>
              <p className="muted">
                This guide does not turn on notifications or request operating
                system permission. If you want, choose a reminder preference
                below and save it.
              </p>
            </div>
            <NotificationSettings showStartup={false} />
          </div>
        )}
        {error && (
          <p className="welcome-guide-error" role="alert">
            {error}
          </p>
        )}
        <div className="welcome-guide-actions">
          <button
            className="text-link"
            type="button"
            disabled={busy}
            onClick={() => void finish(true)}
          >
            Skip setup
          </button>
          <div>
            {step > 0 && (
              <button
                className="button secondary"
                type="button"
                disabled={busy}
                onClick={() => setStep((value) => value - 1)}
              >
                <ArrowLeft size={16} /> Back
              </button>
            )}
            {step < stepNames.length - 1 ? (
              <button
                className="button primary"
                type="button"
                disabled={busy}
                onClick={() => setStep((value) => value + 1)}
              >
                Continue <ArrowRight size={16} />
              </button>
            ) : (
              <button
                className="button primary"
                type="button"
                disabled={busy}
                onClick={() => void finish(false)}
              >
                {busy ? "Saving…" : "Enter My Universe"}
              </button>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
