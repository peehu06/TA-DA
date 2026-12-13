import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { BookOpen, CalendarDays, Moon, Sparkles } from "lucide-react";
import { DataError } from "../components/State";
import { labelDay, weekdayNames } from "../features/rituals/calendar";
import { formatValue, metrics } from "../features/planner/planner-store";
import { ActivitySummary } from "../features/activity/ActivitySummary";
import { webWorkspace } from "../services/web-workspace";
import { useWorkspaceMode } from "../features/workspace/workspace-mode";
import {
  ActivityCalendar,
  Art,
  Bars,
  History,
  OptionList,
  Trend,
} from "../features/journey/JourneyCharts";
import { JourneyReports } from "../features/journey/JourneyReports";
import {
  awards,
  families,
  filterLabels,
  habitRows,
  measures,
  meditationStreak,
  rangeLabel,
} from "../features/journey/report";
import {
  periods,
  useJourney,
  type Query,
  type Snapshot,
} from "../features/journey/journey-store";
import "../styles/journey.css";

const tabs = [
  "Overview",
  "Focus and Productivity",
  "Study and Skills",
  "Habits and Reading",
  "Meditation",
  "Personal Goals",
  "Achievement Galaxy",
  "Journey Timeline",
  "Reports",
] as const;
type Tab = (typeof tabs)[number];
type View = { data: Snapshot; query: Query; change: (query: Query) => void };

function StatCards({
  data,
  keys,
  featured = false,
}: {
  data: Snapshot;
  keys: string[];
  featured?: boolean;
}) {
  const featuredKeys = new Set([
    "tasks",
    "focusMinutes",
    "studyMinutes",
    "habitCompletions",
  ]);
  return (
    <dl className="journey-stats">
      {keys.map((key) => (
        <div
          className={`surface journey-stat${featured && featuredKeys.has(key) ? " journey-stat-featured" : ""}`}
          key={key}
        >
          <span className="journey-stat-star" aria-hidden="true">
            ✦
          </span>
          <dt>{measures[key] ?? key}</dt>
          <dd>{formatValue(data.totals[key] ?? 0)}</dd>
          {key.endsWith("Minutes") && (
            <small>{formatValue((data.totals[key] ?? 0) / 60)} hours</small>
          )}
        </div>
      ))}
    </dl>
  );
}

function DateFilters({
  data,
  query,
  change,
}: {
  data: Snapshot | null;
  query: Query;
  change: (query: Query) => void;
}) {
  const [period, setPeriod] = useState(query.period);
  const [start, setStart] = useState(query.start ?? data?.start ?? "");
  const [end, setEnd] = useState(query.end ?? data?.end ?? "");
  return (
    <div className="surface journey-panel">
      <form
        className="journey-fields"
        onSubmit={(event) => {
          event.preventDefault();
          change({ ...query, period: "custom", start, end });
        }}
      >
        <label>
          Reporting period
          <select
            value={period}
            onChange={(event) => {
              const next = event.target.value as Query["period"];
              setPeriod(next);
              if (next !== "custom")
                change({ ...query, period: next, start: null, end: null });
            }}
          >
            {Object.entries(periods).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {period === "custom" && (
          <>
            <label>
              From
              <input
                type="date"
                required
                value={start}
                min="1970-01-01"
                max={end || data?.today}
                onChange={(event) => setStart(event.target.value)}
              />
            </label>
            <label>
              Through
              <input
                type="date"
                required
                value={end}
                min={start || "1970-01-01"}
                max={data?.today}
                onChange={(event) => setEnd(event.target.value)}
              />
            </label>
            <button type="submit" className="button primary">
              Apply dates
            </button>
          </>
        )}
      </form>
      {data && (
        <p className="muted" role="status">
          {rangeLabel(data.start, data.end)} · Workspace local dates
        </p>
      )}
    </div>
  );
}

function Scope({
  data,
  query,
  change,
  focus = false,
}: View & { focus?: boolean }) {
  return (
    <section className="surface journey-panel">
      <h3>Activity filters</h3>
      <div className="journey-fields">
        {focus && (
          <OptionList
            label="Associated task"
            options={data.tasks}
            value={query.task}
            choose={(task) => change({ ...query, task })}
          />
        )}
        <OptionList
          label="Course"
          options={data.courses}
          value={query.course}
          choose={(course) => change({ ...query, course, subject: null })}
        />
        <OptionList
          label="Subject"
          options={data.subjects.filter(
            (row) => query.course === null || row.courseId === query.course,
          )}
          value={query.subject}
          choose={(subject) => change({ ...query, subject })}
        />
        <OptionList
          label="Skill"
          options={data.skills}
          value={query.skill}
          choose={(skill) => change({ ...query, skill })}
        />
      </div>
      <p className="muted">
        Course and subject filter study and focus. Skill filters practice and
        focus. Task filters linked focus sessions.
      </p>
    </section>
  );
}

function Overview({ data }: Pick<View, "data">) {
  const next = data.plans
    .flatMap((plan) => plan.milestones)
    .filter(
      (row) =>
        row.completedAt === null &&
        row.dueOn !== null &&
        row.dueOn >= data.today,
    )
    .sort((a, b) => a.dueOn!.localeCompare(b.dueOn!));
  return (
    <>
      <StatCards
        data={data}
        featured
        keys={[
          "tasks",
          "focusSessions",
          "focusMinutes",
          "studySessions",
          "studyMinutes",
          "topics",
          "practiceMinutes",
          "skillMilestones",
          "meditationSessions",
          "habitCompletions",
          "readingSessions",
          "pages",
          "books",
          "hobbySessions",
        ]}
      />
      {data.history.length === 0 && (
        <section className="surface journey-panel journey-empty">
          <Art shape="moon" />
          <h2>Your story starts here</h2>
          <p>
            No saved activity in this period. Records will appear as you use
            TA-DA.
          </p>
        </section>
      )}
      <div className="journey-columns">
        <section className="surface journey-panel">
          <h3>Monthly goals</h3>
          <p>
            {data.plans.reduce((sum, plan) => sum + plan.goalsComplete, 0)} of{" "}
            {data.plans.reduce((sum, plan) => sum + plan.goals.length, 0)} goals
            complete across overlapping plans
          </p>
          <Link to="/plan" className="text-link">
            Open My 30-Day Plan
          </Link>
        </section>
        <section className="surface journey-panel">
          <h3>Upcoming milestones</h3>
          {next.length ? (
            <ul className="journey-list">
              {next.slice(0, 5).map((row) => (
                <li key={row.id}>
                  {row.title} · {labelDay(row.dueOn!)}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">
              No upcoming dated milestones in these plans.
            </p>
          )}
        </section>
      </div>
      <ActivityCalendar data={data} />
    </>
  );
}

function JourneyTimeline({ data }: Pick<View, "data">) {
  const [family, setFamily] = useState("all");
  const [from, setFrom] = useState(data.start);
  const [through, setThrough] = useState(data.end);
  useEffect(() => {
    setFrom(data.start);
    setThrough(data.end);
  }, [data.start, data.end]);
  const familiesInRange = [
    ...new Set(data.history.map((row) => row.family)),
  ].sort();
  const rows = data.history
    .filter((row) => row.day >= from && row.day <= through)
    .filter((row) => family === "all" || row.family === family)
    .sort((a, b) => b.day.localeCompare(a.day) || b.id.localeCompare(a.id));
  return (
    <section className="surface journey-panel journey-timeline">
      <header>
        <div>
          <h2>Journey timeline</h2>
          <p className="muted">
            A dated trail made from your saved accomplishments.
          </p>
        </div>
        <span className="journey-timeline-count">
          {rows.length} {rows.length === 1 ? "record" : "records"}
        </span>
      </header>
      <p className="muted">
        Titles and dates come from source records. Private reflections, journal
        text, and mood notes are excluded.
      </p>
      <div className="journey-fields journey-timeline-filters">
        <label>
          Activity category
          <select
            value={family}
            onChange={(event) => setFamily(event.target.value)}
          >
            <option value="all">All categories</option>
            {familiesInRange.map((key) => (
              <option key={key} value={key}>
                {families[key] ?? key}
              </option>
            ))}
          </select>
        </label>
        <label>
          From
          <input
            type="date"
            value={from}
            min={data.start}
            max={through}
            onChange={(event) => setFrom(event.target.value)}
          />
        </label>
        <label>
          Through
          <input
            type="date"
            value={through}
            min={from}
            max={data.end}
            onChange={(event) => setThrough(event.target.value)}
          />
        </label>
      </div>
      {rows.length ? (
        <ol className="journey-timeline-list">
          {rows.map((row, index) => (
            <li key={`${row.family}:${row.id}:${index}`}>
              <span className="journey-timeline-marker" aria-hidden="true">
                {row.family === "reading" || row.family === "books"
                  ? "▤"
                  : row.family === "meditation"
                    ? "☾"
                    : row.family === "habits"
                      ? "✿"
                      : "✦"}
              </span>
              <time dateTime={row.day}>
                {labelDay(row.day, {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
              </time>
              <div>
                <strong>
                  {row.title ?? families[row.family] ?? row.family}
                </strong>
                <small>
                  {families[row.family] ?? row.family}
                  {row.duration > 0
                    ? ` · ${formatValue(row.duration)} min`
                    : ""}
                  {row.family === "reading" && row.quantity > 0
                    ? ` · ${formatValue(row.quantity)} pages`
                    : ""}
                </small>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <div className="surface journey-empty journey-timeline-empty">
          <Art shape="orbit" />
          <h3>No saved activity in this selection</h3>
          <p>
            Try another date range or category. Quiet days are part of your
            story too.
          </p>
        </div>
      )}
    </section>
  );
}

function Productivity(view: View) {
  const { data } = view;
  const focus = data.history.filter((row) => row.family === "focus");
  return (
    <>
      <Scope {...view} focus />
      <StatCards
        data={data}
        keys={[
          "tasks",
          "focusSessions",
          "focusMinutes",
          "activitySessions",
          "activityMinutes",
        ]}
      />
      <section className="surface journey-panel">
        <h3>Task and focus details</h3>
        <p>
          Average completed focus session ·{" "}
          {focus.length
            ? `${formatValue(data.totals.focusMinutes / focus.length)} min`
            : "No sessions"}
        </p>
        <p>Task reopen events · {data.reopened}</p>
        <p className="muted">
          Completion totals use currently completed tasks. Reopens are events
          recorded since the Journey update.
        </p>
      </section>
      <div className="journey-columns">
        <Trend
          data={data}
          title="Task completions over time"
          metric="tasks"
          unit="tasks"
        />
        <Trend
          data={data}
          title="Focus time over time"
          metric="focusMinutes"
          unit="minutes"
        />
        <Bars
          title="Completed tasks by category"
          unit="tasks"
          rows={data.breakdowns.taskCategories}
        />
        <Bars
          title="Completed tasks by priority"
          unit="tasks"
          rows={data.breakdowns.taskPriorities}
        />
        <Bars
          title="Focus by task"
          unit="minutes"
          rows={data.breakdowns.focusTasks}
        />
        <Bars
          title="Focus by subject"
          unit="minutes"
          rows={data.breakdowns.focusSubjects}
        />
        <Bars
          title="Focus by skill"
          unit="minutes"
          rows={data.breakdowns.focusSkills}
        />
        <Dates title="Upcoming task deadlines" rows={data.deadlines} />
      </div>
      <History title="Completed focus history" rows={focus} />
    </>
  );
}

function Dates({
  title,
  rows,
}: {
  title: string;
  rows: { title: string; day: string }[];
}) {
  return (
    <section className="surface journey-panel">
      <h3>{title}</h3>
      {rows.length === 0 ? (
        <p className="muted">No matching records.</p>
      ) : (
        <ul className="journey-list">
          {rows.map((row, i) => (
            <li key={`${row.title}:${row.day}:${i}`}>
              {row.title} · {labelDay(row.day)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Learning(view: View) {
  const { data, query } = view;
  const subjects = data.subjects.filter(
    (row) =>
      (!query.course || row.courseId === query.course) &&
      (!query.subject || row.id === query.subject),
  );
  const skills = data.skills.filter(
    (row) => !query.skill || row.id === query.skill,
  );
  return (
    <>
      <Scope {...view} />
      <StatCards
        data={data}
        keys={[
          "studySessions",
          "studyMinutes",
          "topics",
          "chapters",
          "revisions",
          "practiceSessions",
          "practiceMinutes",
          "skillMilestones",
        ]}
      />
      <div className="journey-columns">
        <section className="surface journey-panel">
          <h3>Course and subject progress</h3>
          <p className="muted">
            Current topic status. Topic completion tracks marked items and does
            not measure academic performance.
          </p>
          {!subjects.length && <p>No subjects for this selection.</p>}
          {data.courses
            .filter((course) =>
              subjects.some((row) => row.courseId === course.id),
            )
            .map((course) => {
              const rows = subjects.filter((row) => row.courseId === course.id);
              return (
                <div key={course.id}>
                  <h4>
                    {course.title}
                    {course.archived ? " (archived)" : ""}
                  </h4>
                  <p>
                    {rows.reduce((n, row) => n + row.completed, 0)} of{" "}
                    {rows.reduce((n, row) => n + row.total, 0)} topics complete
                  </p>
                  <ul className="journey-list">
                    {rows.map((row) => (
                      <li key={row.id}>
                        <strong>{row.title}</strong>
                        <br />
                        {row.completed} complete · {row.total - row.completed}{" "}
                        remaining{" "}
                        <progress
                          max={row.total || 1}
                          value={row.completed}
                          aria-label={`${row.title} topic progress`}
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
        </section>
        <section className="surface journey-panel">
          <h3>Skill roadmaps</h3>
          <p className="muted">
            {skills.filter((row) => !row.archived).length} active skills in this
            selection. Practice time describes activity.
          </p>
          {skills.length === 0 ? (
            <p>No matching skill roadmaps.</p>
          ) : (
            <ul className="journey-list">
              {skills.map((row) => (
                <li key={row.id}>
                  <strong>
                    {row.title}
                    {row.archived ? " (archived)" : ""}
                  </strong>
                  <br />
                  {row.completed} of {row.total} milestones{" "}
                  <progress
                    value={row.completed}
                    max={row.total || 1}
                    aria-label={`${row.title} roadmap`}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <div className="journey-columns">
        <Trend
          data={data}
          title="Study activity"
          metric="studyMinutes"
          unit="minutes"
        />
        <Bars
          title="Study time by subject"
          unit="minutes"
          rows={data.breakdowns.studySubjects}
        />
        <Bars
          title="Skill practice time"
          unit="minutes"
          rows={data.breakdowns.skillPractice}
        />
        <Bars
          title="Skill milestones by skill"
          unit="milestones"
          rows={data.breakdowns.skillMilestones}
        />
        <Dates title="Upcoming exams" rows={data.exams} />
        <Dates title="Certificates earned" rows={data.certificates} />
      </div>
      <History
        title="Recent learning and revision activity"
        rows={data.history.filter((row) =>
          [
            "study",
            "topics",
            "chapters",
            "revisions",
            "practice",
            "skillMilestones",
          ].includes(row.family),
        )}
      />
    </>
  );
}

function Rituals({ data }: Pick<View, "data">) {
  const habits = habitRows(data);
  return (
    <>
      <StatCards
        data={data}
        keys={[
          "habitCompletions",
          "readingSessions",
          "readingMinutes",
          "pages",
          "books",
          "hobbySessions",
          "hobbyMinutes",
          "hobbyMilestones",
        ]}
      />
      <section className="surface journey-panel">
        <header>
          <div>
            <h3>Habit consistency</h3>
            <p className="muted">
              Consistency uses scheduled days for this period. Streaks show your
              saved history through today.
            </p>
          </div>
          <Art shape="flower" />
        </header>
        {!habits.length && (
          <p className="muted">No habits overlap this period.</p>
        )}
        <ul className="journey-list">
          {habits.map((row) => (
            <li key={row.id}>
              <strong>
                {row.name}
                {row.archived ? " (archived)" : ""}
              </strong>
              <p>
                {row.completed} of {row.scheduled} scheduled days complete
                {row.rate !== null ? ` · ${row.rate}%` : ""} · {row.partial}{" "}
                partial · {row.restDays} recorded rest days
              </p>
              <p className="muted">
                Current streak {row.current} · Longest {row.longest}
                {row.regularRest
                  ? ` · Regular rest ${weekdayNames
                      .filter((_, index) => row.regularRest & (1 << index))
                      .map((name) => name.slice(0, 3))
                      .join(", ")}`
                  : ""}
              </p>
            </li>
          ))}
        </ul>
      </section>
      <div className="journey-columns">
        <Trend
          data={data}
          title="Reading activity"
          metric="pages"
          unit="pages"
        />
        <section className="surface journey-panel">
          <h3>
            <BookOpen size={17} /> Reading bookmarks
          </h3>
          <p className="muted">Current shelf position</p>
          {data.books.length === 0 ? (
            <p>No books on the shelf.</p>
          ) : (
            <ul className="journey-list">
              {data.books.map((book) => (
                <li key={book.id}>
                  <strong>{book.title}</strong>
                  <p>
                    Page {book.currentPage}
                    {book.totalPages ? ` of ${book.totalPages}` : ""}
                    {book.goalPages ? ` · Goal ${book.goalPages} pages` : ""}
                  </p>
                  {book.totalPages && (
                    <progress
                      aria-label={`${book.title} bookmark`}
                      max={book.totalPages}
                      value={book.currentPage}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <History
        title="Reading and hobby activity"
        rows={data.history.filter((row) =>
          ["reading", "books", "hobby", "hobbyMilestones"].includes(row.family),
        )}
      />
    </>
  );
}

function Meditation({ data }: Pick<View, "data">) {
  const streak = meditationStreak(data.meditationDays, data.today);
  return (
    <>
      <StatCards
        data={data}
        keys={["meditationSessions", "meditationMinutes", "meditationDays"]}
      />
      <section className="surface journey-panel">
        <header>
          <div>
            <h3>Meditation streaks</h3>
            <p>
              Current · {streak.current} days · Longest · {streak.longest} days
            </p>
            <p className="muted">
              Streaks use your saved meditation history through today.
            </p>
          </div>
          <Art shape="moon" />
        </header>
      </section>
      <ActivityCalendar data={data} meditation />
      <History
        title="Meditation session history"
        rows={data.history.filter((row) => row.family === "meditation")}
      />
    </>
  );
}

function Goals({ data, query, change }: View) {
  const active = data.plans.filter(
    (plan) =>
      plan.status === "active" &&
      plan.startsOn <= data.today &&
      plan.endsOn >= data.today,
  ).length;
  const completed = data.plans.filter(
    (plan) => plan.done && plan.endsOn >= data.start && plan.endsOn <= data.end,
  );
  return (
    <>
      <section className="surface journey-panel">
        <h2>Personal goals</h2>
        <p>
          {active} active plans · {completed.length} plans completed in this
          period
        </p>
        {completed.length > 0 && (
          <ul className="journey-list">
            {completed.map((plan) => (
              <li key={plan.id}>
                {plan.title} · {labelDay(plan.endsOn)}
              </li>
            ))}
          </ul>
        )}
        <p className="muted">
          Current progress matches My 30-Day Plan. Period progress counts the
          matching records within your selected dates.
        </p>
      </section>
      {!data.plans.length && (
        <div className="surface journey-panel journey-empty">
          <Art shape="star" />
          <p>No plans overlap this period.</p>
          <Link className="text-link" to="/plan">
            Open My 30-Day Plan
          </Link>
        </div>
      )}
      {data.plans.map((plan) => (
        <section className="surface journey-panel" key={plan.id}>
          <header>
            <div>
              <h3>{plan.title}</h3>
              <p className="muted">
                {rangeLabel(plan.startsOn, plan.endsOn)} ·{" "}
                {plan.done ? "Complete" : plan.status}
              </p>
            </div>
            <Link className="text-link" to={`/plan?plan=${plan.id}`}>
              Open plan
            </Link>
          </header>
          <p>
            {plan.goalsComplete} of {plan.goals.length} goals complete ·{" "}
            {plan.milestones.filter((row) => row.completedAt !== null).length}{" "}
            milestones complete ·{" "}
            {plan.milestones.filter((row) => row.completedAt === null).length}{" "}
            remaining
          </p>
          <ul className="journey-list">
            {plan.goals.map((goal) => (
              <li key={goal.id}>
                <div className="journey-goal">
                  <div
                    className="journey-ring"
                    role="img"
                    aria-label={`${formatValue(goal.value)} of ${goal.target} ${goal.unit}`}
                  >
                    <svg viewBox="0 0 42 42" aria-hidden="true">
                      <circle
                        cx="21"
                        cy="21"
                        r="17"
                        fill="none"
                        stroke="var(--line)"
                        strokeWidth="4"
                      />
                      <circle
                        cx="21"
                        cy="21"
                        r="17"
                        fill="none"
                        stroke="var(--accent)"
                        strokeWidth="4"
                        pathLength="100"
                        strokeDasharray={`${Math.min(100, (goal.value / goal.target) * 100)} 100`}
                        transform="rotate(-90 21 21)"
                      />
                    </svg>
                  </div>
                  <div>
                    <strong>{goal.title}</strong>
                    <p>
                      {formatValue(goal.value)} / {formatValue(goal.target)}{" "}
                      {goal.unit}
                      {goal.done ? " · Complete" : ""}
                    </p>
                    <p className="muted">
                      {metrics[goal.metric]} · {formatValue(goal.periodValue)}{" "}
                      {goal.unit} in selected period
                    </p>
                  </div>
                </div>
                <button
                  className="text-link"
                  type="button"
                  aria-expanded={query.goal === goal.id}
                  onClick={() =>
                    change({
                      ...query,
                      goal: query.goal === goal.id ? null : goal.id,
                    })
                  }
                >
                  {query.goal === goal.id
                    ? "Hide contributing records"
                    : "Inspect contributing records"}
                </button>
                {query.goal === goal.id && (
                  <ul className="journey-list journey-contributors">
                    {data.sources.length === 0 ? (
                      <li>No contributions in this period.</li>
                    ) : (
                      data.sources.map((row) => (
                        <li key={`${row.family}:${row.id}`}>
                          {labelDay(row.day)} ·{" "}
                          {families[row.family] ?? row.family} ·{" "}
                          {formatValue(row.value)} {goal.unit}{" "}
                          <small title={row.id}>· {row.id.slice(0, 8)}</small>
                        </li>
                      ))
                    )}
                  </ul>
                )}
              </li>
            ))}
          </ul>
          {plan.weekly.length > 0 && (
            <details>
              <summary>Weekly targets in this period</summary>
              <ul className="journey-list">
                {plan.weekly.map((row) => (
                  <li key={row.id}>
                    {labelDay(row.day)} · {row.title} · {formatValue(row.value)}{" "}
                    / {row.target} {row.unit}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      ))}
    </>
  );
}

function Galaxy({ data }: Pick<View, "data">) {
  const [animate, setAnimate] = useState(
    () => localStorage.getItem("tada.journey.achievement-motion") !== "off",
  );
  const earned = new Map(data.achievements.map((row) => [row.id, row.day]));
  const [category, setCategory] = useState("all");
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const categoryFor = (id: string) =>
    ({
      "first-task": "Tasks",
      "first-focus": "Focus",
      "first-topic": "Study",
      "first-skill": "Skills",
      "first-book": "Reading",
      "first-hobby": "Hobbies",
      "first-meditation": "Meditation",
      "first-revision": "Study",
      "first-plan": "Planning",
      "first-board": "Dreamscape",
    })[id] ?? "Other";
  const visibleAwards = Object.entries(awards).filter(
    ([id]) => category === "all" || categoryFor(id) === category,
  );
  const categories = ["all", ...new Set(Object.keys(awards).map(categoryFor))];
  return (
    <section className="surface journey-panel">
      <header>
        <div>
          <h2>Achievement Galaxy</h2>
          <p className="muted">
            {earned.size} keepsakes collected from your saved activity.
          </p>
        </div>
        <label className="journey-check">
          <input
            type="checkbox"
            checked={animate}
            onChange={(event) => {
              setAnimate(event.target.checked);
              localStorage.setItem(
                "tada.journey.achievement-motion",
                event.target.checked ? "on" : "off",
              );
            }}
          />{" "}
          Animate achievement stickers
        </label>
      </header>
      <div className="journey-galaxy-toolbar">
        <label>
          Keepsake category
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            {categories.map((item) => (
              <option key={item} value={item}>
                {item === "all" ? "All categories" : item}
              </option>
            ))}
          </select>
        </label>
        <div
          className="journey-actions"
          role="group"
          aria-label="Keepsake layout"
        >
          <button
            type="button"
            className="button secondary"
            aria-pressed={layout === "grid"}
            onClick={() => setLayout("grid")}
          >
            Grid
          </button>
          <button
            type="button"
            className="button secondary"
            aria-pressed={layout === "list"}
            onClick={() => setLayout("list")}
          >
            List
          </button>
        </div>
      </div>
      <ul
        className={`journey-badges journey-list journey-badges-${layout} ${animate ? "journey-badges-motion" : ""}`}
      >
        {visibleAwards.map(([id, row]) => (
          <li
            key={id}
            className={earned.has(id) ? "earned" : ""}
            data-category={categoryFor(id)}
          >
            <div className="journey-badge-art">
              <Art shape={row.shape} />
            </div>
            <strong>{row.title}</strong>
            <span className="journey-badge-status">
              {earned.has(id)
                ? `Collected ${labelDay(earned.get(id)!)}`
                : "Not collected yet"}
            </span>
            <details>
              <summary>Keepsake details</summary>
              <p>{row.rule}</p>
              <p>
                {earned.has(id)
                  ? `Earned ${labelDay(earned.get(id)!)}`
                  : `Earn this by: ${row.rule.toLowerCase()}.`}
              </p>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function MyJourney() {
  const { data, query, applied, busy, error, refresh, change } = useJourney();
  const [tab, setTab] = useState<Tab>("Overview");
  const initialRefreshStarted = useRef(false);
  useEffect(() => {
    if (data || busy || initialRefreshStarted.current) return;
    initialRefreshStarted.current = true;
    void refresh();
  }, [data, busy, refresh]);
  const workspaceMode = useWorkspaceMode((state) => state.mode);
  const connected = webWorkspace || workspaceMode === "connected";
  const sourceWorkspace = webWorkspace
    ? "Shared workspace"
    : connected
      ? "Connected workspace"
      : "Standalone workspace";
  const view = data && applied ? { data, query: applied, change } : null;
  const filters = view ? filterLabels(view.data, view.query) : [];
  const shape =
    tab === "Meditation"
      ? "moon"
      : tab === "Habits and Reading"
        ? "flower"
        : tab === "Achievement Galaxy" || tab === "Personal Goals"
          ? "star"
          : "orbit";
  return (
    <div className="journey-page">
      <header className="surface journey-hero">
        <div>
          <h1>My Journey</h1>
          <p>
            A memory book for the time you’ve spent learning, making, and caring
            for what matters.
          </p>
        </div>
        <Art shape={shape} />
      </header>
      <DateFilters
        key={`${query.period}:${query.start}:${query.end}:${!data}`}
        data={data}
        query={query}
        change={change}
      />
      <div
        className="journey-actions journey-tabs"
        role="group"
        aria-label="My Journey views"
      >
        {tabs.map((name) => (
          <button
            type="button"
            className="button secondary"
            key={name}
            aria-pressed={tab === name}
            onClick={() => setTab(name)}
          >
            {name}
          </button>
        ))}
      </div>
      {filters.length > 0 && (
        <div className="journey-actions">
          <span className="muted">{filters.join(" · ")}</span>
          <button
            className="text-link"
            type="button"
            onClick={() =>
              change({
                ...query,
                task: null,
                course: null,
                subject: null,
                skill: null,
              })
            }
          >
            Clear activity filters
          </button>
        </div>
      )}
      {error && <DataError error={error} retry={() => void refresh()} />}
      {error && data && (
        <p className="journey-report-note" role="status">
          Showing the last confirmed statistics. They may be out of date; report
          export and print are paused until a refresh succeeds.
        </p>
      )}
      {busy && (!view || applied !== query) && (
        <p className="surface loading" role="status">
          Updating your journey…
        </p>
      )}
      {view && applied === query && (
        <>
          {tab === "Overview" && (
            <>
              <Overview data={view.data} />
              {connected ? (
                <section className="surface journey-panel">
                  <h3>PC Activity stays on this device</h3>
                  <p className="muted">
                    Windows application-usage records are not included in this
                    connected progress report.
                  </p>
                </section>
              ) : (
                <ActivitySummary />
              )}
            </>
          )}
          {tab === "Focus and Productivity" && <Productivity {...view} />}
          {tab === "Study and Skills" && <Learning {...view} />}
          {tab === "Habits and Reading" && <Rituals data={view.data} />}
          {tab === "Meditation" && <Meditation data={view.data} />}
          {tab === "Personal Goals" && <Goals {...view} />}
          {tab === "Achievement Galaxy" && <Galaxy data={view.data} />}
          {tab === "Journey Timeline" && <JourneyTimeline data={view.data} />}
          {tab === "Reports" && (
            <JourneyReports
              key={`${view.data.start}:${view.data.end}:${JSON.stringify(view.query)}`}
              data={view.data}
              query={view.query}
              sourceWorkspace={sourceWorkspace}
              stale={Boolean(error)}
              allowPrivatePreview={!connected}
              setPeriod={(period) =>
                change({ ...query, period, start: null, end: null })
              }
            />
          )}
        </>
      )}
      {view && applied === query && (
        <p className="muted journey-foot">
          <CalendarDays size={16} /> Date filters apply to recorded activity.
          Upcoming dates and current statuses are labeled separately.{" "}
          <Moon size={15} />
          <Sparkles size={15} />
        </p>
      )}
    </div>
  );
}
