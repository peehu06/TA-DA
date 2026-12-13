import { useState } from "react";
import { createPortal } from "react-dom";
import { Download, Printer } from "lucide-react";
import { message } from "../../services/storage";
import { webWorkspace } from "../../services/web-workspace";
import { formatValue } from "../planner/planner-store";
import {
  awards,
  filterLabels,
  habitRows,
  measures,
  rangeLabel,
  reportRows,
  toCsv,
} from "./report";
import {
  journeyStorage,
  type PrivateChoice,
  type PrivateEntry,
  type Query,
  type Snapshot,
} from "./journey-store";

const privateLabels = {
  planner: "Planner reflections",
  journal: "Little Star journal entries",
  mood: "Meditation and Little Star mood check-ins",
} as const;
const none: PrivateChoice = { planner: false, journal: false, mood: false };
const sections: Record<string, string[]> = {
  Tasks: ["tasks"],
  Focus: ["focusSessions", "focusMinutes"],
  "Study and skills": [
    "studySessions",
    "studyMinutes",
    "topics",
    "revisions",
    "practiceMinutes",
    "skillMilestones",
  ],
  "Reading and hobbies": [
    "readingSessions",
    "readingMinutes",
    "pages",
    "books",
    "hobbySessions",
    "hobbyMilestones",
  ],
  Meditation: ["meditationSessions", "meditationMinutes", "meditationDays"],
  Habits: ["habitCompletions"],
};

export function JourneyReports({
  data,
  query,
  setPeriod,
  sourceWorkspace,
  stale = false,
  allowPrivatePreview = true,
}: {
  data: Snapshot;
  query: Query;
  setPeriod: (period: Query["period"]) => void;
  sourceWorkspace: string;
  stale?: boolean;
  allowPrivatePreview?: boolean;
}) {
  const [choices, setChoices] = useState(none);
  const [loaded, setLoaded] = useState<PrivateEntry[]>([]);
  const [included, setIncluded] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [working, setWorking] = useState(false);
  async function include() {
    setWorking(true);
    setError("");
    try {
      setLoaded(
        await journeyStorage.privateEntries(data.start, data.end, choices),
      );
      setIncluded(true);
    } catch (error) {
      setError(message(error));
    } finally {
      setWorking(false);
    }
  }
  async function download() {
    setWorking(true);
    setError("");
    setStatus("");
    try {
      const name = await journeyStorage.csv(
        `ta-da-journey-${data.start}-to-${data.end}.csv`,
        toCsv(reportRows(data, sourceWorkspace)),
      );
      if (name) setStatus(`CSV ready · ${name}`);
    } catch (error) {
      setError(message(error));
    } finally {
      setWorking(false);
    }
  }
  return (
    <>
      <section className="surface journey-panel journey-screen-controls">
        <header>
          <div>
            <h2>Reports</h2>
            <p className="muted">
              {sourceWorkspace} · {rangeLabel(data.start, data.end)}
            </p>
          </div>
          <div className="journey-actions">
            <button
              type="button"
              className="button secondary"
              onClick={() => setPeriod("week")}
            >
              Current week
            </button>
            <button
              type="button"
              className="button secondary"
              onClick={() => setPeriod("month")}
            >
              Current month
            </button>
          </div>
        </header>
        <p className="journey-report-note" role="note">
          Temporary preview · generated from the selected date range and
          filters. It is not saved automatically.
        </p>
        {stale && (
          <p className="journey-report-note" role="status">
            This is the last confirmed snapshot. Refresh the workspace before
            exporting or printing it.
          </p>
        )}
        <label>
          Report reflection (optional)
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            maxLength={12000}
            rows={4}
          />
        </label>
        {allowPrivatePreview ? (
          <details>
            <summary>Preview private content</summary>
            <p className="muted">
              Preview the categories you select on this screen. Use a
              password-protected backup to keep a copy of private records.
            </p>
            <fieldset className="journey-list" disabled={working || stale}>
              <legend>Private categories for this preview</legend>
              {Object.entries(privateLabels).map(([key, label]) => (
                <label className="journey-check" key={key}>
                  <input
                    type="checkbox"
                    checked={choices[key as keyof PrivateChoice]}
                    onChange={(event) => {
                      setChoices({ ...choices, [key]: event.target.checked });
                      setLoaded([]);
                      setIncluded(false);
                    }}
                  />
                  {label}
                </label>
              ))}
            </fieldset>
            <button
              type="button"
              className="button secondary"
              disabled={
                working || stale || !Object.values(choices).some(Boolean)
              }
              onClick={() => void include()}
            >
              Preview selected content
            </button>
            {included && (
              <p role="status">
                {loaded.length} private{" "}
                {loaded.length === 1 ? "entry" : "entries"} included.
              </p>
            )}
          </details>
        ) : (
          <p className="muted">
            Private-content previews are unavailable in Connected Windows.
            Journals, reflections, and mood records stay on this device.
          </p>
        )}
        <div className="journey-actions">
          <button
            className="button primary"
            type="button"
            disabled={working || stale}
            onClick={() => void download()}
          >
            <Download size={17} />
            {webWorkspace ? "Download CSV" : "Save CSV"}
          </button>
          <button
            className="button secondary"
            type="button"
            disabled={working || stale}
            onClick={() => {
              setError("");
              void journeyStorage
                .print()
                .catch((error) => setError(message(error)));
            }}
          >
            <Printer size={17} />
            Print / Save as PDF
          </button>
        </div>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        {status && <p role="status">{status}</p>}
        <p className="muted">
          CSV and print include progress totals for the selected dates and
          filters. Full records are available through an encrypted backup.
        </p>
      </section>
      <ReportPreview
        data={data}
        query={query}
        draft={draft}
        loaded={loaded}
        sourceWorkspace={sourceWorkspace}
      />
      {createPortal(
        <ReportPreview
          data={data}
          query={query}
          draft=""
          loaded={[]}
          sourceWorkspace={sourceWorkspace}
          printing
        />,
        document.body,
      )}
    </>
  );
}

function ReportPreview({
  data,
  query,
  draft,
  loaded,
  sourceWorkspace,
  printing = false,
}: {
  data: Snapshot;
  query: Query;
  draft: string;
  loaded: PrivateEntry[];
  sourceWorkspace: string;
  printing?: boolean;
}) {
  const filters = printing ? [] : filterLabels(data, query);
  const habits = habitRows(data);
  const achievements = data.achievements.filter(
    (row) => row.day >= data.start && row.day <= data.end,
  );
  return (
    <article
      className={
        printing
          ? "journey-print-report"
          : "surface journey-panel journey-report-preview"
      }
      aria-label={printing ? undefined : "Report preview"}
    >
      <header>
        <div>
          <h2>My Journey · Progress report</h2>
          <p>{sourceWorkspace}</p>
          <p>{rangeLabel(data.start, data.end)}</p>
          {filters.length > 0 && <p>{filters.join(" · ")}</p>}
        </div>
      </header>
      {Object.entries(sections).map(([heading, metrics]) => (
        <section key={heading}>
          <h3>{heading}</h3>
          <dl>
            {metrics.map((key) => (
              <div key={key}>
                <dt>{measures[key]}</dt>
                <dd>{formatValue(data.totals[key] ?? 0)}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      {habits.length > 0 && (
        <section>
          <h3>Habit consistency</h3>
          <ul>
            {habits.map((row, index) => (
              <li key={row.id}>
                {printing ? `Habit ${index + 1}` : row.name} ·{" "}
                {row.rate === null
                  ? "No closed scheduled days"
                  : `${row.completed} of ${row.scheduled} scheduled days complete (${row.rate}%)`}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h3>Personal goals</h3>
        {data.plans.length === 0 ? (
          <p>No plans overlap this period.</p>
        ) : (
          <ul>
            {data.plans.flatMap((plan, planIndex) =>
              plan.goals.map((goal, goalIndex) => (
                <li key={goal.id}>
                  {printing
                    ? `Plan ${planIndex + 1}, goal ${goalIndex + 1}`
                    : `${plan.title} · ${goal.title}`}{" "}
                  · {formatValue(goal.periodValue)} {printing ? "" : goal.unit}{" "}
                  in this period
                </li>
              )),
            )}
          </ul>
        )}
      </section>
      <section>
        <h3>Recent achievements</h3>
        {achievements.length === 0 ? (
          <p>No new achievements in this period.</p>
        ) : (
          <ul>
            {achievements.map((row) => (
              <li key={row.id}>
                {awards[row.id]?.title ?? row.id} · {row.day}
              </li>
            ))}
          </ul>
        )}
      </section>
      {draft.trim() && (
        <section>
          <h3>Report reflection</h3>
          <p className="journey-preserve">{draft}</p>
        </section>
      )}
      {loaded.length > 0 && (
        <section>
          <h3>Selected private content</h3>
          {loaded.map((row, index) => (
            <div className="journey-private-row" key={index}>
              <strong>
                {row.kind} · {row.day}
              </strong>
              <p className="journey-preserve">{row.text}</p>
            </div>
          ))}
        </section>
      )}
    </article>
  );
}
