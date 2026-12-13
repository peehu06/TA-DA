import { useEffect, useState } from "react";
import { Monitor, Pause } from "lucide-react";
import { Link } from "react-router";
import {
  dateInput,
  dateRange,
  duration,
  modeLabel,
  useActivity,
  windowsActivity,
  type Report,
} from "./activity-store";

export function ActivitySummary({
  focusMinutes,
  canPause = false,
}: {
  focusMinutes?: number;
  canPause?: boolean;
}) {
  const { status, revision, apply, report, busy } = useActivity();
  const showTotals =
    windowsActivity && status?.preferences.showSummary === true;
  const [summary, setSummary] = useState<Report | null>(null);
  const mode = status?.mode;
  useEffect(() => {
    if (!showTotals) return;
    let cancelled = false;
    function refresh() {
      const today = dateInput(new Date());
      const dates = dateRange(today, today);
      if (!dates) return;
      void report({
        ...dates,
        application: null,
        category: null,
        kind: null,
      }).then(
        (value) => {
          if (!cancelled) setSummary(value);
        },
        () => {
          if (!cancelled) setSummary(null);
        },
      );
    }
    refresh();
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [showTotals, revision, mode, report]);
  if (
    !windowsActivity ||
    !mode ||
    (!showTotals && (!canPause || mode === "off"))
  )
    return null;
  return (
    <section className="surface form-stack">
      <h2>
        <Monitor size={19} aria-hidden="true" />{" "}
        {showTotals ? "Today on this Windows PC" : "PC Activity"}
      </h2>
      <p>
        {showTotals &&
          (summary
            ? `${duration(summary.activeMs)} active · ${duration(summary.idleMs)} idle · `
            : "Local totals are unavailable. ")}
        {modeLabel[mode]}
      </p>
      {focusMinutes !== undefined && (
        <p className="muted">
          {duration(focusMinutes * 60_000)} recorded focus. These measurements
          can overlap.
        </p>
      )}
      <div className="activity-actions">
        <Link className="button secondary" to="/activity">
          Open PC Activity
        </Link>
        {canPause && mode === "tracking" && (
          <button
            className="button secondary"
            disabled={busy}
            onClick={() => void apply({ type: "pause" })}
          >
            <Pause size={16} /> Pause tracking
          </button>
        )}
      </div>
    </section>
  );
}
