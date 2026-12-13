import { lazy, Suspense, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { DashboardLearning } from "../features/learning/DashboardLearning";
import { PlannerSummary } from "../features/planner/PlannerSummary";
import { ActivitySummary } from "../features/activity/ActivitySummary";
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ListTodo,
  Monitor,
  SlidersHorizontal,
  TrendingUp,
} from "lucide-react";
import { DataError, EmptyState } from "../components/State";
import { LittleStarMascot } from "../components/LittleStarMascot";
import { Sticker, type StickerName } from "../components/Sticker";
import { useUniverse } from "../stores/universe";
import { dashboardData } from "../features/tasks/task-selectors";
import { fullDate, shortDay } from "../features/tasks/task-dates";
import { TaskRow } from "../features/tasks/TaskRow";
import { useFocus } from "../features/focus/focus-store";
import { unlockFocusAudio } from "../features/focus/focus-audio";
import { durationLabel } from "../features/focus/focus-time";
import { useMeditation } from "../features/meditation/meditation-store";
import {
  displayReminderTime,
  useReminders,
} from "../features/reminders/reminder-store";
import { useRituals } from "../features/rituals/ritual-service";
import { dayPlan, neutral } from "../features/rituals/calendar";
import { useJourney } from "../features/journey/journey-store";
import { awards } from "../features/journey/report";
import {
  dashboardLayout,
  initialStudio,
  type DashboardWidget,
} from "../features/settings/studio";
import { DashboardLayout } from "../features/dashboard/DashboardLayout";
import { UniverseSky } from "../features/dashboard/UniverseSky";
import { useWorkspaceMode } from "../features/workspace/workspace-mode";

const LogStudy = lazy(() =>
  import("../features/dashboard/LogStudy").then(({ LogStudy }) => ({
    default: LogStudy,
  })),
);

function Widget({
  title,
  art,
  path,
  link,
  children,
}: {
  title: string;
  art: StickerName;
  path: string;
  link: string;
  children: ReactNode;
}) {
  return (
    <section className="surface universe-focus" aria-label={title}>
      <span className="tile-icon">
        <Sticker name={art} size={35} />
      </span>
      <div>
        <h2>{title}</h2>
        {children}
      </div>
      <Link className="text-link" to={path}>
        {link} <ArrowRight size={15} />
      </Link>
    </section>
  );
}

const constellation = [
  [9, 39],
  [24, 20],
  [40, 34],
  [56, 11],
  [70, 18],
  [84, 9],
  [98, 28],
];

export function Dashboard({ add, today }: { add: () => void; today: Date }) {
  const { tasks, preferences, loadError, load, setPreferences } = useUniverse();
  const focus = useFocus((state) => state.snapshot);
  const focusError = useFocus((state) => state.error);
  const meditation = useMeditation((state) => state.snapshot);
  const meditationError = useMeditation((state) => state.error);
  const journeyData = useJourney((state) => state.data);
  const journeyError = useJourney((state) => state.error);
  const workspaceMode = useWorkspaceMode((state) => state.mode);
  const [arranging, setArranging] = useState(false);
  const [studying, setStudying] = useState(false);
  const navigate = useNavigate();
  const layout = dashboardLayout(preferences?.studio?.dashboard);
  const showAwards =
    !layout.hidden.includes("achievements") || !layout.hidden.includes("focus");
  const day = today.toDateString();
  const achievements = journeyData?.achievements;
  const reminderData = useReminders((state) => state.data);
  const reminderError = useReminders((state) => state.error);
  const ritualData = useRituals((state) => state.data);
  const ritualError = useRituals((state) => state.error);
  const dailyRituals =
    ritualData?.habits
      .filter((habit) => habit.archivedAt === null)
      .filter((habit) => {
        const plan = dayPlan(
          habit,
          ritualData.logs.filter((log) => log.habitId === habit.id),
          ritualData.today,
        );
        return plan.scheduled && !neutral(plan.log);
      }) ?? [];
  const completedRituals =
    ritualData?.logs.filter(
      (log) =>
        log.day === ritualData.today &&
        log.status === "complete" &&
        dailyRituals.some((habit) => habit.id === log.habitId),
    ).length ?? 0;
  const nextRitual = ritualData?.reminders
    .filter(
      (reminder) =>
        reminder.nextAt !== null &&
        (reminder.bookId !== null || reminder.hobbyId !== null),
    )
    .sort((a, b) => (a.nextAt ?? 0) - (b.nextAt ?? 0))[0];
  const nextReminder = reminderData?.reminders.find(
    (item) => item.nextAt !== null,
  );
  const nextSnooze = reminderData?.history
    .filter((item) => item.status === "snoozed" && item.deliverAt > +today)
    .sort((a, b) => a.deliverAt - b.deliverAt)[0];
  const next =
    nextSnooze &&
    (nextReminder?.nextAt == null || nextSnooze.deliverAt < nextReminder.nextAt)
      ? { title: nextSnooze.title, at: nextSnooze.deliverAt }
      : nextReminder?.nextAt != null
        ? { title: nextReminder.title, at: nextReminder.nextAt }
        : null;

  const data = dashboardData(tasks, today);
  const max = Math.max(1, ...data.week.map(({ count }) => count));
  const hour = today.getHours();
  const daylight = hour >= 6 && hour < 18;
  const greeting =
    hour >= 5 && hour < 12
      ? "Good morning"
      : hour >= 12 && hour < 18
        ? "Good afternoon"
        : "Good evening";
  const reading = ritualData?.sessions.filter(
    (session) => session.bookId && session.day === ritualData.today,
  );
  const meditationMinutes = meditation?.sessions
    .filter(({ completedAt }) => new Date(completedAt).toDateString() === day)
    .reduce((sum, session) => sum + session.durationMinutes, 0);
  const recentAwards = achievements
    ?.slice()
    .sort((first, second) => second.day.localeCompare(first.day))
    .slice(0, 3);
  const earnedStars = focus?.stars;
  function startFocus() {
    const { snapshot, sync, busy } = useFocus.getState();
    const timer = snapshot?.timer;
    if (timer && timer.phase === "focus" && !timer.timerId && !busy) {
      const defaults = preferences?.studio?.focusDefaults;
      if (timer.soundEnabled) void unlockFocusAudio();
      void sync({
        type: "start",
        phase: "focus",
        focusMinutes: defaults?.focus ?? timer.focusMinutes,
        breakMinutes: defaults?.shortBreak ?? timer.breakMinutes,
        taskId: timer.taskId,
        subjectId: timer.subjectId ?? undefined,
        topicId: timer.topicId ?? undefined,
        skillId: timer.skillId ?? undefined,
      });
    }
    void navigate("/focus");
  }
  function startMeditation() {
    const { snapshot, sync, busy } = useMeditation.getState();
    if (snapshot && !snapshot.active && !busy)
      void sync({
        type: "start",
        durationMinutes: snapshot.preferences.defaultMinutes,
        moodBefore: null,
      });
    void navigate("/meditation");
  }
  const widgets: Record<DashboardWidget, ReactNode> = {
    priorities: (
      <section className="surface dashboard-card" aria-labelledby="priorities">
        <div className="card-heading">
          <div>
            <h2 id="priorities">
              <Sticker name="ruled-notebook" size={32} /> Daily priorities
            </h2>
            <p>Due today, overdue, and high priority</p>
          </div>
          <Link className="text-link" to="/tasks">
            View tasks <ArrowRight size={15} />
          </Link>
        </div>
        {preferences && data.priorities.length > 0 ? (
          <ul className="task-list dashboard-tasks">
            {data.priorities.map((task) => (
              <TaskRow task={task} key={task.id} />
            ))}
          </ul>
        ) : (
          <EmptyState
            title={
              preferences
                ? "A little room to breathe"
                : loadError
                  ? "Local data unavailable"
                  : "Opening your universe"
            }
          >
            {preferences
              ? "Your priorities will appear here when you add a due date or set a high priority."
              : loadError
                ? "Try opening your data again from the message above."
                : "Loading your local tasks…"}
          </EmptyState>
        )}
      </section>
    ),
    weekly: (
      <section
        className="surface dashboard-card weekly-card"
        aria-labelledby="weekly"
      >
        <div className="card-heading">
          <div>
            <h2 id="weekly">
              <TrendingUp size={19} /> This week
            </h2>
            <p>Tasks completed over the last 7 days</p>
          </div>
        </div>
        {preferences && data.week.some(({ count }) => count > 0) ? (
          <ol className="week-chart" aria-label="Completed tasks per day">
            {data.week.map(({ begin, count }) => (
              <li
                key={+begin}
                aria-label={`${fullDate.format(begin)}: ${count}`}
              >
                <small aria-hidden="true">{count}</small>
                <div className="chart-track" aria-hidden="true">
                  <div style={{ height: `${(count / max) * 100}%` }} />
                </div>
                <span>{shortDay.format(begin)}</span>
              </li>
            ))}
          </ol>
        ) : (
          <div className="weekly-empty">
            <Sticker name="twin-stars" size={45} />
            <p>
              {preferences
                ? "Your first completed task will light up this chart."
                : "Weekly activity will appear here when local data loads."}
            </p>
          </div>
        )}
      </section>
    ),
    habits: ritualData ? (
      <section className="surface universe-focus" aria-label="Today’s habits">
        <span className="tile-icon lilac">
          <Sticker name="watering-can" size={35} />
        </span>
        <div>
          <h2>Today’s habits</h2>
          <p className="muted">
            {completedRituals} of {dailyRituals.length} complete
          </p>
          {dailyRituals.length > 0 && (
            <p className="muted">
              {dailyRituals
                .slice(0, 4)
                .map((habit) => habit.name)
                .join(" · ")}
              {dailyRituals.length > 4
                ? ` · +${dailyRituals.length - 4} more`
                : ""}
            </p>
          )}
          {ritualError && (
            <p className="muted" role="status">
              Habit information is the last confirmed snapshot and may be out of
              date.
            </p>
          )}
          {nextRitual?.nextAt != null && (
            <p className="muted">
              {nextRitual.title} · {displayReminderTime(nextRitual.nextAt)}
            </p>
          )}
        </div>
        <Link className="text-link" to="/habits">
          Tiny Rituals <ArrowRight size={15} />
        </Link>
      </section>
    ) : (
      <Widget
        title="Today’s habits"
        art="watering-can"
        path="/habits"
        link="Tiny Rituals"
      >
        <p className="muted">Habit progress is unavailable.</p>
      </Widget>
    ),
    reminders: (
      <section className="surface universe-focus" aria-label="Next reminder">
        <span className="tile-icon">
          <Sticker name="love-letter" size={35} />
        </span>
        <div>
          <h2>Next reminder</h2>
          <p className="muted">
            {next
              ? `${next.title} · ${displayReminderTime(next.at)}`
              : reminderData
                ? "No upcoming reminder scheduled."
                : "Reminder status is unavailable."}
          </p>
          {reminderError && (
            <p className="muted" role="status">
              Reminder information may be out of date.
            </p>
          )}
        </div>
        <Link className="text-link" to="/reminders">
          Reminder Center <ArrowRight size={15} />
        </Link>
      </section>
    ),
    learning: <DashboardLearning today={today} />,
    plans: <PlannerSummary />,
    activity:
      workspaceMode === "connected" ? (
        <section className="surface universe-focus" aria-label="PC Activity">
          <span className="tile-icon lilac">
            <Monitor size={21} aria-hidden="true" />
          </span>
          <div>
            <h2>PC Activity stays on this device</h2>
            <p className="muted">
              Windows usage history is excluded from your connected universe.
            </p>
          </div>
          <Link className="text-link" to="/activity">
            PC Activity <ArrowRight size={15} />
          </Link>
        </section>
      ) : (
        <ActivitySummary canPause />
      ),
    focus: (
      <Widget
        title="Focus and constellation"
        art="hourglass"
        path="/focus"
        link="Star Garden"
      >
        <p className="muted">
          {focus
            ? durationLabel(focus.dailyMinutes[6]) + " completed today"
            : "Focus totals are unavailable."}
        </p>
        {focusError && (
          <p className="muted" role="status">
            Focus information may be out of date.
          </p>
        )}
        <svg
          className="universe-constellation"
          viewBox="0 0 108 47"
          aria-hidden="true"
        >
          <polyline
            points={constellation.map((point) => point.join(",")).join(" ")}
          />
          {constellation.map(([x, y], index) => (
            <path
              key={x}
              className={
                index < Math.min(earnedStars ?? 0, 7)
                  ? "star-earned"
                  : undefined
              }
              d={`M${x} ${y - 4}l1 3 3 1-3 1-1 3-1-3-3-1 3-1Z`}
            />
          ))}
          {!!achievements?.length && (
            <circle cx="95" cy="12" r="3" className="star-earned" />
          )}
        </svg>
        <p className="muted">
          {earnedStars ?? "—"} focus stars ·{" "}
          {journeyError ? "—" : (achievements?.length ?? "—")} achievements
        </p>
        {journeyError && (
          <p className="muted" role="status">
            {journeyData
              ? "Previously confirmed achievements may be out of date."
              : "Achievement data is unavailable until the workspace responds."}
          </p>
        )}
      </Widget>
    ),
    reading: (
      <Widget
        title="Reading today"
        art="open-book"
        path="/habits?tab=reading"
        link="Reading shelf"
      >
        <p className="muted">
          {reading
            ? `${reading.reduce((sum, row) => sum + row.pages, 0)} pages · ${reading.reduce((sum, row) => sum + row.minutes, 0)} min`
            : "Reading totals are unavailable."}
        </p>
      </Widget>
    ),
    meditation: (
      <Widget
        title="Meditation today"
        art="sleepy-moon"
        path="/meditation"
        link="Moonlight Meditation"
      >
        <p className="muted">
          {meditationMinutes === undefined
            ? "Meditation totals are unavailable."
            : `${durationLabel(meditationMinutes)} completed`}
        </p>
        {meditationError && (
          <p className="muted" role="status">
            Meditation information may be out of date.
          </p>
        )}
      </Widget>
    ),
    achievements: (
      <Widget
        title="Recent achievements"
        art="award-ribbon"
        path="/journey"
        link="My Journey"
      >
        {recentAwards?.length ? (
          <>
            <ul>
              {recentAwards.map(({ id }) => (
                <li key={id}>{awards[id]?.title ?? id}</li>
              ))}
            </ul>
            {journeyError && journeyData && (
              <p className="muted" role="status">
                Last confirmed achievements; may be out of date.
              </p>
            )}
          </>
        ) : (
          <p className="muted">
            {journeyError
              ? journeyData
                ? "Previously confirmed achievements may be out of date."
                : "Achievements are unavailable."
              : journeyData
                ? "No achievements earned yet."
                : showAwards
                  ? "Loading achievements…"
                  : "Achievements are hidden in your dashboard layout."}
          </p>
        )}
      </Widget>
    ),
  };
  const quickActions = [
    { label: "Add task", art: "gold-pencil", action: add },
    {
      label:
        focus?.timer.timerId || focus?.timer.phase === "break"
          ? "Open focus"
          : "Start focus",
      art: "hourglass",
      action: startFocus,
    },
    {
      label: meditation?.active ? "Open meditation" : "Start meditation",
      art: "sleepy-moon",
      action: startMeditation,
    },
    { label: "Log study", art: "moon-book", action: () => setStudying(true) },
    { label: "Add reminder", art: "love-letter", path: "/reminders?new=1" },
    { label: "Open Little Star", art: "smiling-star", path: "/comfort" },
  ] as const;
  return (
    <>
      <section className="surface universe-hero" data-daylight={daylight}>
        <div className="universe-hero-copy">
          <p className="hero-date">
            <CalendarDays size={14} aria-hidden="true" />
            {preferences?.studio?.dateStyle === "numeric"
              ? today.toLocaleDateString()
              : preferences?.studio?.dateStyle === "short"
                ? today.toLocaleDateString(undefined, {
                    month: "short",
                    day: "numeric",
                  })
                : fullDate.format(today)}
          </p>
          <h1>
            {greeting}, {preferences?.displayName || "little star"}.
          </h1>
          {preferences?.studio?.showGreeting !== false &&
            preferences?.studio?.greeting && (
              <p className="universe-greeting">{preferences.studio.greeting}</p>
            )}
          {preferences?.studio?.mascotVisible !== false && (
            <div className="dashboard-mascot">
              <LittleStarMascot
                className="dashboard-mascot-star"
                state={
                  data.completedToday > 0
                    ? "celebrating"
                    : hour < 5 || hour >= 22
                      ? "sleeping"
                      : daylight
                        ? "welcoming"
                        : "resting"
                }
                size={42}
              />
              <span>A little room for what matters today.</span>
            </div>
          )}
        </div>
        <UniverseSky daylight={daylight} />
      </section>
      {loadError && <DataError error={loadError} retry={() => void load()} />}
      <section className="universe-actions" aria-label="Quick actions">
        {quickActions.map((item) => {
          const label = (
            <>
              <Sticker name={item.art} size={32} /> {item.label}
            </>
          );
          return "path" in item ? (
            <Link
              key={item.art}
              className="surface universe-action"
              to={item.path}
            >
              {label}
            </Link>
          ) : (
            <button
              key={item.art}
              type="button"
              className="surface universe-action"
              disabled={!preferences}
              onClick={item.action}
            >
              {label}
            </button>
          );
        })}
      </section>
      <section aria-labelledby="glance">
        <div className="section-heading">
          <h2 id="glance">Today at a glance</h2>
        </div>
        <div className="stat-grid">
          {[
            {
              label: "Open tasks",
              value: data.open,
              icon: ListTodo,
              style: "lilac",
            },
            {
              label: "Due today",
              value: data.dueToday,
              icon: CalendarDays,
              style: "pink",
            },
            {
              label: "Completed today",
              value: data.completedToday,
              icon: CheckCircle2,
              style: "green",
            },
          ].map(({ label, value, icon: Icon, style }) => (
            <article className="surface stat-card" key={label}>
              <span className={`tile-icon ${style}`}>
                <Icon size={21} strokeWidth={1.7} />
              </span>
              <div>
                <strong className="tabular-nums">
                  {preferences && !loadError ? value : "—"}
                </strong>
                <p>{label}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="universe-widgets">
        <div className="universe-widget-heading">
          <h2 id="universe-widgets">Your universe</h2>
          <button
            type="button"
            className="button secondary"
            disabled={!preferences}
            onClick={() => setArranging(true)}
          >
            <SlidersHorizontal size={16} aria-hidden="true" /> Arrange widgets
          </button>
        </div>
        <div className="universe-widgets">
          {layout.order
            .filter((id) => !layout.hidden.includes(id))
            .map((id) => (
              <div key={id} className="universe-widget" data-widget={id}>
                {widgets[id]}
              </div>
            ))}
        </div>
      </section>
      {arranging && preferences && (
        <DashboardLayout
          initial={layout}
          close={() => setArranging(false)}
          save={(dashboard) =>
            setPreferences({
              ...preferences,
              studio: {
                ...(preferences.studio ?? initialStudio(preferences.theme)),
                dashboard,
              },
            })
          }
        />
      )}
      {studying && (
        <Suspense fallback={null}>
          <LogStudy close={() => setStudying(false)} />
        </Suspense>
      )}
    </>
  );
}
