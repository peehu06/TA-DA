import { useEffect, useState, type FormEvent } from "react";
import { KeyRound, Sparkles, Trash2 } from "lucide-react";
import { webWorkspace } from "../../services/web-workspace";
import { initialStudio } from "./studio";
import { message as storageMessage } from "../../services/storage";
import { useUniverse } from "../../stores/universe";
import "../../styles/genie-settings.css";

type GenieSettingsSnapshot = {
  model: string;
  configured: boolean;
  enabled: boolean;
  confirmedFreeTierNoBilling: boolean;
  requestsPerDay: number;
  requestsUsedToday: number;
  requestsRemaining: number;
  maxInputChars: number;
  maxOutputTokens: number;
};

async function responseMessage(response: Response) {
  const data: unknown = await response.json().catch(() => null);
  return data &&
    typeof data === "object" &&
    "message" in data &&
    typeof data.message === "string"
    ? data.message
    : "Little Genie settings could not be saved. Please try again.";
}

export function GenieSettings() {
  const preferences = useUniverse((state) => state.preferences);
  const setPreferences = useUniverse((state) => state.setPreferences);
  const [snapshot, setSnapshot] = useState<GenieSettingsSnapshot | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [requestsPerDay, setRequestsPerDay] = useState(5);
  const [maxInputChars, setMaxInputChars] = useState(2000);
  const [maxOutputTokens, setMaxOutputTokens] = useState(256);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingLauncher, setSavingLauncher] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    if (!webWorkspace) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/api/starmind/config", {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(await responseMessage(response));
        const value = (await response.json()) as GenieSettingsSnapshot;
        setSnapshot(value);
        setEnabled(value.enabled);
        setConfirmed(value.confirmedFreeTierNoBilling);
        setRequestsPerDay(value.requestsPerDay);
        setMaxInputChars(value.maxInputChars);
        setMaxOutputTokens(value.maxOutputTokens);
      } catch (reason) {
        if (!controller.signal.aborted)
          setError(
            reason instanceof Error
              ? reason.message
              : "Little Genie settings are unavailable.",
          );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, []);

  if (!webWorkspace) return null;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if ((apiKey.trim() || enabled) && !confirmed) {
      setError(
        "Confirm that the Gemini project is Free tier with no billing before saving a key or enabling AI.",
      );
      return;
    }
    if (enabled && !snapshot?.configured && !apiKey.trim()) {
      setError("Enter a Gemini API key before enabling Little Genie.");
      return;
    }
    setSaving(true);
    setError("");
    setStatus("");
    const submittedKey = apiKey.trim();
    setApiKey("");
    try {
      const response = await fetch("/api/starmind/config", {
        method: "PUT",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(submittedKey ? { apiKey: submittedKey } : {}),
          enabled,
          confirmedFreeTierNoBilling: confirmed,
          requestsPerDay,
          maxInputChars,
          maxOutputTokens,
        }),
      });
      if (!response.ok) throw new Error(await responseMessage(response));
      const value = (await response.json()) as GenieSettingsSnapshot;
      setSnapshot(value);
      setStatus(
        value.enabled
          ? "Little Genie is enabled with TA-DA's local controls. Google controls actual eligibility, quotas, and billing; TA-DA cannot verify them or guarantee zero provider charges."
          : "Settings saved. Little Genie is paused.",
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Little Genie settings could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function removeKey() {
    if (
      !window.confirm("Remove the encrypted Gemini key and pause Little Genie?")
    )
      return;
    setSaving(true);
    setError("");
    setStatus("");
    try {
      const response = await fetch("/api/starmind/config", {
        method: "DELETE",
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!response.ok) throw new Error(await responseMessage(response));
      const value = (await response.json()) as GenieSettingsSnapshot;
      setSnapshot(value);
      setEnabled(false);
      setApiKey("");
      setConfirmed(false);
      setStatus(
        "The encrypted Gemini key was removed. Little Genie is paused.",
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "The Gemini key could not be removed.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function setLauncherVisible(visible: boolean) {
    if (!preferences) return;
    setSavingLauncher(true);
    setError("");
    setStatus("");
    try {
      await setPreferences({
        ...preferences,
        studio: {
          ...(preferences.studio ?? initialStudio(preferences.theme)),
          genieLauncherVisible: visible,
        },
      });
      setStatus(
        visible
          ? "The floating Little Genie button is visible."
          : "The floating Little Genie button is hidden. Open Little Genie from the sidebar.",
      );
    } catch (reason) {
      setError(storageMessage(reason));
    } finally {
      setSavingLauncher(false);
    }
  }

  return (
    <section
      className="surface settings-card genie-settings"
      id="settings-genie"
      aria-labelledby="genie-settings-title"
    >
      <h2 id="genie-settings-title">
        <Sparkles size={19} aria-hidden="true" /> Little Genie · Gemini
      </h2>
      <p className="muted">
        AI is optional and starts paused. You can use every other TA-DA feature
        without it. A Gemini generation request starts only after you choose
        Send. Opening the assistant or preparing a prompt does not generate an
        answer.
      </p>
      <p className="genie-provider-disclosure">
        If you configure an eligible Gemini Free-tier project, Google may use
        prompts and responses to improve its products. Do not send journals,
        mood records, reflections, passwords, keys, private images, or other
        sensitive details. TA-DA cannot inspect Google's billing settings,
        verify free-tier eligibility, or guarantee zero provider charges. The
        confirmation below records your assertion only; never enable paid
        billing for TA-DA.
      </p>

      <fieldset className="genie-launcher-setting">
        <legend>Assistant access</legend>
        <label className="genie-check-row">
          <input
            type="checkbox"
            checked={preferences?.studio?.genieLauncherVisible !== false}
            disabled={!preferences || savingLauncher}
            onChange={(event) => void setLauncherVisible(event.target.checked)}
          />
          <span>Show the floating Little Genie button</span>
        </label>
        <small>
          This preference syncs with your TA-DA workspace. Little Genie stays
          out of focus, meditation, and Dreamscape editing screens.
        </small>
      </fieldset>

      {loading && <p role="status">Checking the protected AI settings…</p>}
      {error && (
        <p className="genie-settings-error" role="alert">
          {error}
        </p>
      )}
      {status && (
        <p className="genie-settings-status" role="status">
          {status}
        </p>
      )}

      {!loading && snapshot && (
        <>
          <dl
            className="genie-usage-grid"
            aria-label="Little Genie application status and limits"
          >
            <div>
              <dt>AI status</dt>
              <dd>{snapshot.enabled ? "Enabled" : "Disabled"}</dd>
            </div>
            <div>
              <dt>Key configuration</dt>
              <dd>{snapshot.configured ? "Configured" : "Not configured"}</dd>
            </div>
            <div>
              <dt>Selected model</dt>
              <dd>{snapshot.model}</dd>
            </div>
            <div>
              <dt>TA-DA attempts reserved today (UTC)</dt>
              <dd>
                {snapshot.requestsUsedToday} of {snapshot.requestsPerDay};{" "}
                {snapshot.requestsRemaining} remaining
              </dd>
            </div>
            <div>
              <dt>Maximum response length</dt>
              <dd>{snapshot.maxOutputTokens} output tokens</dd>
            </div>
          </dl>
          <p className="muted genie-usage-note">
            These are TA-DA application limits. A request slot is reserved
            before the server contacts Gemini and is not restored after a
            timeout, cancellation, or provider error. They do not show Google's
            actual quota, token use, credits, billing status, or charges. A
            provider quota or rate-limit response is reported separately.
          </p>
        </>
      )}

      {!loading && snapshot && (
        <form
          className="genie-settings-form"
          onSubmit={(event) => void save(event)}
        >
          <p className="genie-key-status">
            <KeyRound size={16} aria-hidden="true" />
            {snapshot?.configured
              ? "An encrypted provider key is stored on this workspace server."
              : "No provider key is stored."}
          </p>
          <label className="genie-field" htmlFor="genie-api-key">
            <span>
              {snapshot?.configured
                ? "Replace Gemini API key"
                : "Gemini API key"}
            </span>
            <input
              id="genie-api-key"
              type="password"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              autoComplete="new-password"
              spellCheck={false}
              maxLength={512}
              placeholder={
                snapshot?.configured
                  ? "Leave blank to keep the stored key"
                  : "Enter a key from Google AI Studio"
              }
              aria-describedby="genie-key-help"
              disabled={saving}
            />
            <small id="genie-key-help">
              TA-DA sends this value directly to the authenticated workspace
              server over this connection. It is encrypted with the workspace
              protection key and is never returned to this page or included in
              backups.
            </small>
          </label>

          <label className="genie-check-row">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(event) => setEnabled(event.target.checked)}
              disabled={saving || (!snapshot.configured && !apiKey.trim())}
            />
            <span>Enable Little Genie using Gemini Free tier</span>
          </label>
          <label className="genie-check-row genie-free-confirmation">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
              disabled={saving}
            />
            <span>
              I checked that this project is eligible for Gemini Free tier and
              has no billing account or prepaid credits. I will not enable paid
              billing for TA-DA.
            </span>
          </label>

          <div className="genie-limit-grid">
            <label className="genie-field">
              <span>TA-DA requests per day (max 10)</span>
              <input
                type="number"
                min={1}
                max={10}
                value={requestsPerDay}
                onChange={(event) =>
                  setRequestsPerDay(Number(event.target.value))
                }
                disabled={saving}
              />
            </label>
            <label className="genie-field">
              <span>Conversation characters per request (max 4,000)</span>
              <input
                type="number"
                min={256}
                max={4000}
                step={1}
                value={maxInputChars}
                onChange={(event) =>
                  setMaxInputChars(Number(event.target.value))
                }
                disabled={saving}
              />
            </label>
            <label className="genie-field">
              <span>Response tokens (max 512)</span>
              <input
                type="number"
                min={64}
                max={512}
                step={64}
                value={maxOutputTokens}
                onChange={(event) =>
                  setMaxOutputTokens(Number(event.target.value))
                }
                disabled={saving}
              />
            </label>
          </div>
          <div className="form-actions">
            <button
              className="button primary"
              type="submit"
              disabled={saving || loading}
            >
              {saving ? "Saving…" : "Save Little Genie settings"}
            </button>
            {snapshot?.configured && (
              <button
                className="button secondary"
                type="button"
                onClick={() => void removeKey()}
                disabled={saving}
              >
                <Trash2 size={16} aria-hidden="true" /> Remove key
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
