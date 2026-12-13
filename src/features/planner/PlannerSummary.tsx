import { Link } from "react-router";
import { CalendarRange } from "lucide-react";
import { labelDay } from "../rituals/calendar";
import { usePlanner } from "./planner-store";

export function PlannerSummary() {
  const data = usePlanner((state) => state.data);
  const error = usePlanner((state) => state.error);
  const plans =
    data?.plans.filter(
      (plan) =>
        plan.status === "active" &&
        data.today >= plan.startsOn &&
        data.today <= plan.endsOn,
    ) ?? [];
  if (!data) return null;
  return (
    <section className="surface universe-focus" aria-label="Active plans">
      <span className="tile-icon lilac">
        <CalendarRange size={21} />
      </span>
      <div>
        <h2>My 30-Day Plan</h2>
        {plans.length === 0 ? (
          <p className="muted">No plan is active today.</p>
        ) : (
          plans.map((plan) => (
            <div key={plan.id}>
              <Link className="text-link" to={`/plan?plan=${plan.id}`}>
                {plan.title}
              </Link>
              <p className="muted">
                Day {plan.dayNumber} of {plan.dayCount} · {plan.goalsComplete}{" "}
                of {plan.goalCount} goals complete
              </p>
              {plan.todayActivities.length > 0 && (
                <p className="muted">
                  Today ·{" "}
                  {plan.todayActivities.map((row) => row.title).join(" · ")}
                </p>
              )}
              {plan.nextMilestone?.dueOn && (
                <p className="muted">
                  Next milestone · {plan.nextMilestone.title} ·{" "}
                  {labelDay(plan.nextMilestone.dueOn)}
                </p>
              )}
            </div>
          ))
        )}
        {error && (
          <p className="muted" role="status">
            Showing the last confirmed plan snapshot; it may be out of date.
          </p>
        )}
      </div>
      <Link className="text-link" to="/plan">
        Open planner
      </Link>
    </section>
  );
}
