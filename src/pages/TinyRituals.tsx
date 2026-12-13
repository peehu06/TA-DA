import { connectedDaily } from "../features/workspace/daily-life";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Bell } from "lucide-react";
import { DataError } from "../components/State";
import { Sticker } from "../components/Sticker";
import { GenieShortcutMenu } from "../features/starmind/GenieShortcutMenu";
import { geniePrompts } from "../features/starmind/genie-prompts";
import {
  displayReminderTime,
  useReminders,
} from "../features/reminders/reminder-store";
import { webWorkspace } from "../services/web-workspace";
import { HabitForm, ScheduleForm } from "../features/rituals/RitualForms";
import {
  DailyHabits,
  HabitCalendar,
  Habits,
} from "../features/rituals/RitualHabits";
import { RitualGarden } from "../features/rituals/RitualGarden";
import { RitualLibrary } from "../features/rituals/RitualLibrary";
import { useRituals, type Rituals } from "../features/rituals/ritual-service";
import "../styles/rituals.css";
import "../styles/sanctuary.css";

const tabs = [
  "Today",
  "My Habits",
  "Reading Shelf",
  "Hobby Haven",
  "Calendar",
] as const;

function RemindersPanel({ data }: { data: Rituals }) {
  const { act, busy, clearError } = useRituals();
  const prefs = useReminders((s) => s.data?.settings);
  const [configuring, setConfiguring] = useState(false);
  const water = data.reminders.find((schedule) => schedule.water);
  const upcoming = data.reminders
    .filter((schedule) => schedule.nextAt !== null)
    .sort((a, b) => a.nextAt! - b.nextAt!);
  const waterLogs = data.waterLogs.filter((log) => log.day === data.today);
  return (
    <section className="surface ritual-panel" aria-label="Ritual reminders">
      <header>
        <div>
          <h2>
            <Bell size={18} /> Upcoming reminders
          </h2>
          <p className="muted">
            {connectedDaily()
              ? "Shared schedule metadata only. Connected Windows notification delivery is not enabled."
              : webWorkspace
                ? "Check due reminders in Reminder Center."
                : "Windows reminders use your TA-DA notification settings."}
          </p>
        </div>
        <Link className="text-link" to="/reminders">
          Reminder Center
        </Link>
      </header>
      {prefs?.enabled === false && (
        <p className="muted">Notifications are paused in your preferences.</p>
      )}
      {!upcoming.length && (
        <p className="muted">
          Your upcoming ritual reminders will appear here.
        </p>
      )}
      {upcoming.length > 0 && (
        <ul className="ritual-list">
          {upcoming.map((item) => (
            <li key={item.id} className="ritual-list-row">
              <strong className="ritual-grow">{item.title}</strong>
              <small>{displayReminderTime(item.nextAt!)}</small>
            </li>
          ))}
        </ul>
      )}
      <div className="ritual-water">
        <div>
          <h3>
            <Sticker name="watering-can" size={29} /> Water breaks
          </h3>
          <p className="muted">
            {water?.enabled
              ? `Every ${water.intervalMinutes} minutes during your chosen hours.`
              : water
                ? "Reminders paused."
                : "Choose your own reminder interval and hours."}
          </p>
          <p className="muted">
            {waterLogs.length} {waterLogs.length === 1 ? "break" : "breaks"}{" "}
            logged today
          </p>
        </div>
        <div className="ritual-actions">
          <button
            type="button"
            className="button secondary"
            onClick={() => {
              clearError();
              setConfiguring(true);
            }}
          >
            Configure water reminders
          </button>
          {water && (
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() =>
                void act({
                  type: "saveReminder",
                  kind: "water",
                  id: null,
                  input: {
                    enabled: !water.enabled,
                    weekdays: water.weekdays,
                    startMinute: water.startMinute,
                    endMinute: water.endMinute,
                    intervalMinutes: water.intervalMinutes,
                    logCompletion: water.logCompletion,
                  },
                })
              }
            >
              {water.enabled
                ? "Pause water reminders"
                : "Resume water reminders"}
            </button>
          )}
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={() =>
              void act({
                type: "logWater",
                id: crypto.randomUUID(),
                undo: false,
              })
            }
          >
            Log water break
          </button>
          {waterLogs[0] && (
            <button
              type="button"
              className="text-link"
              disabled={busy}
              onClick={() =>
                void act({ type: "logWater", id: waterLogs[0].id, undo: true })
              }
            >
              Undo water log
            </button>
          )}
          <Link className="text-link" to="/settings">
            Notification preferences
          </Link>
        </div>
      </div>
      {configuring && (
        <ScheduleForm
          kind="water"
          schedule={water}
          close={() => setConfiguring(false)}
        />
      )}
    </section>
  );
}

export function TinyRituals() {
  const { data, error, refresh, clearError } = useRituals();
  const [params] = useSearchParams();
  const [tab, setTab] = useState<(typeof tabs)[number]>(
    params.get("tab") === "reading"
      ? "Reading Shelf"
      : params.get("tab") === "hobby"
        ? "Hobby Haven"
        : "Today",
  );
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    void refresh();
    if (!connectedDaily()) void useReminders.getState().refresh();
    if (connectedDaily()) return;
    const interval = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 60_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);
  return (
    <div className="ritual-page">
      <header className="surface ritual-hero">
        <div>
          <h1>Tiny Rituals</h1>
          <p>
            A little garden for the routines, books, and hobbies you want to
            make time for.
          </p>
        </div>
        <div className="ritual-hero-art" aria-hidden="true">
          <Sticker name="lilac-butterfly" size={33} />
          <Sticker name="lavender-sprig" size={87} />
          <Sticker name="rose-mushroom" size={38} />
        </div>
      </header>
      <div className="genie-shortcut-row">
        <GenieShortcutMenu
          area="Tiny Rituals"
          shortcuts={geniePrompts.rituals}
        />
      </div>
      <div className="ritual-tabs" role="group" aria-label="Tiny Rituals views">
        {tabs.map((name) => (
          <button
            className="button secondary"
            key={name}
            type="button"
            aria-pressed={tab === name}
            onClick={() => {
              clearError();
              setTab(name);
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {error && (
        <DataError
          error={error}
          retry={!data ? () => void refresh() : undefined}
        />
      )}
      {!data && !error && (
        <p className="surface loading" role="status">
          Opening Tiny Rituals…
        </p>
      )}
      {data && tab === "Today" && (
        <div className="ritual-today">
          <DailyHabits
            data={data}
            add={() => {
              clearError();
              setAdding(true);
            }}
          />
          <RitualGarden
            count={data.logs.filter((log) => log.status === "complete").length}
          />
          <RemindersPanel data={data} />
        </div>
      )}
      {data && tab === "My Habits" && <Habits data={data} />}
      {data && tab === "Reading Shelf" && (
        <RitualLibrary key="books" kind="book" data={data} />
      )}
      {data && tab === "Hobby Haven" && (
        <RitualLibrary key="hobbies" kind="hobby" data={data} />
      )}
      {data && tab === "Calendar" && <HabitCalendar data={data} />}
      {adding && data && (
        <HabitForm today={data.today} close={() => setAdding(false)} />
      )}
    </div>
  );
}
