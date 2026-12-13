import { useEffect, useRef, useState } from "react";
import { Bell, Settings2 } from "lucide-react";
import { Link } from "react-router";
import { webWorkspace } from "../../services/web-workspace";
import { connectedDaily } from "../workspace/daily-life";
import {
  displayReminderTime,
  inputTime,
  parseTime,
  useReminders,
} from "../reminders/reminder-store";
import type {
  MeditationSnapshot,
  MeditationPreferences,
} from "./meditation-service";
import { useMeditation } from "./meditation-store";

export function DailyMeditationReminder({
  reminder,
}: {
  reminder: MeditationSnapshot["reminder"];
}) {
  const shared = webWorkspace || connectedDaily();
  const [draft, setDraft] = useState<{ enabled: boolean; time: string } | null>(
    null,
  );
  const { data, busy: remindersBusy, save, error, refresh } = useReminders();
  const saved = shared ? (data?.meditationReminder ?? reminder) : reminder;
  const enabled = draft?.enabled ?? saved.id !== null;
  const time = draft?.time ?? inputTime(saved.minute);
  const [status, setStatus] = useState("");
  const busy = useMeditation((state) => state.busy);
  const sync = useMeditation((state) => state.sync);
  const write = useRef<{ revision?: string; requestId: string } | null>(null);
  useEffect(() => {
    if (shared) void refresh();
  }, [shared, refresh]);
  const snoozeMinutes = data?.settings.snoozeMinutes ?? 10;
  const linked = data?.reminders.find((item) => item.id === saved.id);
  const nextAt = data ? linked?.nextAt : saved.nextAt;
  const due = data?.history.find(
    (item) =>
      item.reminderId === saved.id &&
      (item.status === "queued" ||
        item.status === "claimed" ||
        item.status === "sent" ||
        item.status === "failed"),
  );

  return (
    <section
      className="surface moon-card"
      aria-labelledby="moon-reminder-title"
    >
      <div className="moon-card-header">
        <h2 id="moon-reminder-title">
          <Bell size={18} aria-hidden="true" /> Daily reminder
        </h2>
        <p>
          Scheduled in local time through Reminder Center and subject to its
          quiet hours.
        </p>
      </div>
      <form
        className="moon-settings-form"
        onSubmit={async (event) => {
          event.preventDefault();
          const savedOk = shared
            ? await save(
                {
                  type: "meditationReminder",
                  enabled,
                  minute: parseTime(time),
                },
                (write.current ??= {
                  revision: data?.revision,
                  requestId: crypto.randomUUID(),
                }),
              )
            : await sync({
                type: "reminder",
                enabled,
                minute: parseTime(time),
              });
          if (savedOk) {
            if (shared) {
              write.current = {
                revision: useReminders.getState().data?.revision,
                requestId: crypto.randomUUID(),
              };
              void refresh();
            }
            setDraft((current) => (current === draft ? null : current));
            setStatus(
              enabled ? "Daily reminder saved." : "Daily reminder disabled.",
            );
          }
        }}
      >
        <label className="moon-check">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) => {
              if (shared) write.current = null;
              setDraft({ enabled: event.target.checked, time });
              setStatus("");
            }}
          />{" "}
          Enable daily meditation reminder
        </label>
        <label className="moon-field">
          Preferred reminder time
          <input
            type="time"
            required
            value={time}
            disabled={busy || remindersBusy || (shared && !data)}
            onChange={(event) => {
              if (shared) write.current = null;
              setDraft({ enabled, time: event.target.value });
              setStatus("");
            }}
          />
        </label>
        <div className="moon-actions">
          <button
            className="button secondary"
            type="submit"
            disabled={busy || remindersBusy || (shared && !data)}
          >
            Save reminder
          </button>
          <Link className="text-link" to="/reminders">
            Open Reminder Center
          </Link>
        </div>
        <p className="muted" role="status">
          {status ||
            (nextAt != null
              ? `Next scheduled for ${displayReminderTime(nextAt)}`
              : "")}
        </p>
      </form>
      {error && shared && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      {due && (
        <button
          type="button"
          className="text-link"
          disabled={remindersBusy}
          onClick={async () => {
            if (await save({ type: "respond", id: due.id, response: "snooze" }))
              setStatus(`Reminder snoozed for ${snoozeMinutes} minutes.`);
          }}
        >
          Snooze current reminder {snoozeMinutes} min
        </button>
      )}
      {due && error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

export function MeditationSettings({
  preferences,
}: {
  preferences: MeditationPreferences;
}) {
  const [minutes, setMinutes] = useState(String(preferences.defaultMinutes));
  const [breathSeconds, setBreathSeconds] = useState(preferences.breathSeconds);
  const [animate, setAnimate] = useState(preferences.animate);
  const [celebrate, setCelebrate] = useState(preferences.celebrate);
  const [saved, setSaved] = useState(false);
  const busy = useMeditation((state) => state.busy);
  const sync = useMeditation((state) => state.sync);
  return (
    <section
      className="surface moon-card"
      aria-labelledby="moon-settings-title"
    >
      <div className="moon-card-header">
        <h2 id="moon-settings-title">
          <Settings2 size={18} aria-hidden="true" /> Meditation settings
        </h2>
      </div>
      <form
        className="moon-settings-form"
        onChange={() => setSaved(false)}
        onSubmit={async (event) => {
          event.preventDefault();
          if (
            await sync({
              type: "preferences",
              input: {
                ...preferences,
                defaultMinutes: Number(minutes),
                breathSeconds,
                animate,
                celebrate,
              },
            })
          )
            setSaved(true);
        }}
      >
        <label className="moon-field">
          Default duration (minutes)
          <input
            type="number"
            min="1"
            max="180"
            step="1"
            required
            value={minutes}
            onChange={(event) => setMinutes(event.target.value)}
          />
        </label>
        <label className="moon-field">
          Seconds per breath phase
          <input
            type="number"
            min={3}
            max={10}
            step={1}
            required
            value={breathSeconds || ""}
            onChange={(event) => setBreathSeconds(Number(event.target.value))}
          />
        </label>
        <label className="moon-check">
          <input
            type="checkbox"
            checked={animate}
            onChange={(event) => setAnimate(event.target.checked)}
          />{" "}
          Animate the orb and scenery
        </label>
        <label className="moon-check">
          <input
            type="checkbox"
            checked={celebrate}
            onChange={(event) => setCelebrate(event.target.checked)}
          />{" "}
          Celebrate completed sessions
        </label>
        <p className="muted">
          Animation also follows system preferences and{" "}
          <Link to="/settings" className="text-link">
            TA-DA’s motion setting
          </Link>
          .
        </p>
        <div className="moon-actions">
          <button className="button secondary" type="submit" disabled={busy}>
            Save meditation settings
          </button>
          <span className="muted" role="status">
            {saved ? "Meditation settings saved." : ""}
          </span>
        </div>
      </form>
    </section>
  );
}
