import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  changeMonth,
  labelDay,
  monthDays,
  shiftDay,
  weekDays,
  weekdayNames,
} from "../rituals/calendar";
import { formatValue } from "../planner/planner-store";
import { families } from "./report";
import type { Activity, Breakdown, DayTotals, Snapshot } from "./journey-store";

export function Art({
  shape = "orbit",
}: {
  shape?: "star" | "moon" | "flower" | "orbit";
}) {
  return (
    <svg
      className="journey-art"
      viewBox="0 0 100 82"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M13 19l2 6 6 2-6 2-2 6-2-6-6-2 6-2ZM83 50l2 7 7 2-7 2-2 7-2-7-7-2 7-2Z"
        fill="currentColor"
      />
      <circle cx="76" cy="16" r="2.5" fill="currentColor" />
      <circle cx="24" cy="70" r="2" fill="currentColor" />
      {shape === "star" && (
        <path
          d="M50 12l8 20 22 2-16 13 5 23-19-11-19 11 5-23-16-13 22-2Z"
          fill="currentColor"
          opacity=".85"
        />
      )}
      {shape === "moon" && (
        <path
          d="M56 13C26 7 14 42 34 58c11 10 27 9 39 0-22 1-36-15-29-32 3-6 7-10 12-13Z"
          fill="currentColor"
        />
      )}
      {shape === "flower" && (
        <>
          <path
            d="M50 57v19m0-7q-14-11-20-6 5 8 20 10m0-6q10-13 20-8-3 8-20 12"
            stroke="currentColor"
            strokeWidth="2"
          />
          <path
            d="M50 21c13-17 27-6 21 6 21 6 12 24-2 24-4 15-20 18-26 5-20 5-31-15-16-24-4-16 13-21 23-11Z"
            fill="currentColor"
          />
          <circle cx="51" cy="39" r="6.5" fill="#f8e5b5" />
        </>
      )}
      {shape === "orbit" && (
        <>
          <ellipse
            cx="50"
            cy="41"
            rx="39"
            ry="15"
            transform="rotate(-31 50 41)"
            stroke="currentColor"
            strokeWidth="2"
          />
          <circle cx="50" cy="41" r="20" fill="currentColor" opacity=".65" />
          <path d="M50 26l3 12 12 3-12 3-3 12-3-12-12-3 12-3Z" fill="#fff1d9" />
        </>
      )}
    </svg>
  );
}

type Location = { id: string; title: string };
export function OptionList({
  label,
  value,
  options,
  choose,
}: {
  label: string;
  value: string | null;
  options: Location[];
  choose: (value: string | null) => void;
}) {
  return (
    <label>
      {label}
      <select
        value={value ?? ""}
        onChange={(event) => choose(event.target.value || null)}
      >
        <option value="">All</option>
        {value && !options.some((row) => row.id === value) && (
          <option value={value}>Removed item</option>
        )}
        {options.map((row) => (
          <option key={row.id} value={row.id}>
            {row.title}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Bars({
  title,
  unit,
  rows,
}: {
  title: string;
  unit: string;
  rows: Breakdown[];
}) {
  const max = Math.max(0, ...rows.map((row) => row.value));
  return (
    <section className="surface journey-panel">
      <h3>{title}</h3>
      {rows.length === 0 ? (
        <p className="muted">No matching records in this period.</p>
      ) : (
        <ul className="journey-list journey-bars">
          {rows.map((row) => (
            <li key={row.label}>
              <div>
                <strong>{row.label}</strong>
                <span>
                  {formatValue(row.value)} {unit}
                </span>
              </div>
              <progress
                value={row.value}
                max={max || 1}
                aria-label={`${row.label}, ${unit}`}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const blank: DayTotals = {
  tasks: 0,
  focusMinutes: 0,
  studyMinutes: 0,
  practiceMinutes: 0,
  meditationMinutes: 0,
  readingMinutes: 0,
  pages: 0,
  habits: 0,
  hobbies: 0,
};
const dayCount = (a: string, b: string) =>
  Math.round(
    (Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000,
  ) + 1;
export function trend(
  data: Pick<Snapshot, "start" | "end" | "dates">,
  metric: keyof DayTotals,
  weekly: boolean,
) {
  const count = dayCount(data.start, data.end);
  const size = count > 1000 ? "month" : weekly || count > 90 ? "week" : "day";
  const key = (day: string) =>
    size === "month"
      ? `${day.slice(0, 7)}-01`
      : size === "week"
        ? weekDays(day)[0]
        : day;
  const rows = new Map<string, number>();
  const step = (date: string) =>
    size === "month"
      ? changeMonth(date, 1)
      : shiftDay(date, size === "week" ? 7 : 1);
  for (let date = key(data.start); date <= data.end; date = step(date)) {
    rows.set(date, 0);
  }
  for (const [day, totals] of Object.entries(data.dates)) {
    const bucket = key(day);
    if (rows.has(bucket))
      rows.set(bucket, (rows.get(bucket) ?? 0) + (totals ?? blank)[metric]);
  }
  return { size, rows: [...rows].map(([day, value]) => ({ day, value })) };
}

export function Trend({
  data,
  title,
  metric,
  unit,
}: {
  data: Snapshot;
  title: string;
  metric: keyof DayTotals;
  unit: string;
}) {
  const [weekly, setWeekly] = useState(false);
  const { rows, size } = trend(data, metric, weekly);
  const max = Math.max(0, ...rows.map((row) => row.value));
  const points = rows.map(
    (row, i) =>
      `${rows.length === 1 ? 300 : 22 + (556 * i) / (rows.length - 1)},${128 - (max ? (112 * row.value) / max : 0)}`,
  );
  return (
    <section className="surface journey-panel">
      <header>
        <div>
          <h3>{title}</h3>
          <p className="muted">
            {unit} per {size}
          </p>
        </div>
        <button
          type="button"
          className="button secondary"
          aria-pressed={weekly}
          onClick={() => setWeekly(!weekly)}
        >
          Group by week
        </button>
      </header>
      {max === 0 ? (
        <p className="muted">No matching activity in this period.</p>
      ) : (
        <>
          <svg
            className="journey-chart"
            viewBox="0 0 600 145"
            role="img"
            aria-label={`${title}, ${unit} per ${size}, 0 to ${formatValue(max)} ${unit} in the selected reporting period`}
            preserveAspectRatio="none"
          >
            <path
              d="M22 16H578 M22 72H578 M22 128H578"
              stroke="currentColor"
              opacity=".27"
            />
            <polyline
              points={points.join(" ")}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
            {points.length === 1 && (
              <circle cx="300" cy="16" r="4" fill="var(--accent)" />
            )}
          </svg>
          <div className="journey-axis">
            <span>{labelDay(data.start)}</span>
            <span>
              0–{formatValue(max)} {unit}
            </span>
            <span>{labelDay(data.end)}</span>
          </div>
        </>
      )}
      <details>
        <summary>View {size} totals in a table</summary>
        <table className="journey-table">
          <caption>
            {title} · {unit} by {size} for {labelDay(data.start)} through{" "}
            {labelDay(data.end)}
          </caption>
          <thead>
            <tr>
              <th scope="col">
                {size === "week"
                  ? "Week starting"
                  : size === "month"
                    ? "Month"
                    : "Date"}
              </th>
              <th scope="col">{unit}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.day}>
                <td>
                  {size === "month"
                    ? labelDay(row.day, { month: "long", year: "numeric" })
                    : labelDay(row.day)}
                </td>
                <td>{formatValue(row.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}

export function History({ title, rows }: { title: string; rows: Activity[] }) {
  const [limit, setLimit] = useState(12);
  return (
    <section className="surface journey-panel">
      <h3>{title}</h3>
      {rows.length === 0 ? (
        <p className="muted">No recorded activity for this selection.</p>
      ) : (
        <ul className="journey-list">
          {rows.slice(0, limit).map((row, index) => (
            <li key={`${row.family}:${row.id}:${index}`}>
              <strong>{row.title ?? families[row.family] ?? row.family}</strong>
              <br />
              <small>
                {labelDay(row.day)} · {families[row.family] ?? row.family}
                {row.duration > 0 ? ` · ${formatValue(row.duration)} min` : ""}
                {row.family === "reading" && row.quantity > 0
                  ? ` · ${row.quantity} pages`
                  : ""}
              </small>
            </li>
          ))}
        </ul>
      )}
      {rows.length > limit && (
        <button
          type="button"
          className="button secondary journey-fit"
          onClick={() => setLimit(limit + 24)}
        >
          Show more ({rows.length - limit})
        </button>
      )}
    </section>
  );
}

const calendarFilters = {
  all: "All recorded activities",
  tasks: "Tasks",
  study: "Study",
  practice: "Skills",
  focus: "Focus",
  reading: "Reading",
  meditation: "Meditation",
  hobby: "Hobbies",
  habits: "Habits",
} as const;
const included: Record<string, string[]> = {
  study: ["study", "topics", "chapters", "revisions"],
  practice: ["practice", "skillMilestones"],
  reading: ["reading", "books"],
  hobby: ["hobby", "hobbyMilestones"],
};
export function ActivityCalendar({
  data,
  meditation = false,
}: {
  data: Snapshot;
  meditation?: boolean;
}) {
  const [requested, setRequested] = useState(data.end);
  const selected =
    requested < data.start
      ? data.start
      : requested > data.end
        ? data.end
        : requested;
  const [filter, setFilter] = useState<keyof typeof calendarFilters>(
    meditation ? "meditation" : "all",
  );
  const byDate = new Map<string, Activity[]>();
  const canon = new Map<string, Activity>();
  const sessionTypes = new Set([
    "focus",
    "study",
    "practice",
    "reading",
    "hobby",
    "meditation",
  ]);
  const entries =
    filter !== "all"
      ? data.history
      : data.history
          .filter((entry) => {
            if (!sessionTypes.has(entry.family)) return true;
            if (!canon.has(entry.id) || entry.family === "focus")
              canon.set(entry.id, entry);
            return false;
          })
          .concat([...canon.values()]);
  for (const entry of entries) {
    if (
      filter !== "all" &&
      !(included[filter] ?? [filter]).includes(entry.family)
    )
      continue;
    const rows = byDate.get(entry.day);
    if (rows) rows.push(entry);
    else byDate.set(entry.day, [entry]);
  }
  const previous = selected.slice(0, 7) > data.start.slice(0, 7);
  const next = selected.slice(0, 7) < data.end.slice(0, 7);
  return (
    <>
      <section className="surface journey-panel">
        <header>
          <div>
            <h3>
              {meditation
                ? "Meditation calendar"
                : "Celestial activity calendar"}
            </h3>
            <p className="muted">
              {labelDay(selected, { month: "long", year: "numeric" })}
            </p>
          </div>
          <div className="journey-actions">
            <button
              type="button"
              className="icon-button"
              disabled={!previous}
              onClick={() => setRequested(changeMonth(selected, -1))}
              aria-label="Previous calendar month"
            >
              <ChevronLeft size={18} />
            </button>
            <button
              type="button"
              className="icon-button"
              disabled={!next}
              onClick={() => setRequested(changeMonth(selected, 1))}
              aria-label="Next calendar month"
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </header>
        {!meditation && (
          <label className="journey-fit">
            Calendar activity
            <select
              value={filter}
              onChange={(event) =>
                setFilter(event.target.value as keyof typeof calendarFilters)
              }
            >
              {Object.entries(calendarFilters).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="journey-calendar">
          {weekdayNames.map((name) => (
            <small key={name}>{name.slice(0, 3)}</small>
          ))}
          {monthDays(selected).map((day) => {
            const count = byDate.get(day)?.length ?? 0;
            return (
              <button
                type="button"
                key={day}
                aria-pressed={day === selected}
                aria-current={day === data.today ? "date" : undefined}
                aria-label={`${labelDay(day)}, ${count ? `${count} records` : "no records"}`}
                disabled={
                  day < data.start ||
                  day > data.end ||
                  day.slice(0, 7) !== selected.slice(0, 7)
                }
                data-level={Math.min(3, count)}
                onClick={() => setRequested(day)}
              >
                {Number(day.slice(-2))}
                <span aria-hidden="true">
                  {count === 0 ? "·" : meditation ? "☾" : count > 2 ? "✿" : "✦"}
                </span>
              </button>
            );
          })}
        </div>
        <p className="muted">Brighter tiles have more records.</p>
      </section>
      <History
        key={selected + filter}
        title={labelDay(selected)}
        rows={byDate.get(selected) ?? []}
      />
    </>
  );
}
