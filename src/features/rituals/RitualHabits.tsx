import { useState } from "react";
import { ChevronLeft, ChevronRight, Flower2 } from "lucide-react";
import {
  dayPlan,
  habitStats,
  labelDay,
  monthDays,
  neutral,
  shiftDay,
  weekDays,
  weekdayNames,
  changeMonth,
} from "./calendar";
import { ConfirmRitual, HabitForm, LogForm, ScheduleForm } from "./RitualForms";
import {
  useRituals,
  type Habit,
  type HabitLog,
  type LogStatus,
  type Rituals,
} from "./ritual-service";

export const statuses: Record<LogStatus, string> = {
  complete: "Complete",
  partial: "Partial progress",
  skipped: "Skipped",
  rest: "Rest day",
  rescheduled: "Rescheduled",
};
export const logsFor = (data: Rituals, id: string) =>
  data.logs.filter((log) => log.habitId === id);
const weekdays = (mask: number) =>
  mask === 127
    ? "Every day"
    : weekdayNames
        .filter((_, index) => mask & (1 << index))
        .map((day) => day.slice(0, 3))
        .join(", ");
export function HabitBadge({ habit }: { habit: Habit }) {
  return (
    <span className={`ritual-badge ritual-${habit.color}`} aria-hidden="true">
      {habit.icon || <Flower2 size={18} />}
    </span>
  );
}

export function DailyHabits({ data, add }: { data: Rituals; add: () => void }) {
  const { act, busy, clearError } = useRituals();
  const [editing, setEditing] = useState<Habit | null>(null);
  const [undo, setUndo] = useState<{
    habit: Habit;
    previous?: HabitLog;
    day: string;
  } | null>(null);
  const active = data.habits.filter((habit) => habit.archivedAt === null);
  const planned = active.map((habit) => ({
    habit,
    ...dayPlan(habit, logsFor(data, habit.id), data.today),
  }));
  const today = planned.filter((row) => row.scheduled || row.log);
  const complete = today.filter(
    (row) => row.scheduled && row.log?.status === "complete",
  ).length;
  const due = today.filter((row) => row.scheduled && !neutral(row.log)).length;
  async function quickComplete(habit: Habit, previous?: HabitLog) {
    if (
      await act({
        type: "logHabit",
        id: habit.id,
        day: data.today,
        status: "complete",
        amount: habit.target,
        movedTo: null,
        meditationId: null,
      })
    )
      setUndo({ habit, previous, day: data.today });
  }
  return (
    <section className="surface ritual-panel" aria-label="Today’s rituals">
      <header>
        <div>
          <h2>Today’s rituals</h2>
          <p className="muted">
            {labelDay(data.today, {
              weekday: "long",
              month: "short",
              day: "numeric",
            })}{" "}
            · {complete} of {due} complete
          </p>
        </div>
        <button type="button" className="button primary" onClick={add}>
          New habit
        </button>
      </header>
      {undo && (
        <div className="ritual-undo" role="status">
          Saved {undo.habit.name}.{" "}
          <button
            type="button"
            className="text-link"
            disabled={busy}
            onClick={async () => {
              const previous = undo.previous;
              if (
                await act({
                  type: "logHabit",
                  id: undo.habit.id,
                  day: undo.day,
                  status: previous?.status ?? null,
                  amount: previous?.amount ?? null,
                  movedTo: previous?.movedTo ?? null,
                  meditationId: previous?.meditationId ?? null,
                })
              )
                setUndo(null);
            }}
          >
            Undo
          </button>
        </div>
      )}
      {!today.length && (
        <div className="ritual-empty">
          <Flower2 size={32} />
          <p>
            {active.length
              ? "There are no rituals scheduled for today."
              : "Plant your first habit whenever you’re ready."}
          </p>
        </div>
      )}
      <ul className="ritual-list">
        {today
          .sort(
            (a, b) =>
              Number(a.log?.status === "complete") -
              Number(b.log?.status === "complete"),
          )
          .map(({ habit, log, scheduled }) => {
            const stats = habitStats(
              habit,
              logsFor(data, habit.id),
              data.today,
            );
            return (
              <li key={habit.id} className="ritual-list-row">
                <HabitBadge habit={habit} />
                <div className="ritual-grow">
                  <strong>{habit.name}</strong>
                  <p className="muted">
                    {log ? statuses[log.status] : "Scheduled"}
                    {log?.amount != null
                      ? ` · ${log.amount}${habit.unit ? ` ${habit.unit}` : ""}`
                      : ""}
                    {log?.movedTo ? ` · ${labelDay(log.movedTo)}` : ""}
                    {stats.current > 0
                      ? ` · ${stats.current} scheduled ${stats.current === 1 ? "day" : "days"} in a row`
                      : ""}
                  </p>
                </div>
                <div className="ritual-actions">
                  {scheduled && (!log || log.status === "partial") && (
                    <button
                      className="button secondary"
                      type="button"
                      aria-label={`Complete ${habit.name}`}
                      disabled={busy}
                      onClick={() => void quickComplete(habit, log)}
                    >
                      Complete
                    </button>
                  )}
                  <button
                    className="button secondary"
                    type="button"
                    aria-label={`Log ${habit.name}`}
                    onClick={() => {
                      clearError();
                      setEditing(habit);
                    }}
                  >
                    {log ? "Edit entry" : "Log"}
                  </button>
                </div>
              </li>
            );
          })}
      </ul>
      <div className="ritual-week-summary" aria-label="This week’s completions">
        {weekDays(data.today).map((day, i) => {
          const count = data.logs.filter(
            (log) => log.day === day && log.status === "complete",
          ).length;
          return (
            <div
              key={day}
              aria-label={`${weekdayNames[i]}: ${count} completed`}
            >
              <small>{weekdayNames[i].slice(0, 3)}</small>
              <strong className={count ? "is-lit" : ""}>{count}</strong>
            </div>
          );
        })}
      </div>
      {editing && (
        <LogForm
          habit={editing}
          day={data.today}
          log={logsFor(data, editing.id).find((log) => log.day === data.today)}
          data={data}
          close={() => setEditing(null)}
        />
      )}
    </section>
  );
}

export function Habits({ data }: { data: Rituals }) {
  const { act, busy, clearError } = useRituals();
  const [archive, setArchive] = useState(false);
  const [editor, setEditor] = useState<Habit | "new" | null>(null);
  const [reminder, setReminder] = useState<Habit | null>(null);
  const [remove, setRemove] = useState<Habit | null>(null);
  const entries = data.habits.filter(
    (habit) => (habit.archivedAt !== null) === archive,
  );
  return (
    <section className="surface ritual-panel">
      <header>
        <h2>My habits</h2>
        <div className="ritual-actions">
          <button
            type="button"
            className="button secondary"
            aria-pressed={archive}
            onClick={() => setArchive(!archive)}
          >
            {archive ? "View active" : "View archived"}
          </button>
          <button
            type="button"
            className="button primary"
            onClick={() => {
              clearError();
              setEditor("new");
            }}
          >
            New habit
          </button>
        </div>
      </header>
      {!entries.length && (
        <div className="ritual-empty">
          <Flower2 size={32} />
          <p>
            {archive
              ? "Your archived habits will appear here."
              : "Create a habit or start with an editable idea."}
          </p>
        </div>
      )}
      <ul className="ritual-list">
        {entries.map((habit, index) => {
          const stats = habitStats(habit, logsFor(data, habit.id), data.today);
          return (
            <li className="ritual-entity" key={habit.id}>
              <div className="ritual-list-row">
                <HabitBadge habit={habit} />
                <div className="ritual-grow">
                  <h3>{habit.name}</h3>
                  <p className="muted">
                    {[
                      habit.category,
                      weekdays(habit.weekdays),
                      habit.target && `${habit.target} ${habit.unit}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
              </div>
              {habit.description && <p>{habit.description}</p>}
              <p className="muted">
                Current streak {stats.current} · Longest streak {stats.longest}{" "}
                ·{" "}
                {stats.rate == null
                  ? "No closed days yet"
                  : `${stats.rate}% of scheduled days complete`}
              </p>
              <div className="ritual-actions">
                {!archive && (
                  <>
                    <button
                      className="button secondary"
                      type="button"
                      onClick={() => {
                        clearError();
                        setEditor(habit);
                      }}
                    >
                      Edit
                    </button>
                    <button
                      className="button secondary"
                      type="button"
                      onClick={() => {
                        clearError();
                        setReminder(habit);
                      }}
                    >
                      Reminder
                    </button>
                    <button
                      className="button secondary"
                      type="button"
                      disabled={busy || index === 0}
                      aria-label={`Move ${habit.name} earlier`}
                      onClick={() =>
                        void act({
                          type: "moveHabit",
                          id: habit.id,
                          earlier: true,
                        })
                      }
                    >
                      ↑
                    </button>
                    <button
                      className="button secondary"
                      type="button"
                      disabled={busy || index === entries.length - 1}
                      aria-label={`Move ${habit.name} later`}
                      onClick={() =>
                        void act({
                          type: "moveHabit",
                          id: habit.id,
                          earlier: false,
                        })
                      }
                    >
                      ↓
                    </button>
                  </>
                )}
                <button
                  className="button secondary"
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void act({
                      type: "archive",
                      kind: "habit",
                      id: habit.id,
                      archived: !archive,
                    })
                  }
                >
                  {archive ? "Restore" : "Archive"}
                </button>
                <button
                  className="text-link"
                  type="button"
                  onClick={() => {
                    clearError();
                    setRemove(habit);
                  }}
                >
                  Delete
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {editor && (
        <HabitForm
          habit={editor === "new" ? undefined : editor}
          today={data.today}
          close={() => setEditor(null)}
        />
      )}
      {reminder && (
        <ScheduleForm
          kind="habit"
          id={reminder.id}
          schedule={data.reminders.find(
            (schedule) => schedule.habitId === reminder.id,
          )}
          close={() => setReminder(null)}
        />
      )}
      {remove && (
        <ConfirmRitual
          title={`Delete ${remove.name}?`}
          hint="This removes the habit and its saved progress."
          action={{ type: "delete", kind: "habit", id: remove.id }}
          close={() => setRemove(null)}
        />
      )}
    </section>
  );
}

export function HabitCalendar({ data }: { data: Rituals }) {
  const { act, busy, clearError } = useRituals();
  const [id, setId] = useState(
    data.habits.find((h) => h.archivedAt === null)?.id ?? "",
  );
  const [period, setPeriod] = useState<"week" | "month">("month");
  const [day, setDay] = useState(data.today);
  const [entry, setEntry] = useState<string | null>(null);
  const habit = data.habits.find((habit) => habit.id === id) ?? data.habits[0];
  if (!habit)
    return (
      <section className="surface ritual-panel">
        <h2>Calendar</h2>
        <div className="ritual-empty">
          <Flower2 size={32} />
          <p>Choose a habit after adding it to your garden.</p>
        </div>
      </section>
    );
  const logs = logsFor(data, habit.id);
  const stats = habitStats(habit, logs, data.today);
  const days = period === "month" ? monthDays(day) : weekDays(day);
  const move = (direction: number) =>
    setDay(
      period === "month"
        ? changeMonth(day, direction)
        : shiftDay(day, 7 * direction),
    );
  const selected = dayPlan(habit, logs, day);
  const editable =
    habit.archivedAt === null &&
    (selected.scheduled || selected.rest || selected.log);
  return (
    <section className="surface ritual-panel" aria-label="Habit calendar">
      <header>
        <h2>Calendar</h2>
        <div
          className="ritual-actions"
          role="group"
          aria-label="Calendar period"
        >
          <button
            type="button"
            className="button secondary"
            aria-pressed={period === "week"}
            onClick={() => setPeriod("week")}
          >
            Week
          </button>
          <button
            type="button"
            className="button secondary"
            aria-pressed={period === "month"}
            onClick={() => setPeriod("month")}
          >
            Month
          </button>
        </div>
      </header>
      <label>
        Habit
        <select
          value={habit.id}
          onChange={(event) => setId(event.target.value)}
        >
          {data.habits.map((row) => (
            <option key={row.id} value={row.id}>
              {row.name}
              {row.archivedAt !== null ? " (archived)" : ""}
            </option>
          ))}
        </select>
      </label>
      <div className="ritual-calendar-nav">
        <button
          className="icon-button"
          type="button"
          aria-label={`Previous ${period}`}
          disabled={day <= "1970-01-08"}
          onClick={() => move(-1)}
        >
          <ChevronLeft size={20} />
        </button>
        <strong>
          {period === "month"
            ? labelDay(day, { month: "long", year: "numeric" })
            : `${labelDay(days[0])} – ${labelDay(days[6])}`}
        </strong>
        <button
          className="icon-button"
          type="button"
          aria-label={`Next ${period}`}
          disabled={day >= "9998-12-01"}
          onClick={() => move(1)}
        >
          <ChevronRight size={20} />
        </button>
        <button
          type="button"
          className="text-link"
          onClick={() => setDay(data.today)}
        >
          Today
        </button>
      </div>
      <div className="ritual-calendar-grid">
        {weekdayNames.map((name) => (
          <small key={name}>{name.slice(0, 3)}</small>
        ))}
        {days.map((date) => {
          const plan = dayPlan(habit, logs, date);
          const status = plan.log
            ? statuses[plan.log.status]
            : plan.rest
              ? "Rest day"
              : plan.scheduled
                ? "Scheduled"
                : "Any time";
          return (
            <button
              key={date}
              type="button"
              aria-label={`${labelDay(date)} · ${status}`}
              aria-pressed={date === day}
              data-log-status={
                plan.log?.status ?? (plan.rest ? "rest" : undefined)
              }
              aria-current={date === data.today ? "date" : undefined}
              className={
                plan.log?.status === "complete"
                  ? "ritual-day is-complete"
                  : plan.scheduled || plan.rest
                    ? "ritual-day is-scheduled"
                    : "ritual-day"
              }
              onClick={() => setDay(date)}
            >
              {Number(date.slice(-2))}
              {plan.log?.status === "complete" ? (
                <span aria-hidden="true">✦</span>
              ) : plan.log?.status === "partial" ? (
                <span aria-hidden="true">◐</span>
              ) : plan.log?.status === "rescheduled" ? (
                <span aria-hidden="true">↗</span>
              ) : plan.log?.status === "skipped" ? (
                <span aria-hidden="true">–</span>
              ) : plan.rest ? (
                <span aria-hidden="true">☾</span>
              ) : plan.scheduled ? (
                <span aria-hidden="true">·</span>
              ) : null}
            </button>
          );
        })}
      </div>
      <div className="ritual-list-row">
        <div className="ritual-grow">
          <strong>{labelDay(day)}</strong>
          <p className="muted">
            {selected.log
              ? statuses[selected.log.status]
              : selected.rest
                ? "Rest day"
                : selected.scheduled
                  ? "Scheduled"
                  : "Open day"}
            {selected.log?.movedTo
              ? ` · Moved to ${labelDay(selected.log.movedTo)}`
              : ""}
          </p>
        </div>
        {editable && (
          <button
            className="button secondary"
            type="button"
            onClick={() => {
              clearError();
              setEntry(day);
            }}
          >
            {selected.log ? "Correct entry" : "Add entry"}
          </button>
        )}
        {editable && selected.log && (
          <button
            className="text-link"
            type="button"
            disabled={busy}
            onClick={() =>
              void act({
                type: "logHabit",
                id: habit.id,
                day,
                status: null,
                amount: null,
                movedTo: null,
                meditationId: null,
              })
            }
          >
            Clear entry
          </button>
        )}
      </div>
      <p className="muted">
        Current streak {stats.current} · Longest streak {stats.longest} ·{" "}
        {stats.rate == null
          ? "No closed days yet"
          : `${stats.rate}% of scheduled days complete`}
      </p>
      <details className="ritual-history">
        <summary>Habit history ({logs.length})</summary>
        <ul className="ritual-list">
          {logs.map((log) => (
            <li key={log.day}>
              <button
                type="button"
                className="text-link"
                onClick={() => setDay(log.day)}
              >
                {labelDay(log.day)}
              </button>{" "}
              · {statuses[log.status]}{" "}
              {log.amount != null ? `${log.amount} ${habit.unit}` : ""}
            </li>
          ))}
        </ul>
      </details>
      {entry && (
        <LogForm
          key={entry}
          habit={habit}
          log={logs.find((log) => log.day === entry)}
          day={entry}
          data={data}
          close={() => setEntry(null)}
        />
      )}
    </section>
  );
}
