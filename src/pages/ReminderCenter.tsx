import { connectedDaily } from "../features/workspace/daily-life";
import { useEffect, useState } from "react";
import {
  Check,
  Bell,
  Clock3,
  History as HistoryIcon,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { DataError, EmptyState } from "../components/State";
import { IllustratedHeading } from "../components/IllustratedHeading";
import { Sticker } from "../components/Sticker";
import { Dialog } from "../components/ui/dialog";
import { Link, useSearchParams } from "react-router";
import { statusLabels } from "../features/reminders/NotificationSettings";
import { webWorkspace } from "../services/web-workspace";
import { windowsActivity } from "../features/activity/activity-store";
import {
  ReminderEditor,
  kinds,
  weekdays,
} from "../features/reminders/ReminderEditor";
import {
  displayReminderTime,
  inputTime,
  useReminders,
  type HistoryStatus,
  type Reminder,
} from "../features/reminders/reminder-store";
import "../styles/reminders.css";

const icons = {
  custom: "letter",
  water: "watering-can",
  reading: "moon-book",
  meditation: "sleepy-moon",
  hobby: "blush-blossom",
} as const;
const labels: Record<HistoryStatus, string> = {
  queued: webWorkspace ? "In-app reminder" : "Waiting to notify",
  snoozed: "Snoozed",
  claimed: "Delivery unconfirmed",
  sent: "Sent to Windows",
  missed: "Missed",
  muted: "Muted in TA-DA",
  failed: "Windows delivery failed",
  dismissed: "Dismissed",
  completed: "Completed",
};

function cadence(item: Reminder) {
  if (item.repeat === "once") return "One time";
  if (item.repeat === "daily") return `Daily · ${inputTime(item.localMinute)}`;
  return `${weekdays.filter((_, index) => item.weekdays & (1 << index)).join(", ")} · ${inputTime(item.localMinute)}`;
}

export function ReminderCenter() {
  const { data, desktop, busy, error, refresh, save } = useReminders();
  const shared = webWorkspace || connectedDaily();
  const [params, setParams] = useSearchParams();
  const [view, setView] = useState<"all" | "scheduled" | "completed">("all");
  const [editor, setEditor] = useState<{ item: Reminder | null } | null>(null);
  const [deleting, setDeleting] = useState<Reminder | null>(null);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    if (!data || params.get("new") !== "1") return;
    setEditor({ item: null });
    const next = new URLSearchParams(params);
    next.delete("new");
    setParams(next, { replace: true });
  }, [data, params, setParams]);
  const visible = data?.reminders.filter(
    (item) =>
      view === "all" ||
      (view === "completed" ? item.completedAt !== null : item.nextAt !== null),
  );
  return (
    <>
      <IllustratedHeading
        title="Reminder Center"
        description="Gentle reminders for the things you want to make time for."
        tone="post"
        art={["love-letter", "lantern"]}
      >
        <button
          type="button"
          className="button primary"
          data-dialog-return
          disabled={!data || busy}
          onClick={() => setEditor({ item: null })}
        >
          <Plus size={18} /> New reminder
        </button>
      </IllustratedHeading>
      {error && !editor && !deleting && (
        <DataError error={error} retry={() => void refresh()} />
      )}
      {windowsActivity && (
        <section className="surface reminder-section">
          <h2>Screen-break reminders</h2>
          <p className="muted">
            Set an optional reminder based on continuous activity on this
            Windows PC.
          </p>
          <Link className="text-link" to="/activity?tab=privacy">
            Configure screen breaks
          </Link>
        </section>
      )}
      {!data && !error && (
        <p className="surface loading" role="status">
          Opening your reminders…
        </p>
      )}
      {data && (
        <>
          <section
            className="surface reminder-delivery"
            aria-label="Reminder delivery"
          >
            <div>
              <Bell size={19} aria-hidden="true" />
              <div>
                <h2>Notification delivery</h2>
                <p className="muted">
                  {shared
                    ? "Shared schedules and dismissals are workspace-wide. Due reminders appear here after refresh. Connected Windows does not deliver shared native toasts; closed PWAs have no guaranteed delivery. Notification permissions stay device-local."
                    : desktop
                      ? `${statusLabels[desktop.permission]} Windows notifications follow system notification and Focus Assist settings while TA-DA is running.`
                      : "Windows notification status unavailable."}
                </p>
                {!data.settings.enabled && (
                  <p className="muted">Reminders are muted in TA-DA.</p>
                )}
              </div>
            </div>
            <div>
              <Clock3 size={19} aria-hidden="true" />
              <div>
                <h2>Quiet hours</h2>
                <p className="muted">
                  {data.settings.quietEnabled
                    ? `${inputTime(data.settings.quietStart)}–${inputTime(data.settings.quietEnd)}`
                    : "Off"}
                </p>
                <Link
                  className="text-link"
                  to="/settings?section=notifications"
                >
                  Notification settings
                </Link>
              </div>
            </div>
          </section>
          <section
            className="surface reminder-section reminder-inbox"
            aria-labelledby="reminder-schedules"
          >
            <div className="card-heading">
              <div>
                <h2 id="reminder-schedules">
                  <Sparkles size={19} /> Your reminders
                </h2>
                <p>
                  {shared
                    ? `Schedules and quiet hours follow the shared server’s local time (current UTC offset ${data.scheduleTimezone ?? "unavailable"}). Saved wall-clock schedules are not converted to this device’s time zone.`
                    : "Schedules follow the computer’s local time."}
                </p>
              </div>
            </div>
            <div
              className="task-views reminder-views"
              role="group"
              aria-label="Reminder views"
            >
              {(
                [
                  ["all", "All reminders"],
                  ["scheduled", "Scheduled"],
                  ["completed", "Completed"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={view === id}
                  onClick={() => setView(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            {visible?.length ? (
              <ul className="reminder-list">
                {visible.map((item) => (
                  <li key={item.id} data-reminder-kind={item.kind}>
                    <span className="tile-icon">
                      <Sticker name={icons[item.kind]} size={34} />
                    </span>
                    <div className="reminder-copy">
                      <h3>{item.title}</h3>
                      {item.description && <p>{item.description}</p>}
                      <p>
                        {kinds[item.kind]} · {cadence(item)}
                      </p>
                      <small className="reminder-next">
                        {item.completedAt !== null ? (
                          "Completed or disabled"
                        ) : item.nextAt !== null ? (
                          <time dateTime={new Date(item.nextAt).toISOString()}>
                            <Clock3 size={14} aria-hidden="true" />{" "}
                            {displayReminderTime(item.nextAt)}
                          </time>
                        ) : (
                          "See history for this reminder"
                        )}
                      </small>
                    </div>
                    <div className="reminder-actions">
                      {(item.nextAt !== null ||
                        (item.repeat === "once" &&
                          item.completedAt === null)) && (
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={`Complete ${item.title}`}
                          title="Complete next occurrence"
                          disabled={busy}
                          onClick={() =>
                            void save({ type: "completeNext", id: item.id })
                          }
                        >
                          <Check size={18} />
                        </button>
                      )}
                      {item.managedByPlanner ? (
                        <Link className="text-link" to="/plan">
                          My 30-Day Plan
                        </Link>
                      ) : item.managedByRituals ? (
                        <Link className="text-link" to="/habits">
                          Tiny Rituals
                        </Link>
                      ) : (
                        <>
                          {(item.repeat !== "once" ||
                            item.completedAt === null) && (
                            <button
                              type="button"
                              className="button secondary"
                              disabled={busy}
                              onClick={() =>
                                void save({
                                  type: "toggle",
                                  id: item.id,
                                  enabled: item.nextAt === null,
                                })
                              }
                            >
                              {item.nextAt === null ? "Enable" : "Disable"}
                            </button>
                          )}
                          <button
                            type="button"
                            className="icon-button"
                            aria-label={`Edit ${item.title}`}
                            disabled={busy}
                            onClick={() => setEditor({ item })}
                          >
                            <Pencil size={17} />
                          </button>
                          <button
                            type="button"
                            className="icon-button"
                            aria-label={`Delete ${item.title}`}
                            disabled={busy}
                            onClick={() => setDeleting(item)}
                          >
                            <Trash2 size={17} />
                          </button>
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                art="letter"
                title={
                  view === "all"
                    ? "No reminders yet"
                    : view === "scheduled"
                      ? "Nothing scheduled"
                      : "No completed reminders"
                }
              >
                {view === "all"
                  ? "Add a one-time reminder or choose a time for a recurring routine."
                  : "Choose All reminders to see every saved schedule."}
              </EmptyState>
            )}
          </section>
          <section
            className="surface reminder-section"
            aria-labelledby="reminder-history"
          >
            <div className="card-heading">
              <div>
                <h2 id="reminder-history">
                  <HistoryIcon size={19} /> Recent history
                </h2>
                <p>Scheduled occurrences and how they were handled</p>
              </div>
            </div>
            {data.history.length ? (
              <ul className="reminder-list reminder-history">
                {data.history.map((entry) => (
                  <li key={entry.id}>
                    <div className="reminder-copy">
                      <h3>{entry.title}</h3>
                      <p>{displayReminderTime(entry.scheduledAt)}</p>
                      {entry.status === "snoozed" && (
                        <small>
                          Try again at {displayReminderTime(entry.deliverAt)}
                        </small>
                      )}
                    </div>
                    <span
                      className="reminder-status"
                      data-status={entry.status}
                    >
                      {shared && entry.status === "queued"
                        ? "In-app reminder"
                        : labels[entry.status]}
                    </span>
                    {entry.status !== "completed" && (
                      <div className="reminder-actions">
                        {entry.status !== "dismissed" && (
                          <>
                            <button
                              type="button"
                              className="button secondary"
                              disabled={busy}
                              onClick={() =>
                                void save({
                                  type: "respond",
                                  id: entry.id,
                                  response: "snooze",
                                })
                              }
                            >
                              Snooze {data.settings.snoozeMinutes ?? 10} min
                            </button>
                            <button
                              type="button"
                              className="button secondary"
                              disabled={busy}
                              onClick={() =>
                                void save({
                                  type: "respond",
                                  id: entry.id,
                                  response: "dismiss",
                                })
                              }
                            >
                              Dismiss
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          className="button secondary"
                          disabled={busy}
                          onClick={() =>
                            void save({
                              type: "respond",
                              id: entry.id,
                              response: "complete",
                            })
                          }
                        >
                          Complete
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState art="lantern" title="Your history starts here">
                Finished, snoozed, and missed reminders will appear here.
              </EmptyState>
            )}
          </section>
        </>
      )}
      {editor && (
        <ReminderEditor
          key={editor.item?.id ?? "new"}
          item={editor.item}
          onClose={() => setEditor(null)}
        />
      )}
      {deleting && (
        <Dialog
          title="Delete this reminder?"
          description={`“${deleting.title}” and its reminder history will be removed.`}
          onClose={() => setDeleting(null)}
          busy={busy}
        >
          {error && <DataError error={error} />}
          <div className="form-actions">
            <button
              type="button"
              className="button secondary"
              data-initial-focus
              disabled={busy}
              onClick={() => setDeleting(null)}
            >
              Cancel
            </button>
            <button
              className="button danger"
              disabled={busy}
              onClick={async () => {
                if (await save({ type: "delete", id: deleting.id }))
                  setDeleting(null);
              }}
            >
              Delete reminder
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
