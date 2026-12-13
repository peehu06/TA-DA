import { useEffect, useState } from "react";
import { Monitor, Power, Minimize2, Maximize2 } from "lucide-react";
import { DataError } from "../../components/State";
import { windowsActivity } from "../activity/activity-store";
import { useReminders } from "../reminders/reminder-store";
import { useDesktopWindow, type Behavior } from "./desktop-window";

const labels: Record<keyof Behavior, string> = {
  closeToTray: "Close to the tray",
  minimizeToTray: "Minimize to the tray",
  startInTray: "Start with the window hidden",
  rememberSize: "Remember window size",
  rememberPosition: "Remember window position",
};

export function DesktopBehavior() {
  const { snapshot, change, busy, error } = useDesktopWindow();
  const {
    desktop,
    desktopAction,
    busy: settingLogin,
    error: loginError,
  } = useReminders();
  const [draft, setDraft] = useState<Behavior | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (windowsActivity && !snapshot) void change();
  }, [change, snapshot]);
  const options = draft ?? snapshot?.options;
  return (
    <section className="surface form-stack" id="settings-desktop">
      <h2>
        <Monitor size={20} aria-hidden="true" /> Desktop behavior
      </h2>
      {windowsActivity ? (
        <>
          <p className="muted">
            While TA-DA is in the tray, Windows reminders and any current
            activity tracking continue. Quitting stops native reminders and
            tracking. Saved timers reconcile when TA-DA opens again.
          </p>
          {error && <DataError error={error} retry={() => void change()} />}
          {loginError && <DataError error={loginError} />}
          {options && (
            <form
              className="form-stack"
              onSubmit={async (event) => {
                event.preventDefault();
                setSaved(await change({ type: "save", options }));
              }}
            >
              <div className="studio-fields">
                {(Object.keys(labels) as (keyof Behavior)[]).map((key) => (
                  <label className="checkbox-label" key={key}>
                    <input
                      type="checkbox"
                      checked={options[key]}
                      disabled={
                        busy ||
                        (!snapshot?.trayAvailable &&
                          [
                            "closeToTray",
                            "minimizeToTray",
                            "startInTray",
                          ].includes(key))
                      }
                      onChange={(event) => {
                        setDraft({ ...options, [key]: event.target.checked });
                        setSaved(false);
                      }}
                    />
                    {labels[key]}
                  </label>
                ))}
              </div>
              <div className="form-actions">
                <span role="status">
                  {saved ? "Desktop behavior saved." : ""}
                </span>
                <button className="button primary" disabled={busy}>
                  Save desktop behavior
                </button>
              </div>
            </form>
          )}
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={desktop?.launchAtLogin === true}
              disabled={
                settingLogin ||
                desktop?.launchAtLogin == null ||
                !desktop.trayAvailable
              }
              onChange={(event) => {
                void desktopAction({
                  type: "launchAtLogin",
                  enabled: event.target.checked,
                });
              }}
            />{" "}
            Launch TA-DA in the tray at login
          </label>
          <div>
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => void change({ type: "quit" })}
            >
              <Power size={16} /> Quit TA-DA
            </button>
          </div>
        </>
      ) : (
        <p className="muted">
          Tray controls, launch at login, window placement and compact Star
          Garden are available in the Windows desktop app.
        </p>
      )}
    </section>
  );
}

export function CompactFocusControl() {
  const { snapshot, change, error, busy } = useDesktopWindow();
  useEffect(() => {
    if (windowsActivity && !snapshot) void change();
  }, [change, snapshot]);
  if (!windowsActivity) return null;
  return (
    <div className="studio-nav">
      <button
        className="button secondary"
        disabled={!snapshot || busy}
        onClick={() =>
          void change({ type: "compact", enabled: !snapshot?.compact })
        }
      >
        {snapshot?.compact ? (
          <>
            <Maximize2 size={16} /> Restore full window
          </>
        ) : (
          <>
            <Minimize2 size={16} /> Compact window
          </>
        )}
      </button>
      {error && <DataError error={error} />}
    </div>
  );
}
