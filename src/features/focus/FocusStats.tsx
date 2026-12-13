import {
  ChartNoAxesColumn,
  ChevronLeft,
  ChevronRight,
  History,
} from "lucide-react";
import { EmptyState } from "../../components/State";
import { dueDate, fullDate, shortDay } from "../tasks/task-dates";
import type { FocusSnapshot } from "./focus-service";
import { durationLabel, HISTORY_PAGE_SIZE } from "./focus-time";

export function FocusActivity({
  dailyMinutes,
  days,
}: {
  dailyMinutes: number[];
  days: number[];
}) {
  const max = Math.max(1, ...dailyMinutes);
  const weekly = dailyMinutes.reduce((sum, minutes) => sum + minutes, 0);
  const today = dailyMinutes[6] ?? 0;
  return (
    <section
      className="surface focus-detail-card"
      aria-labelledby="focus-activity"
    >
      <div className="card-heading">
        <div>
          <h2 id="focus-activity">
            <ChartNoAxesColumn size={20} /> Focus activity
          </h2>
          <p>Completed focus time over the last seven days</p>
        </div>
      </div>
      <div className="focus-totals">
        <div>
          <strong>{durationLabel(today)}</strong>
          <span>Today</span>
        </div>
        <div>
          <strong>{durationLabel(weekly)}</strong>
          <span>Last 7 days</span>
        </div>
      </div>
      <ol className="week-chart" aria-label="Focus minutes by day">
        {dailyMinutes.map((minutes, index) => (
          <li
            key={days[index]}
            aria-label={`${fullDate.format(days[index])}, ${durationLabel(minutes)}`}
          >
            <small aria-hidden="true">{minutes}</small>
            <div className="chart-track" aria-hidden="true">
              <div style={{ height: `${(minutes / max) * 100}%` }} />
            </div>
            <span>{shortDay.format(days[index])}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function FocusHistory({
  snapshot,
  busy,
  changePage,
}: {
  snapshot: FocusSnapshot;
  busy: boolean;
  changePage: (page: number) => void;
}) {
  const { history, historyPage, stars } = snapshot;
  return (
    <section
      className="surface focus-detail-card"
      aria-labelledby="focus-history"
    >
      <div className="card-heading">
        <div>
          <h2 id="focus-history">
            <History size={20} /> Session history
          </h2>
          <p>Completed focus sessions</p>
        </div>
      </div>
      {history.length ? (
        <>
          <ul className="focus-history">
            {history.map((session) => (
              <li key={session.id}>
                <div>
                  <strong>
                    {session.taskTitle ??
                      session.learningTitle ??
                      "Focus session"}
                  </strong>
                  {session.taskTitle && session.learningTitle && (
                    <small>{session.learningTitle}</small>
                  )}
                  <span>{dueDate.format(session.completedAt)}</span>
                </div>
                <span className="focus-pill">
                  {durationLabel(session.durationMinutes)}
                </span>
              </li>
            ))}
          </ul>
          {stars > HISTORY_PAGE_SIZE && (
            <div className="focus-pagination">
              <span>
                Page {historyPage + 1} of {Math.ceil(stars / HISTORY_PAGE_SIZE)}
              </span>
              <button
                className="icon-button"
                aria-label="Newer sessions"
                disabled={busy || historyPage === 0}
                onClick={() => changePage(historyPage - 1)}
              >
                <ChevronLeft size={18} />
              </button>
              <button
                className="icon-button"
                aria-label="Older sessions"
                disabled={
                  busy || (historyPage + 1) * HISTORY_PAGE_SIZE >= stars
                }
                onClick={() => changePage(historyPage + 1)}
              >
                <ChevronRight size={18} />
              </button>
            </div>
          )}
        </>
      ) : (
        <EmptyState art="potted-plant" title="Your first session goes here">
          Finish a focus interval to add it to your history.
        </EmptyState>
      )}
    </section>
  );
}
