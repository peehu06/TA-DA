import { connectedDaily } from "../workspace/daily-life";
import { useMemo, useState } from "react";
import { useUniverse } from "../../stores/universe";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  History,
  Moon,
  Sparkles,
} from "lucide-react";
import { EmptyState } from "../../components/State";
import { durationLabel } from "../focus/focus-time";
import { dayStart } from "../tasks/task-dates";
import { MoodSelect } from "./MeditationTimer";
import {
  moodLabels,
  type MeditationSession,
  type Mood,
} from "./meditation-service";
import { useMeditation } from "./meditation-store";
import { meditationDay, meditationSummary } from "./meditation-time";

function AfterMood({
  session,
  finish,
}: {
  session: MeditationSession;
  finish?: () => void;
}) {
  const [mood, setMood] = useState<Mood | null>(session.moodAfter ?? null);
  const busy = useMeditation((state) => state.busy);
  const sync = useMeditation((state) => state.sync);
  return (
    <form
      className="moon-after-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (await sync({ type: "moodAfter", id: session.id, mood })) finish?.();
      }}
    >
      <MoodSelect label="Mood after (optional)" value={mood} set={setMood} />
      <div className="moon-actions">
        <button
          className="button secondary"
          type="submit"
          disabled={busy || mood === session.moodAfter}
        >
          Save mood
        </button>
        {finish && (
          <button type="button" className="text-link" onClick={finish}>
            Skip
          </button>
        )}
      </div>
    </form>
  );
}

function Calendar({
  days,
  today,
}: {
  days: ReturnType<typeof meditationSummary>["days"];
  today: Date;
}) {
  const todayKey = meditationDay(today);
  const [selected, setSelected] = useState<Date | null>(null);
  const month = selected ?? new Date(today.getFullYear(), today.getMonth(), 1);
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const sunday = useUniverse(
    (state) => state.preferences?.studio?.weekStart === "sunday",
  );
  const offset = (first.getDay() + (sunday ? 0 : 6)) % 7;
  const monthDays = new Date(
    month.getFullYear(),
    month.getMonth() + 1,
    0,
  ).getDate();
  const weeks = Math.ceil((offset + monthDays) / 7);
  const monthTitle = month.toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });
  const weekdayLabels = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(2024, 0, index + (sunday ? 0 : 1));
    return {
      short: day.toLocaleDateString(undefined, { weekday: "short" }),
      long: day.toLocaleDateString(undefined, { weekday: "long" }),
    };
  });
  function move(direction: number) {
    setSelected(new Date(month.getFullYear(), month.getMonth() + direction, 1));
  }

  return (
    <section
      className="surface moon-card moon-calendar"
      aria-labelledby="moon-calendar-title"
    >
      <div className="moon-card-header">
        <h2 id="moon-calendar-title">
          <CalendarDays size={19} aria-hidden="true" /> Monthly calendar
        </h2>
      </div>
      <div className="moon-month-heading">
        <button
          className="icon-button"
          type="button"
          aria-label="Previous month"
          onClick={() => move(-1)}
        >
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
        <strong aria-live="polite">{monthTitle}</strong>
        <button
          className="icon-button"
          type="button"
          aria-label="Next month"
          onClick={() => move(1)}
        >
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </div>
      <table aria-label={`${monthTitle} meditation calendar`}>
        <thead>
          <tr>
            {weekdayLabels.map((label) => (
              <th scope="col" key={label.long}>
                <abbr title={label.long}>{label.short}</abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: weeks }, (_, week) => (
            <tr key={week}>
              {Array.from({ length: 7 }, (_, index) => {
                const number = 7 * week + index - offset + 1;
                if (number < 1 || number > monthDays) return <td key={index} />;
                const day = dayStart(first, number - 1);
                const key = meditationDay(day);
                const entry = days.get(key);
                return (
                  <td
                    key={index}
                    className={`moon-day ${entry ? "has-session" : ""}`}
                    aria-current={key === todayKey ? "date" : undefined}
                  >
                    <time dateTime={key}>{number}</time>
                    {entry && (
                      <span
                        title={`${entry.count} sessions · ${durationLabel(entry.minutes)}`}
                      >
                        <span className="moon-calendar-mark" aria-hidden="true">
                          <Moon size={12} />
                          {entry.count > 1 ? ` ${entry.count}` : ""}
                        </span>
                        <span className="sr-only">
                          {entry.count}{" "}
                          {entry.count === 1 ? "session" : "sessions"},{" "}
                          {durationLabel(entry.minutes)}
                        </span>
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function MeditationHistory({
  sessions,
  completedId,
  today,
}: {
  sessions: MeditationSession[];
  completedId: string | null;
  today: Date;
}) {
  const summary = useMemo(
    () => meditationSummary(sessions, today),
    [sessions, today],
  );
  const [expanded, setExpanded] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const checkIn =
    completedId && completedId !== dismissed
      ? sessions.find((session) => session.id === completedId)
      : undefined;
  const highest = Math.max(1, ...summary.week.map((item) => item.minutes));
  const recent = expanded ? sessions : sessions.slice(0, 5);
  return (
    <>
      {checkIn && !connectedDaily() && (
        <section
          className="surface moon-card moon-check-in"
          aria-labelledby="moon-check-in-title"
        >
          <div className="moon-card-header">
            <h2 id="moon-check-in-title">After your session</h2>
            <p>Your check-in is saved only on this device.</p>
          </div>
          <AfterMood
            key={checkIn.id}
            session={checkIn}
            finish={() => setDismissed(checkIn.id)}
          />
        </section>
      )}
      <div className="moon-grid">
        <section
          className="surface moon-card"
          aria-labelledby="moon-activity-title"
        >
          <div className="moon-card-header">
            <h2 id="moon-activity-title">
              <Sparkles size={18} aria-hidden="true" /> Meditation activity
            </h2>
          </div>
          <dl className="moon-totals">
            <div>
              <dt>Total minutes</dt>
              <dd>{summary.total.toLocaleString()}</dd>
            </div>
            <div>
              <dt>Current streak</dt>
              <dd>
                {summary.current} {summary.current === 1 ? "day" : "days"}
              </dd>
            </div>
            <div>
              <dt>Longest streak</dt>
              <dd>
                {summary.longest} {summary.longest === 1 ? "day" : "days"}
              </dd>
            </div>
          </dl>
          <h3>Last 7 days</h3>
          <ol className="moon-week">
            {summary.week.map(({ day, minutes }) => (
              <li key={meditationDay(day)}>
                <span>
                  {day.toLocaleDateString(undefined, { weekday: "short" })}
                </span>
                <progress
                  className="moon-progress"
                  value={minutes}
                  max={highest}
                  aria-label={day.toLocaleDateString(undefined, {
                    dateStyle: "full",
                  })}
                />
                <span>{durationLabel(minutes)}</span>
              </li>
            ))}
          </ol>
        </section>
        <Calendar days={summary.days} today={today} />
      </div>
      <section
        className="surface moon-card"
        aria-labelledby="moon-history-title"
      >
        <div className="moon-card-header">
          <h2 id="moon-history-title">
            <History size={19} aria-hidden="true" /> Session history
          </h2>
        </div>
        {!recent.length && (
          <EmptyState title="No completed sessions yet">
            Your completed meditations will appear here.
          </EmptyState>
        )}
        {recent.length > 0 && (
          <ul className="moon-history-list">
            {recent.map((session) => (
              <li key={session.id}>
                <div>
                  <strong>{durationLabel(session.durationMinutes)}</strong>
                  <p className="muted">
                    {new Date(session.completedAt).toLocaleString(undefined, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </p>
                  {(session.moodBefore || session.moodAfter) && (
                    <p className="muted">
                      {[
                        session.moodBefore &&
                          `Before · ${moodLabels[session.moodBefore]}`,
                        session.moodAfter &&
                          `After · ${moodLabels[session.moodAfter]}`,
                      ]
                        .filter(Boolean)
                        .join("  /  ")}
                    </p>
                  )}
                </div>
                {!connectedDaily() && (
                  <details className="moon-history-mood">
                    <summary>
                      {session.moodAfter ? "Edit mood" : "Add a mood"}
                    </summary>
                    <AfterMood
                      key={session.moodAfter ?? "unset"}
                      session={session}
                    />
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
        {sessions.length > 5 && (
          <button
            className="text-link"
            type="button"
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? "Show recent sessions" : "Show all sessions"}
          </button>
        )}
      </section>
    </>
  );
}
