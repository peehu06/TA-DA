import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import {
  ArrowLeft,
  Clock3,
  Monitor,
  Moon,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { DataError, EmptyState } from "../components/State";
import {
  ActivityPrivacy,
  ActivityStatus,
} from "../features/activity/ActivityControls";
import {
  addDays,
  dateInput,
  dateRange,
  duration,
  useActivity,
  windowsActivity,
  type Application,
  type Category,
  type Period,
  type Query,
  type Report,
} from "../features/activity/activity-store";

const tabs = [
  ["overview", "Overview"],
  ["applications", "Applications"],
  ["timeline", "Timeline"],
  ["goals", "Digital Balance Goals"],
  ["privacy", "Privacy & Controls"],
] as const;

function Hero({ browser = false }: { browser?: boolean }) {
  return (
    <section className="surface activity-hero">
      <div className="form-stack">
        <p className="activity-eyebrow">
          <Sparkles size={15} aria-hidden="true" /> DIGITAL BALANCE
        </p>
        <h1>PC Activity</h1>
        <p>
          {browser
            ? "A private view of your computer time, available in the Windows desktop app."
            : "See how your computer time unfolds, at your own pace."}
        </p>
      </div>
      <div className="activity-illustration" aria-hidden="true">
        <Sparkles className="activity-stars" size={40} strokeWidth={1.1} />
        <Monitor className="activity-monitor" size={108} strokeWidth={1.05} />
        <Moon className="activity-moon" size={29} strokeWidth={1.25} />
      </div>
    </section>
  );
}

export function ActivityAvailability() {
  return (
    <>
      <Hero browser />
      <section
        className="surface form-stack activity-availability"
        aria-labelledby="activity-availability-title"
      >
        <h2 id="activity-availability-title">
          <ShieldCheck size={20} aria-hidden="true" /> Available on Windows
          desktop
        </h2>
        <p>
          Browsers can’t see which other installed applications you use. In the
          Windows edition, you can opt in to foreground app tracking, active and
          idle summaries, and gentle screen-break reminders.
        </p>
        <p className="muted">
          PC Activity stays on the Windows device that recorded it. Your usual
          TA-DA web features, including tasks, Star Garden, and My Journey, are
          available here.
        </p>
        <p className="muted">
          Windows stores activity in a separate encrypted local database. The
          browser edition cannot read that database or collect activity from
          other apps. Tracking is off by default and requires your consent in
          the Windows app.
        </p>
        <div className="activity-actions">
          <Link className="button secondary" to="/">
            <ArrowLeft size={16} /> My Universe
          </Link>
          <Link className="button secondary" to="/privacy">
            Privacy and data notes
          </Link>
        </div>
      </section>
    </>
  );
}

const dateLabel = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});
const timeLabel = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
});

function Chart({ periods }: { periods: Period[] }) {
  const max = Math.max(
    1,
    ...periods.map((period) => period.activeMs + period.idleMs),
  );
  return (
    <>
      <ul className="activity-chart" aria-label="Daily active and idle usage">
        {periods.map((period) => (
          <li key={period.start}>
            <div className="activity-bar" aria-hidden="true">
              <span style={{ height: `${(period.activeMs / max) * 100}%` }} />
              <span style={{ height: `${(period.idleMs / max) * 100}%` }} />
            </div>
            <small>{dateLabel.format(period.start)}</small>
            <span className="sr-only">
              {duration(period.activeMs)} active, {duration(period.idleMs)} idle
            </span>
          </li>
        ))}
      </ul>
      <p className="activity-legend">
        <span>Active</span>
        <span>Idle</span>
      </p>
      <details>
        <summary>View daily totals</summary>
        <ul className="activity-list">
          {[...periods].reverse().map((period) => (
            <li key={period.start}>
              <span>{dateLabel.format(period.start)}</span>
              <span>
                {duration(period.activeMs)} active · {duration(period.idleMs)}{" "}
                idle
              </span>
            </li>
          ))}
        </ul>
      </details>
    </>
  );
}

function CategoryForm({ category }: { category?: Category }) {
  const apply = useActivity((state) => state.apply);
  const busy = useActivity((state) => state.busy);
  const [name, setName] = useState(category?.name ?? "");
  const [color, setColor] = useState(category?.color ?? "#a78bfa");
  return (
    <form
      className="activity-fields"
      onSubmit={async (event) => {
        event.preventDefault();
        if (
          (await apply({
            type: "category",
            id: category?.id ?? null,
            name,
            color,
          })) &&
          !category
        )
          setName("");
      }}
    >
      <label>
        {category ? "Category name" : "New category name"}
        <input
          required
          maxLength={40}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <label>
        Color
        <input
          type="color"
          value={color}
          onChange={(event) => setColor(event.target.value)}
        />
      </label>
      <button className="button secondary" disabled={busy}>
        {category ? "Save category" : "Add category"}
      </button>
    </form>
  );
}

function ApplicationRow({
  app,
  categories,
  totalActive,
}: {
  app: Application;
  categories: Category[];
  totalActive: number;
}) {
  const apply = useActivity((state) => state.apply);
  const busy = useActivity((state) => state.busy);
  const share =
    totalActive > 0 ? Math.min(100, (app.duration / totalActive) * 100) : 0;
  return (
    <li className="activity-application-row">
      <div className="activity-application-summary">
        <span>
          <strong>{app.name}</strong>
          <small>
            {duration(app.duration)} · {Math.round(share)}% of active time
          </small>
        </span>
        <div
          className="activity-application-meter"
          role="meter"
          aria-label={`${app.name} share of active time`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(share)}
        >
          <span style={{ width: `${share}%` }} />
        </div>
      </div>
      <label>
        <span className="sr-only">Category for {app.name}</span>
        <select
          disabled={busy}
          value={app.categoryId}
          onChange={(event) => {
            const destination = event.target.value;
            void apply({
              type: "assign",
              application: app.id,
              category:
                destination === "00000000-0000-4000-8000-000000000008"
                  ? null
                  : destination,
            });
          }}
        >
          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </select>
      </label>
    </li>
  );
}

function Goals({ report }: { report: Report | null }) {
  const [title, setTitle] = useState("");
  const { apply, busy } = useActivity();
  return (
    <section className="surface form-stack">
      <h2>Digital balance goals</h2>
      <p className="muted">
        Set a personal intention, like planning a screen break or checking how
        computer time fits with your focus sessions. Mark it complete when
        you’re ready.
      </p>
      <form
        className="activity-fields"
        onSubmit={async (event) => {
          event.preventDefault();
          if (await apply({ type: "saveGoal", title })) setTitle("");
        }}
      >
        <label>
          Your intention
          <input
            required
            maxLength={120}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <button className="button primary" disabled={busy}>
          Add goal
        </button>
      </form>
      {report?.goals.length ? (
        <ul className="activity-list">
          {report.goals.map((goal) => (
            <li key={goal.id}>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={goal.completed}
                  disabled={busy}
                  onChange={(event) =>
                    void apply({
                      type: "completeGoal",
                      id: goal.id,
                      completed: event.target.checked,
                    })
                  }
                />{" "}
                {goal.title}
              </label>
              <button
                className="button secondary"
                disabled={busy}
                aria-label={`Remove goal ${goal.title}`}
                onClick={() => void apply({ type: "deleteGoal", id: goal.id })}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Your intentions will appear here.</p>
      )}
    </section>
  );
}

function useReport(query: Query | null) {
  const request = useActivity((state) => state.report);
  const revision = useActivity((state) => state.revision);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!query) return;
    const currentQuery = query;
    let cancelled = false;
    function refresh() {
      void request(currentQuery).then(
        (data) => {
          if (!cancelled) {
            setReport(data);
            setError(null);
          }
        },
        (error: unknown) => {
          if (!cancelled)
            setError(
              typeof error === "string" ? error : "Could not load PC Activity.",
            );
        },
      );
    }
    refresh();
    const timer = window.setInterval(() => {
      if (
        !document.hidden &&
        useActivity.getState().status?.mode === "tracking"
      )
        refresh();
    }, 20_000);
    window.addEventListener("focus", refresh);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [query, revision, request]);
  return { report: query ? report : null, error };
}

function DesktopActivity() {
  const [params, setParams] = useSearchParams();
  const tab = tabs.find(([id]) => id === params.get("tab"))?.[0] ?? "overview";
  const today = dateInput(new Date());
  const [from, setFrom] = useState(() => dateInput(addDays(new Date(), -6)));
  const [to, setTo] = useState(today);
  const [application, setApplication] = useState("");
  const [category, setCategory] = useState("");
  const [kind, setKind] = useState<Query["kind"]>(null);
  const actionError = useActivity((state) => state.error);
  const query = useMemo(() => {
    const range = dateRange(from, to);
    return (
      range && {
        ...range,
        application: application || null,
        category: category || null,
        kind,
      }
    );
  }, [from, to, application, category, kind]);
  const todayQuery = useMemo(() => {
    const range = dateRange(today, today);
    return range && { ...range, application: null, category: null, kind: null };
  }, [today]);
  const { report, error } = useReport(query);
  const { report: current } = useReport(todayQuery);
  const recent = report?.periods.slice(-7) ?? [];
  const filters = (
    <section className="surface form-stack">
      <h2>Report range</h2>
      <div className="activity-actions">
        {[1, 7, 30].map((days) => (
          <button
            className="button secondary"
            key={days}
            onClick={() => {
              setFrom(dateInput(addDays(new Date(), 1 - days)));
              setTo(today);
            }}
          >
            {days === 1 ? "Today" : `Last ${days} days`}
          </button>
        ))}
      </div>
      <div className="activity-fields">
        <label>
          From{" "}
          <input
            type="date"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
          />
        </label>
        <label>
          Through{" "}
          <input
            type="date"
            value={to}
            onChange={(event) => setTo(event.target.value)}
          />
        </label>
        <label>
          Application{" "}
          <select
            value={application}
            onChange={(event) => setApplication(event.target.value)}
          >
            <option value="">All applications</option>
            {current?.applications.map((app) => (
              <option key={app.id} value={app.id}>
                {app.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Category{" "}
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            <option value="">All categories</option>
            {current?.categories.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Activity type{" "}
          <select
            value={kind ?? ""}
            onChange={(event) => {
              const value = event.target.value;
              setKind(value === "active" || value === "idle" ? value : null);
            }}
          >
            <option value="">Active and idle</option>
            <option value="active">Active only</option>
            <option value="idle">Idle only</option>
          </select>
        </label>
      </div>
      {!query && <p role="status">Choose a date range of up to 367 days.</p>}
    </section>
  );
  return (
    <>
      <Hero />
      <section
        className="surface activity-status-panel"
        aria-label="Tracking controls"
      >
        <div>
          <p className="activity-status-kicker">
            YOUR DEVICE · PRIVATE BY DESIGN
          </p>
          <h2>Tracking controls</h2>
          <p className="muted">
            Collection is optional. Pause, stop, or withdraw consent whenever
            you like.
          </p>
        </div>
        <ActivityStatus />
      </section>
      <nav className="activity-tabs" aria-label="PC Activity views">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            className={`button ${id === tab ? "primary" : "secondary"}`}
            aria-pressed={id === tab}
            onClick={() => setParams(id === "overview" ? {} : { tab: id })}
          >
            {label}
          </button>
        ))}
      </nav>
      {actionError && tab !== "overview" && tab !== "privacy" && (
        <DataError error={actionError} />
      )}
      {error && <DataError error={error} />}
      {tab === "overview" && (
        <>
          <section className="surface form-stack">
            <h2>Today on this PC</h2>
            {current && (
              <dl className="activity-metrics">
                <div>
                  <dt>Active time</dt>
                  <dd>{duration(current.activeMs)}</dd>
                </div>
                <div>
                  <dt>Idle time</dt>
                  <dd>{duration(current.idleMs)}</dd>
                </div>
                <div>
                  <dt>Applications used</dt>
                  <dd>{current.appCount}</dd>
                </div>
              </dl>
            )}
            <p className="muted">
              Computer activity and recorded focus are measured separately. They
              can overlap.
            </p>
            <Link className="text-link" to="/focus">
              Compare with Star Garden
            </Link>
          </section>
        </>
      )}
      {["overview", "applications", "timeline"].includes(tab) && filters}
      {tab === "overview" && report && (
        <section className="surface form-stack">
          <h2>
            {report.periods.length > 7
              ? "Latest seven days in range"
              : "Daily usage"}
          </h2>
          {report.activeMs || report.idleMs ? (
            <Chart periods={recent} />
          ) : (
            <EmptyState title="No activity in this range">
              Turn on tracking or choose another date range.
            </EmptyState>
          )}
          <p className="muted">
            Selected range · {duration(report.activeMs)} active ·{" "}
            {duration(report.idleMs)} idle
          </p>
        </section>
      )}
      {tab === "applications" && (
        <div className="form-stack">
          <section className="surface form-stack">
            <h2>Application usage</h2>
            {report?.applications.length ? (
              <ul className="activity-list">
                {report.applications.map((app) => (
                  <ApplicationRow
                    app={app}
                    categories={report.categories}
                    totalActive={report.activeMs}
                    key={app.id}
                  />
                ))}
              </ul>
            ) : (
              <EmptyState title="No applications in this view">
                Use an application while tracking or adjust the filters.
              </EmptyState>
            )}
          </section>
          <section className="surface form-stack">
            <h2>Application categories</h2>
            <CategoryForm />
            {current?.categories.map((item) => (
              <details key={item.id}>
                <summary>
                  <span
                    className="activity-swatch"
                    style={{ backgroundColor: item.color }}
                  />
                  {item.name}
                </summary>
                <CategoryForm
                  category={item}
                  key={`${item.name}${item.color}`}
                />
              </details>
            ))}
          </section>
        </div>
      )}
      {tab === "timeline" && (
        <section className="surface form-stack">
          <h2>
            <Clock3 size={20} aria-hidden="true" /> Recent activity
          </h2>
          {report?.timeline.length ? (
            <ul className="activity-list">
              {report.timeline.map((entry) => (
                <li key={entry.id}>
                  <span>
                    <span
                      className="activity-swatch"
                      style={{ backgroundColor: entry.color ?? "var(--muted)" }}
                    />
                    {entry.name ?? "Idle"}
                  </span>
                  <span>
                    {dateLabel.format(entry.start)} ·{" "}
                    {timeLabel.format(entry.start)}–
                    {timeLabel.format(entry.end)} ·{" "}
                    {duration(entry.end - entry.start)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No saved activity in this range">
              New active and idle intervals appear here when they’re saved.
            </EmptyState>
          )}
        </section>
      )}
      {tab === "goals" && <Goals report={current} />}
      {tab === "privacy" && <ActivityPrivacy report={current} />}
    </>
  );
}

export function PCActivity() {
  return windowsActivity ? <DesktopActivity /> : <ActivityAvailability />;
}
