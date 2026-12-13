import { connectedDaily } from "../features/workspace/daily-life";
import { useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { Moon, Plus } from "lucide-react";
import { DataError } from "../components/State";
import { GenieShortcutMenu } from "../features/starmind/GenieShortcutMenu";
import { geniePrompts } from "../features/starmind/genie-prompts";
import { labelDay } from "../features/rituals/calendar";
import { PlanForm } from "../features/planner/PlannerForms";
import {
  Calendar,
  Daily,
  Goals,
  Overview,
  PlanArt,
  Reflections,
  Weekly,
} from "../features/planner/PlannerViews";
import {
  usePlanner,
  type Detail,
  type Plan,
  type ReflectionPeriod,
} from "../features/planner/planner-store";
import "../styles/planner.css";

const views = [
  "Overview",
  "Goals",
  "Daily Planner",
  "Weekly Planner",
  "Calendar",
  "Reflections",
] as const;
type View = (typeof views)[number];

export function plannerInitialView(
  initialView: View,
  compactViewport: boolean,
): View {
  return initialView === "Overview" && compactViewport
    ? "Daily Planner"
    : initialView;
}

function hasCompactPlannerViewport() {
  return (
    typeof window !== "undefined" &&
    Boolean(
      window.matchMedia?.("(max-width: 760px), (pointer: coarse)").matches,
    )
  );
}

export function planStatus(plan: Plan, today: string) {
  if (plan.status === "archived") return "Archived";
  if (plan.status === "paused") return "Paused";
  if (
    plan.endsOn < today &&
    plan.goalCount > 0 &&
    plan.goalsComplete === plan.goalCount
  )
    return "Completed";
  if (plan.endsOn < today) return "Ended";
  return "Active";
}

function ActivePlan({
  plan,
  detail,
  today,
  initialView,
  initialGoal,
}: {
  plan: Plan;
  detail: Detail;
  today: string;
  initialView: View;
  initialGoal?: string;
}) {
  const { select, busy, clearError } = usePlanner();
  const [tab, setTab] = useState<View>(() =>
    plannerInitialView(initialView, hasCompactPlannerViewport()),
  );
  const [date, setDate] = useState(today);
  const [period, setPeriod] = useState<ReflectionPeriod>("day");
  const [form, setForm] = useState<ReactNode>(null);
  const day =
    date < plan.startsOn
      ? plan.startsOn
      : date > plan.endsOn
        ? plan.endsOn
        : date;
  const go = (tab: string) => {
    clearError();
    setTab(views.find((view) => view === tab) ?? "Overview");
  };
  const close = () => {
    clearError();
    setForm(null);
  };
  const context = {
    plan,
    detail,
    today,
    open: (form: ReactNode) => {
      clearError();
      setForm(form);
    },
    close,
  };
  return (
    <>
      <div className="planner-actions">
        <button
          type="button"
          className="text-link"
          disabled={busy}
          onClick={() => select(null)}
        >
          ← All plans
        </button>
        <span className="muted">{plan.title}</span>
      </div>
      <div
        className="planner-actions planner-tabs"
        role="group"
        aria-label="Planner views"
      >
        {views
          .filter((view) => !connectedDaily() || view !== "Reflections")
          .map((view) => (
            <button
              type="button"
              className="button secondary"
              aria-pressed={view === tab}
              key={view}
              onClick={() => go(view)}
            >
              {view}
            </button>
          ))}
      </div>
      {tab === "Overview" && <Overview {...context} go={go} />}
      {tab === "Goals" && <Goals {...context} initialGoal={initialGoal} />}
      {tab === "Daily Planner" && (
        <Daily context={context} day={day} setDay={setDate} />
      )}
      {tab === "Weekly Planner" && (
        <Weekly
          context={context}
          day={day}
          setDay={setDate}
          reflect={(period) => {
            setPeriod(period);
            go("Reflections");
          }}
        />
      )}
      {tab === "Calendar" && (
        <Calendar context={context} day={day} setDay={setDate} />
      )}
      {tab === "Reflections" && connectedDaily() && (
        <p className="surface">
          Private reflections are unavailable in Connected Workspace. Existing
          server reflections are preserved.
        </p>
      )}
      {tab === "Reflections" && !connectedDaily() && (
        <>
          <label className="planner-date">
            Reflection date
            <input
              type="date"
              min={plan.startsOn}
              max={plan.endsOn}
              value={day}
              onChange={(event) => {
                if (event.target.value) setDate(event.target.value);
              }}
            />
          </label>
          <Reflections
            plan={plan}
            detail={detail}
            day={day}
            period={period}
            setPeriod={setPeriod}
          />
        </>
      )}
      {form}
    </>
  );
}

export function MonthlyPlanner() {
  const { data, selected, error, busy, select, refresh, clearError } =
    usePlanner();
  const [query] = useSearchParams();
  const [archive, setArchive] = useState(false);
  const [adding, setAdding] = useState(false);
  const goalId = query.get("goal");
  const requested = query.get("plan") ?? goalId;
  const requestedView = query.get("view") === "goals" ? "Goals" : "Overview";
  useEffect(() => {
    if (requested) select(requested);
    else void refresh();
  }, [requested, refresh, select]);
  useEffect(() => {
    if (connectedDaily()) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 30_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);
  const displayed =
    data?.detail?.id === selected ||
    (selected === goalId &&
      data?.detail?.goals.some((goal) => goal.id === goalId));
  const detail = displayed ? (data?.detail ?? null) : null;
  const active = data?.plans.find(
    (plan) => plan.id === (detail?.id ?? selected),
  );
  const plans =
    data?.plans.filter((plan) => (plan.status === "archived") === archive) ??
    [];
  return (
    <div className="planner-page">
      <header className="surface planner-hero">
        <div>
          <p className="planner-eyebrow">YOUR PERSONAL PLANNER</p>
          <h1>My 30-Day Plan</h1>
          <p>
            Shape any stretch of growth, from a gentle week to a longer season.
          </p>
        </div>
        <PlanArt cover="celestialNight" />
      </header>
      <div className="genie-shortcut-row">
        <GenieShortcutMenu
          area="My 30-Day Plan"
          shortcuts={geniePrompts.planner}
        />
      </div>
      {error && <DataError error={error} retry={() => void refresh()} />}
      {!data && !error && (
        <p className="surface loading" role="status">
          Opening your plans…
        </p>
      )}
      {data && selected && active && detail && (
        <ActivePlan
          key={active.id}
          plan={active}
          detail={detail}
          today={data.today}
          initialView={requestedView}
          initialGoal={goalId ?? undefined}
        />
      )}
      {data && selected && (!active || !detail) && (
        <section className="surface planner-panel">
          <button
            className="text-link planner-fit"
            type="button"
            onClick={() => select(null)}
          >
            ← All plans
          </button>
          <p role="status">
            {active ? "Opening plan…" : "This plan is unavailable."}
          </p>
        </section>
      )}
      {data && !selected && (
        <section className="surface planner-panel">
          <header>
            <div>
              <h2>{archive ? "Your archived plans" : "Your plans"}</h2>
              <p className="muted">
                {plans.length} {plans.length === 1 ? "plan" : "plans"} · goal
                progress uses saved activity and planner entries.
              </p>
            </div>
            <div className="planner-actions">
              <button
                className="button secondary"
                type="button"
                aria-pressed={archive}
                onClick={() => setArchive(!archive)}
              >
                {archive ? "View open plans" : "View archived plans"}
              </button>
              <button
                className="button primary"
                type="button"
                disabled={busy}
                onClick={() => {
                  clearError();
                  setAdding(true);
                }}
              >
                <Plus size={17} />
                New plan
              </button>
            </div>
          </header>
          {!plans.length && (
            <div className="planner-empty">
              <Moon size={36} />
              <p>
                {archive
                  ? "Archived plans will be here when you need them."
                  : "Start with a blank plan or an editable template."}
              </p>
            </div>
          )}
          <ul className="planner-card-grid">
            {plans.map((plan) => (
              <li key={plan.id}>
                <button
                  className={`planner-card planner-${plan.color}`}
                  type="button"
                  aria-label={`Open ${plan.title}`}
                  onClick={() => select(plan.id)}
                >
                  <span className="planner-card-art">
                    <PlanArt cover={plan.cover} />
                    <span
                      className="planner-status"
                      data-status={planStatus(plan, data?.today ?? "")}
                    >
                      {planStatus(plan, data?.today ?? "")}
                    </span>
                  </span>
                  <strong className="planner-card-title">{plan.title}</strong>
                  {plan.description && (
                    <span className="planner-card-description">
                      {plan.description}
                    </span>
                  )}
                  <span className="planner-card-meta">
                    {labelDay(plan.startsOn)} – {labelDay(plan.endsOn)}
                  </span>
                  <span className="planner-card-progress">
                    <span>
                      Goals · {plan.goalsComplete} of {plan.goalCount} actual
                      progress
                    </span>
                    <progress
                      value={plan.goalsComplete}
                      max={Math.max(1, plan.goalCount)}
                      aria-label={`${plan.goalsComplete} of ${plan.goalCount} goals complete`}
                    />
                  </span>
                  <span className="planner-card-meta">
                    {plan.dayNumber
                      ? `${plan.dayNumber} of ${plan.dayCount} calendar days elapsed`
                      : `Begins ${labelDay(plan.startsOn)}`}
                  </span>
                  {plan.nextMilestone && (
                    <span className="planner-card-milestone">
                      Next · {plan.nextMilestone.title} ·{" "}
                      {labelDay(plan.nextMilestone.dueOn!)}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {data && adding && (
        <PlanForm today={data.today} close={() => setAdding(false)} />
      )}
    </div>
  );
}
