import { connectedDaily } from "../workspace/daily-life";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Bell, ExternalLink } from "lucide-react";
import { Link } from "react-router";
import { DataError } from "../../components/State";
import { webWorkspace } from "../../services/web-workspace";
import {
  inputTime,
  parseTime,
  useReminders,
  type DesktopOptions,
  type NotificationSettings as Options,
} from "./reminder-store";

export const statusLabels: Record<DesktopOptions["permission"], string> = {
  checking: "Checking…",
  enabled: "Allowed by Windows",
  "app-disabled": "Turned off for TA-DA",
  "user-disabled": "Turned off in Windows",
  "policy-disabled": "Disabled by Windows policy",
  unavailable: "Unavailable for this build",
  unknown: "Status unavailable",
};

function QuietHours({ initial }: { initial: Options }) {
  const { save, busy } = useReminders();
  const shared = webWorkspace || connectedDaily();
  const write = useRef({
    revision: useReminders.getState().data?.revision,
    requestId: crypto.randomUUID(),
  });
  const [enabled, setEnabled] = useState(initial.enabled);
  const [quiet, setQuiet] = useState(initial.quietEnabled);
  const [start, setStart] = useState(inputTime(initial.quietStart));
  const [end, setEnd] = useState(inputTime(initial.quietEnd));
  const [notice, setNotice] = useState("");
  const [snoozeMinutes, setSnooze] = useState(initial.snoozeMinutes ?? 10);
  const [recoverMissed, setRecover] = useState(initial.recoverMissed ?? true);
  const [sound, setSound] = useState(initial.sound ?? "system");
  const [preview, setPreview] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (quiet && (!start || !end || start === end)) {
      setNotice("Choose different start and end times for quiet hours.");
      return;
    }
    if (
      await save(
        {
          type: "settings",
          input: {
            enabled,
            quietEnabled: quiet,
            quietStart: start ? parseTime(start) : initial.quietStart,
            quietEnd: end ? parseTime(end) : initial.quietEnd,
            snoozeMinutes,
            recoverMissed,
            sound: shared ? undefined : sound,
          },
        },
        write.current,
      )
    ) {
      write.current = {
        revision: useReminders.getState().data?.revision,
        requestId: crypto.randomUUID(),
      };
      setNotice("Notification preferences saved.");
    }
  }
  return (
    <form className="form-stack" onSubmit={(event) => void submit(event)}>
      <fieldset
        className="form-stack"
        disabled={busy}
        onChange={() => setNotice("")}
      >
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) => setEnabled(event.target.checked)}
          />{" "}
          {shared
            ? "Show due reminders in Reminder Center"
            : "Send reminder notifications"}
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={quiet}
            onChange={(event) => setQuiet(event.target.checked)}
          />{" "}
          Use quiet hours
        </label>
        {quiet && (
          <div className="form-grid">
            <label>
              Quiet hours start
              <input
                type="time"
                required
                value={start}
                onChange={(event) => setStart(event.target.value)}
              />
            </label>
            <label>
              Quiet hours end
              <input
                type="time"
                required
                value={end}
                onChange={(event) => setEnd(event.target.value)}
              />
            </label>
          </div>
        )}
        <div className="studio-fields">
          <label>
            Snooze minutes
            <input
              type="number"
              min={1}
              max={60}
              required
              value={snoozeMinutes || ""}
              onChange={(event) => setSnooze(Number(event.target.value))}
            />
          </label>
          {!shared && (
            <label>
              Windows reminder sound
              <select
                value={sound}
                onChange={(event) => {
                  const next = event.target.value;
                  if (
                    next === "system" ||
                    next === "chime" ||
                    next === "silent"
                  )
                    setSound(next);
                }}
              >
                <option value="system">Windows default</option>
                <option value="chime">Windows message chime</option>
                <option value="silent">Silent</option>
              </select>
            </label>
          )}
        </div>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={recoverMissed}
            onChange={(event) => setRecover(event.target.checked)}
          />{" "}
          Catch up on reminders up to 30 minutes late
        </label>
        <p className="muted">
          With catch-up off, reminders get a 90-second delivery window. Older
          reminders appear in history.
        </p>
        <div>
          <button
            type="button"
            className="button secondary"
            aria-expanded={preview}
            onClick={() => setPreview(!preview)}
          >
            {preview ? "Hide preview" : "Preview notification"}
          </button>
        </div>
        {preview && (
          <div className="surface form-stack" role="status">
            <strong>A little reminder</strong>
            <p>Take a moment for something you planned.</p>
            <small>Snooze {snoozeMinutes || 10} min · Dismiss · Complete</small>
          </div>
        )}
        <div className="form-actions">
          <span role="status">{notice}</span>
          <button type="submit" className="button primary">
            Save notification preferences
          </button>
        </div>
      </fieldset>
    </form>
  );
}

export function NotificationSettings({
  showStartup = true,
}: {
  showStartup?: boolean;
}) {
  const { data, desktop, busy, error, refresh, desktopAction } = useReminders();
  const shared = webWorkspace || connectedDaily();
  useEffect(() => {
    void refresh();
  }, [refresh]);
  return (
    <section
      className="surface form-stack"
      aria-labelledby="notification-settings-heading"
    >
      <h2 id="notification-settings-heading">
        <Bell size={19} /> Reminders and notifications
      </h2>
      {error && <DataError error={error} retry={() => void refresh()} />}
      {shared ? (
        <p className="muted">
          Shared due reminders appear in Reminder Center while it is open and
          connected. Connected Windows does not deliver shared native toasts.
          Closed or suspended PWAs have no guaranteed delivery. Quiet hours and
          schedules use the shared server’s time zone; permissions and device
          sounds remain local.
        </p>
      ) : (
        <>
          <div className="notification-windows">
            <div>
              <strong>Windows notifications</strong>
              <p className="muted">
                {desktop
                  ? statusLabels[desktop.permission]
                  : "Status unavailable"}
              </p>
            </div>
            <button
              type="button"
              className="button secondary"
              disabled={!desktop || busy}
              onClick={() => void desktopAction({ type: "windowsSettings" })}
            >
              <ExternalLink size={16} /> Open Windows settings
            </button>
          </div>
          <p className="muted">
            Windows controls banner and sound settings, including Do Not
            Disturb.
          </p>
        </>
      )}
      {data && <QuietHours initial={data.settings} />}
      <div className="studio-nav" aria-label="Reminder schedules">
        <Link className="button secondary" to="/habits">
          Habits, reading and hobbies
        </Link>
        <Link className="button secondary" to="/study">
          Study
        </Link>
        <Link className="button secondary" to="/meditation">
          Meditation
        </Link>
        <Link className="button secondary" to="/plan">
          Planning
        </Link>
        {!shared && (
          <Link className="button secondary" to="/activity?tab=privacy">
            Screen breaks
          </Link>
        )}
      </div>
      {desktop && showStartup && (
        <>
          <label className="checkbox-label">
            <input
              type="checkbox"
              disabled={
                busy || desktop.launchAtLogin === null || !desktop.trayAvailable
              }
              checked={desktop.launchAtLogin === true}
              onChange={(event) =>
                void desktopAction({
                  type: "launchAtLogin",
                  enabled: event.target.checked,
                })
              }
            />{" "}
            Launch TA-DA in the tray at login
          </label>
          <p className="muted">
            {desktop.trayAvailable
              ? "Closing the window keeps reminders running. Choose Quit TA-DA from the tray to exit completely."
              : "The system tray is unavailable in this session."}
          </p>
        </>
      )}
    </section>
  );
}
