import { useState, type FormEvent } from "react";
import { Monitor, Pause, Play, ShieldCheck, Square } from "lucide-react";
import { Link } from "react-router";
import { DataError } from "../../components/State";
import { Dialog } from "../../components/ui/dialog";
import { inputTime, parseTime } from "../reminders/reminder-store";
import {
  dateInput,
  deletionRange,
  duration,
  modeLabel,
  useActivity,
  windowsActivity,
  type ActivityPreferences,
  type Deletion,
  type Report,
} from "./activity-store";

export function ActivityStatus() {
  const { status, apply, busy, error, refresh } = useActivity();
  const [consent, setConsent] = useState(false);
  if (!status)
    return error ? (
      <DataError error={error} retry={() => void refresh()} />
    ) : (
      <p role="status">Opening PC Activity…</p>
    );
  return (
    <div className="activity-status">
      <p className="activity-indicator">
        <Monitor size={16} aria-hidden="true" /> {modeLabel[status.mode]}
      </p>
      {status.mode === "tracking" && (
        <>
          <p>
            {status.idle
              ? "Idle"
              : (status.currentApp ??
                "Waiting for an available application")}{" "}
            · {duration(status.activeMs)} continuously active
          </p>
          <div className="form-actions activity-actions">
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => void apply({ type: "pause" })}
            >
              <Pause size={16} /> Pause
            </button>
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => void apply({ type: "stop" })}
            >
              <Square size={16} /> Stop
            </button>
          </div>
        </>
      )}
      {status.mode === "paused" && (
        <div className="form-actions activity-actions">
          <button
            className="button primary"
            disabled={busy}
            onClick={() => void apply({ type: "resume" })}
          >
            <Play size={16} /> Resume
          </button>
          <button
            className="button secondary"
            disabled={busy}
            onClick={() => void apply({ type: "stop" })}
          >
            <Square size={16} /> Stop
          </button>
        </div>
      )}
      {status.mode === "off" && (
        <div className="form-stack">
          <p className="muted">
            Measure local computer use with foreground executable names, active
            and idle intervals, and their start and end times. Categories are
            optional. Records stay in SQLite on this Windows device.
          </p>
          <p className="muted">
            Retention is{" "}
            {status.preferences.retention
              ? `${status.preferences.retention} days`
              : "until manual deletion"}
            . Pause or stop collection here or in the system tray. Use Privacy
            &amp; Controls to delete records or withdraw consent.
          </p>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={consent}
              onChange={(event) => setConsent(event.target.checked)}
            />{" "}
            I agree to local PC Activity tracking
          </label>
          <div>
            <button
              className="button primary"
              disabled={!consent || busy}
              onClick={async () => {
                if (await apply({ type: "enable", confirmed: consent }))
                  setConsent(false);
              }}
            >
              <Play size={16} /> Enable tracking
            </button>
          </div>
        </div>
      )}
      {error && <DataError error={error} />}
    </div>
  );
}

export function ActivitySettingsCard() {
  if (!windowsActivity) return null;
  return (
    <section className="surface settings-card">
      <h2>
        <ShieldCheck size={19} aria-hidden="true" /> PC Activity privacy
      </h2>
      <ActivityStatus />
      <Link className="text-link" to="/activity?tab=privacy">
        Manage retention, exclusions and history
      </Link>
    </section>
  );
}

function PreferencesForm({ initial }: { initial: ActivityPreferences }) {
  const apply = useActivity((state) => state.apply);
  const busy = useActivity((state) => state.busy);
  const error = useActivity((state) => state.error);
  const [draft, setDraft] = useState(initial);
  const [saved, setSaved] = useState(false);
  const [confirmRetention, setConfirmRetention] = useState(false);
  function update(patch: Partial<ActivityPreferences>) {
    setSaved(false);
    setDraft({ ...draft, ...patch });
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (
      draft.retention > 0 &&
      (initial.retention === 0 || draft.retention < initial.retention)
    ) {
      setConfirmRetention(true);
    } else {
      void save();
    }
  }
  async function save() {
    if (await apply({ type: "settings", preferences: draft })) {
      setSaved(true);
      setConfirmRetention(false);
    }
  }
  return (
    <form className="surface form-stack" onSubmit={submit}>
      <h2>Tracking preferences</h2>
      <div className="activity-fields">
        <label>
          Idle after
          <select
            value={draft.idleSeconds}
            onChange={(event) =>
              update({ idleSeconds: Number(event.target.value) })
            }
          >
            {[30, 60, 120, 300, 600, 900, 1800].map((seconds) => (
              <option key={seconds} value={seconds}>
                {seconds < 60 ? "30 seconds" : `${seconds / 60} minutes`}
              </option>
            ))}
          </select>
        </label>
        <label>
          Keep history
          <select
            value={draft.retention}
            onChange={(event) =>
              update({ retention: Number(event.target.value) })
            }
          >
            {[7, 30, 90, 365, 0].map((days) => (
              <option key={days} value={days}>
                {days ? `${days} days` : "Until I delete it"}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="muted">
        Saving a shorter retention period immediately removes older activity and
        screen-break history.
      </p>
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={draft.showSummary}
          onChange={(event) => update({ showSummary: event.target.checked })}
        />{" "}
        Show today’s Windows activity in My Universe, Star Garden and My Journey
      </label>
      <h2 id="screen-breaks">Screen breaks</h2>
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={draft.breakEnabled}
          onChange={(event) => update({ breakEnabled: event.target.checked })}
        />{" "}
        Remind me when I’ve been continuously active
      </label>
      {draft.breakEnabled && (
        <>
          <div className="activity-fields">
            <label>
              Active minutes{" "}
              <input
                type="number"
                min={15}
                max={240}
                required
                value={draft.breakMinutes || ""}
                onChange={(event) =>
                  update({ breakMinutes: Number(event.target.value) })
                }
              />
            </label>
            <label>
              From{" "}
              <input
                type="time"
                required
                value={inputTime(draft.breakStart)}
                onChange={(event) =>
                  update({ breakStart: parseTime(event.target.value) })
                }
              />
            </label>
            <label>
              Until{" "}
              <input
                type="time"
                required
                value={inputTime(draft.breakEnd)}
                onChange={(event) =>
                  update({ breakEnd: parseTime(event.target.value) })
                }
              />
            </label>
          </div>
          <label>
            Reminder message{" "}
            <input
              required
              maxLength={300}
              value={draft.breakMessage}
              onChange={(event) => update({ breakMessage: event.target.value })}
            />
          </label>
          <p className="muted">
            Matching From and Until times allow breaks all day. Idle and
            unavailable time reset the count. Notification preferences and quiet
            hours apply. Use{" "}
            <Link className="text-link" to="/reminders">
              Reminder Center
            </Link>{" "}
            to snooze, dismiss, or complete a break.
          </p>
        </>
      )}
      <div className="form-actions activity-actions">
        <button className="button primary" disabled={busy}>
          Save activity preferences
        </button>
        <span role="status">{saved ? "Preferences saved" : ""}</span>
      </div>
      {confirmRetention && (
        <Dialog
          title="Shorten activity retention?"
          description={`Records older than ${draft.retention} days will be deleted when you save.`}
          busy={busy}
          onClose={() => setConfirmRetention(false)}
        >
          {error && <DataError error={error} />}
          <div className="form-actions activity-actions">
            <button
              type="button"
              className="button secondary"
              data-initial-focus
              disabled={busy}
              onClick={() => setConfirmRetention(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="button danger"
              disabled={busy}
              onClick={() => void save()}
            >
              Save and delete older records
            </button>
          </div>
        </Dialog>
      )}
    </form>
  );
}

export function ActivityPrivacy({ report }: { report: Report | null }) {
  const { status, apply, busy, error } = useActivity();
  const [identity, setIdentity] = useState("");
  const [removeIdentifiable, setRemoveIdentifiable] = useState(false);
  const [removeApp, setRemoveApp] = useState("");
  const today = dateInput(new Date());
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [confirmation, setConfirmation] = useState<{
    label: string;
    selection?: Deletion;
    action?: "revoke" | "exclude";
  } | null>(null);
  const selected = deletionRange(from, to);
  function deleteRange(start: string, end: string, label: string) {
    const range = deletionRange(start, end);
    if (range)
      setConfirmation({
        label,
        selection: { type: "range", start: range.start, end: range.end },
      });
  }
  async function exclude(deleteHistory: boolean) {
    if (await apply({ type: "exclude", identity, deleteHistory })) {
      setIdentity("");
      setRemoveIdentifiable(false);
      setConfirmation(null);
    }
  }
  return (
    <div className="form-stack">
      <section className="surface form-stack">
        <h2>Consent &amp; controls</h2>
        <ActivityStatus />
        {status?.consentAt && (
          <div>
            <button
              className="button secondary"
              disabled={busy}
              onClick={() =>
                setConfirmation({
                  label: "Withdraw consent and stop collection",
                  action: "revoke",
                })
              }
            >
              Withdraw tracking consent
            </button>
          </div>
        )}
      </section>
      {status && <PreferencesForm initial={status.preferences} />}
      <section className="surface form-stack">
        <h2>Application exclusions</h2>
        <p className="muted">
          Excluded active time is omitted entirely. Use the executable name,
          such as example.exe. Deleting past usage removes the name from
          reports. The exclusion name stays here so TA-DA can enforce it.
        </p>
        <form
          className="form-stack"
          onSubmit={(event) => {
            event.preventDefault();
            if (removeIdentifiable)
              setConfirmation({
                label: `Exclude ${identity} and delete its saved activity`,
                action: "exclude",
              });
            else void exclude(false);
          }}
        >
          <label>
            Executable name
            <input
              list="activity-known-apps"
              required
              maxLength={255}
              value={identity}
              onChange={(event) => setIdentity(event.target.value)}
            />
          </label>
          <datalist id="activity-known-apps">
            {report?.applications.map((app) => (
              <option key={app.id} value={app.identity}>
                {app.name}
              </option>
            ))}
          </datalist>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={removeIdentifiable}
              onChange={(event) => setRemoveIdentifiable(event.target.checked)}
            />{" "}
            Also delete saved activity for this application
          </label>
          <div>
            <button className="button secondary" disabled={busy}>
              Add exclusion
            </button>
          </div>
        </form>
        {!!report?.exclusions.length && (
          <ul className="activity-list">
            {report.exclusions.map((name) => (
              <li key={name}>
                <span>{name}</span>
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() =>
                    void apply({ type: "include", identity: name })
                  }
                >
                  Remove<span className="sr-only"> {name} exclusion</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="surface form-stack">
        <h2>Delete activity history</h2>
        <div className="activity-actions">
          <button
            className="button secondary"
            disabled={busy}
            onClick={() => deleteRange(today, today, "Delete today’s activity")}
          >
            Delete today
          </button>
          <button
            className="button secondary"
            disabled={busy}
            onClick={() =>
              setConfirmation({
                label: "Delete all PC Activity and screen-break history",
                selection: { type: "all" },
              })
            }
          >
            Delete all history
          </button>
        </div>
        <div className="activity-fields">
          <label>
            Delete from{" "}
            <input
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
            />
          </label>
          <label>
            Delete through{" "}
            <input
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
            />
          </label>
          <button
            className="button secondary"
            disabled={busy || !selected}
            onClick={() =>
              deleteRange(
                from,
                to,
                `Delete activity from ${from} through ${to}`,
              )
            }
          >
            Delete date range
          </button>
        </div>
        <div className="activity-fields">
          <label>
            Delete by application{" "}
            <select
              value={removeApp}
              onChange={(event) => setRemoveApp(event.target.value)}
            >
              <option value="">Choose an application</option>
              {report?.applications.map((app) => (
                <option key={app.id} value={app.id}>
                  {app.name}
                </option>
              ))}
            </select>
          </label>
          <button
            className="button secondary"
            disabled={busy || !removeApp}
            onClick={() =>
              setConfirmation({
                label: `Delete all saved activity for ${report?.applications.find((app) => app.id === removeApp)?.name ?? "this application"}`,
                selection: { type: "application", id: removeApp },
              })
            }
          >
            Delete application history
          </button>
        </div>
      </section>
      {confirmation && (
        <Dialog
          title={`${confirmation.label}?`}
          description={
            confirmation.action === "revoke"
              ? "Saved history stays available until you delete it or it expires."
              : "Deleted activity cannot be recovered."
          }
          busy={busy}
          onClose={() => setConfirmation(null)}
        >
          {error && <DataError error={error} />}
          <div className="form-actions activity-actions">
            <button
              type="button"
              data-initial-focus
              className="button secondary"
              disabled={busy}
              onClick={() => setConfirmation(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="button danger"
              disabled={busy}
              onClick={async () => {
                if (confirmation.action === "exclude") return exclude(true);
                const action = confirmation.selection
                  ? ({
                      type: "deleteHistory",
                      selection: confirmation.selection,
                      confirmed: true,
                    } as const)
                  : ({ type: "revoke" } as const);
                if (await apply(action)) {
                  setRemoveApp("");
                  setConfirmation(null);
                }
              }}
            >
              Confirm
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
