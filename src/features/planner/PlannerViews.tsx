import { useEffect, useState, type CSSProperties } from "react";
import { Link } from "react-router";
import { ChevronLeft, ChevronRight, Moon, Sparkles } from "lucide-react";
import {
  changeMonth,
  dayIndex,
  labelDay,
  monthDays,
  shiftDay,
  weekDays,
  weekdayNames,
} from "../rituals/calendar";
import {
  ActivityForm,
  Confirm,
  DayForm,
  DuplicateForm,
  GoalForm,
  MilestoneForm,
  MoveForm,
  PlanForm,
  ProgressForm,
  ReminderForm,
  TargetForm,
  type OpenForm,
} from "./PlannerForms";
import {
  activityKinds,
  formatValue,
  goalDone,
  metrics,
  reminderKinds,
  timeLabel,
  usePlanner,
  type Activity,
  type Detail,
  type Period,
  type Plan,
  type ReflectionPeriod,
} from "./planner-store";

type Context = {
  plan: Plan;
  detail: Detail;
  today: string;
  open: OpenForm;
  close: () => void;
};

export function PlanArt({ cover }: { cover: Plan["cover"] }) {
  return (
    <svg
      className="planner-art"
      data-cover={cover}
      viewBox="0 0 245 110"
      aria-hidden="true"
      fill="none"
    >
      <path
        d="M17 81q48 18 118-2t95-29M33 27q56-18 135-10t61 35"
        stroke="currentColor"
        opacity=".3"
      />
      <path
        d="M42 29l2 7 8 2-8 2-2 7-2-7-7-2 7-2ZM200 20l3 8 8 3-8 2-3 8-2-8-8-2 8-3ZM214 78l2 5 6 2-6 2-2 6-2-6-6-2 6-2ZM58 84l2 5 5 2-5 2-2 5-2-5-5-2 5-2Z"
        fill="currentColor"
      />
      {cover === "moon" && (
        <path
          d="M132 17c-28-7-55 15-53 42 2 31 44 45 64 21-27 4-43-20-35-41 3-9 12-18 24-22Z"
          fill="currentColor"
        />
      )}
      {cover === "celestialNight" && (
        <g stroke="currentColor" strokeWidth="2">
          <path d="M67 70q43-55 93-37t31 40M92 35l22 18 29-7 20 27 30-17" />
          <path
            d="M118 27c-12-4-24 5-23 16 1 12 17 18 26 9-11 2-17-8-14-16 2-4 5-7 11-9Z"
            fill="currentColor"
          />
          {[
            [92, 35],
            [114, 53],
            [143, 46],
            [164, 73],
            [194, 56],
            [67, 70],
          ].map(([x, y]) => (
            <circle
              key={`${x}:${y}`}
              cx={x}
              cy={y}
              r="3.5"
              fill="currentColor"
            />
          ))}
        </g>
      )}
      {cover === "lavenderJournal" && (
        <g stroke="currentColor" strokeWidth="2">
          <path
            d="M82 28q39-7 77 0v58q-38-8-77 0Z"
            fill="currentColor"
            opacity=".15"
          />
          <path d="M159 28q27-7 48 0v58q-20-7-48 0ZM159 28v58M91 40h54m-54 11h54m-54 11h37" />
          <path d="m191 38 2 5 5 2-5 2-2 5-2-5-5-2 5-2Z" fill="currentColor" />
        </g>
      )}
      {cover === "stars" && (
        <g stroke="currentColor" strokeWidth="2">
          <path d="m77 73 28-32 30 11 31-30-4 52 31 12" />
          {[
            [77, 73],
            [105, 41],
            [135, 52],
            [166, 22],
            [162, 74],
            [193, 86],
          ].map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r="3.5" fill="currentColor" />
          ))}
        </g>
      )}
      {(cover === "garden" || cover === "botanicalGarden") && (
        <g stroke="currentColor" strokeWidth="2">
          <path d="M109 97q13-29 4-48m6 34q11-19 29-15-9 15-30 19m-3-9q-19-16-28-9 7 11 25 15M151 94q-2-15 13-34" />
          <path
            d="M110 49c-22 8-32-12-16-19-6-17 13-21 20-9 10-13 28-3 21 9 15 9 2 28-14 18Z"
            fill="currentColor"
          />
          <path
            d="M164 60c-11 3-17-9-8-14-4-10 8-15 13-7 9-8 19 3 13 9 4 10-6 16-13 11Z"
            fill="currentColor"
          />
        </g>
      )}
      {cover === "peachDaydream" && (
        <g stroke="currentColor" strokeWidth="2">
          <circle cx="142" cy="48" r="26" fill="currentColor" opacity=".2" />
          <path d="M142 14v9m0 50v9m-34-34h-9m95 0h-9m-67-24 7 7m36 36 7 7m0-50-7 7m-36 36-7 7M55 80q18-27 38-4 17-19 32 0" />
        </g>
      )}
      {cover === "minimalCream" && (
        <g stroke="currentColor" strokeWidth="2">
          <path d="M81 77q51 10 91-1m-112 9q48 11 83 5" opacity=".6" />
          <circle cx="145" cy="45" r="25" opacity=".4" />
          <path d="M145 13v8m0 49v8m-32-33h8m49 0h8m-56-23 6 6m34 34 6 6m0-46-6 6m-34 34-6 6" />
        </g>
      )}
      {cover === "ribbon" && (
        <path
          d="M118 54c-7-15-28-34-41-22-17 19 12 38 36 28l-19 27 19-7 9-18 14 20 17 6-22-30c29 12 51-12 32-29-12-10-33 13-41 24Z"
          fill="currentColor"
        />
      )}
    </svg>
  );
}

export function Overview({
  plan,
  detail,
  today,
  open,
  close,
  go,
}: Context & { go: (tab: string) => void }) {
  const { act, busy } = usePlanner();
  const completed = detail.goals.filter(goalDone);
  const milestones = detail.milestones.filter(
    (row) => row.completedAt !== null,
  );
  const upcomingActivities = detail.activities
    .filter((row) => row.day >= today && row.completedAt === null)
    .sort(
      (a, b) => a.day.localeCompare(b.day) || (a.minute ?? 0) - (b.minute ?? 0),
    )
    .slice(0, 4);
  const restDays = detail.days
    .filter((row) => row.rest && row.day >= today)
    .sort((a, b) => a.day.localeCompare(b.day))
    .slice(0, 3);
  const [review, setReview] = useState(false);
  const [include, setInclude] = useState(false);
  const ended = today >= plan.endsOn;
  return (
    <>
      <section
        className={`surface planner-cover planner-${plan.color}`}
        data-cover={plan.cover}
      >
        <div>
          <p className="planner-eyebrow">A PLAN FOR THIS SEASON</p>
          <h2>{plan.title}</h2>
          {plan.description && (
            <p className="planner-note">{plan.description}</p>
          )}
          <p>
            {labelDay(plan.startsOn)} – {labelDay(plan.endsOn)} ·{" "}
            {plan.status === "archived"
              ? "Archived"
              : plan.status === "paused"
                ? "Paused"
                : "Active"}
          </p>
        </div>
        <PlanArt cover={plan.cover} />
      </section>
      <section
        className="planner-overview-stats"
        aria-label="Plan progress summary"
      >
        <article className="surface planner-overview-stat">
          <span className="planner-stat-mark" aria-hidden="true">
            ☾
          </span>
          <p className="muted">Calendar time</p>
          <strong>
            {plan.dayNumber
              ? `Day ${plan.dayNumber} of ${plan.dayCount}`
              : "Not started"}
          </strong>
          <small>Days in the plan are separate from goal progress.</small>
          <progress
            aria-label="Calendar day in plan"
            value={plan.dayNumber}
            max={plan.dayCount}
          />
        </article>
        <article className="surface planner-overview-stat">
          <span className="planner-stat-mark" aria-hidden="true">
            ✦
          </span>
          <p className="muted">Goals completed</p>
          <strong>
            {plan.goalsComplete} of {plan.goalCount}
          </strong>
          <small>Based on saved progress and linked activity.</small>
          <progress
            aria-label="Goals actually completed"
            value={plan.goalsComplete}
            max={Math.max(1, plan.goalCount)}
          />
        </article>
        <article className="surface planner-overview-stat">
          <span className="planner-stat-mark" aria-hidden="true">
            ✿
          </span>
          <p className="muted">Milestones</p>
          <strong>{milestones.length} completed</strong>
          <small>Of {detail.milestones.length} saved milestones.</small>
          <progress
            aria-label="Completed plan milestones"
            value={milestones.length}
            max={Math.max(1, detail.milestones.length)}
          />
        </article>
      </section>
      <div className="planner-columns">
        <section className="surface planner-panel">
          <h2>Plan at a glance</h2>
          <div className="planner-gauges">
            <div>
              <strong>Calendar day</strong>
              <p className="muted">
                {plan.dayNumber
                  ? `Day ${plan.dayNumber} of ${plan.dayCount}`
                  : `Starts ${labelDay(plan.startsOn)}`}
              </p>
              <progress
                aria-label="Elapsed plan days"
                value={plan.dayNumber}
                max={plan.dayCount}
              />
            </div>
            <div>
              <strong>Goals completed</strong>
              <p className="muted">
                {plan.goalsComplete} of {plan.goalCount}
              </p>
              <progress
                aria-label="Goals completed"
                value={plan.goalsComplete}
                max={Math.max(1, plan.goalCount)}
              />
            </div>
          </div>
          {plan.nextMilestone && (
            <p>
              Upcoming milestone · {plan.nextMilestone.title} ·{" "}
              {labelDay(plan.nextMilestone.dueOn!)}
            </p>
          )}
          <div className="planner-actions">
            <button
              className="button secondary"
              type="button"
              onClick={() => go("Goals")}
            >
              Open goals
            </button>
            <button
              className="button secondary"
              type="button"
              onClick={() =>
                open(<PlanForm plan={plan} today={today} close={close} />)
              }
            >
              Edit or extend plan
            </button>
            <button
              className="button secondary"
              type="button"
              onClick={() =>
                open(
                  <DuplicateForm
                    plan={plan}
                    detail={detail}
                    today={today}
                    close={close}
                  />,
                )
              }
            >
              Duplicate plan
            </button>
            {plan.status !== "archived" && (
              <button
                className="button secondary"
                type="button"
                disabled={busy}
                onClick={() =>
                  void act({
                    type: "setStatus",
                    id: plan.id,
                    status: plan.status === "active" ? "paused" : "active",
                  })
                }
              >
                {plan.status === "active" ? "Pause plan" : "Resume plan"}
              </button>
            )}
            <button
              className="button secondary"
              type="button"
              disabled={busy}
              onClick={() =>
                void act({
                  type: "setStatus",
                  id: plan.id,
                  status: plan.status === "archived" ? "active" : "archived",
                })
              }
            >
              {plan.status === "archived" ? "Restore plan" : "Archive plan"}
            </button>
            <button
              className="text-link"
              type="button"
              onClick={() =>
                open(
                  <Confirm
                    title="Delete this plan?"
                    description="This removes its goals, planner entries, and reflections. Linked TA-DA records stay in their original modules."
                    action={{ type: "deletePlan", id: plan.id }}
                    close={close}
                  />,
                )
              }
            >
              Delete plan
            </button>
          </div>
        </section>
        <section className="surface planner-panel">
          <h2>Coming up</h2>
          {upcomingActivities.length ? (
            <ul className="planner-upcoming-list">
              {upcomingActivities.map((entry) => (
                <li key={entry.id}>
                  <span className="planner-agenda-star" aria-hidden="true">
                    ✦
                  </span>
                  <span>
                    <strong>{entry.title}</strong>
                    <small>
                      {labelDay(entry.day)} · {activityKinds[entry.kind]}
                    </small>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">
              No upcoming activities yet. Leave space for what matters.
            </p>
          )}
          <h3>Rest days</h3>
          {restDays.length ? (
            <ul className="planner-upcoming-list">
              {restDays.map((row) => (
                <li key={row.day}>
                  <span className="planner-agenda-moon" aria-hidden="true">
                    ☾
                  </span>
                  <span>
                    <strong>{labelDay(row.day)}</strong>
                    <small>{row.notes || "A day with room to rest."}</small>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Rest days are optional and yours to choose.</p>
          )}
          <div className="planner-actions">
            <button
              className="button secondary"
              type="button"
              onClick={() => go("Daily Planner")}
            >
              Plan a day
            </button>
            <button
              className="button secondary"
              type="button"
              onClick={() => go("Reflections")}
            >
              Write a reflection
            </button>
          </div>
        </section>
        <section className="surface planner-panel">
          <h2>Reminders</h2>
          <p className="muted">
            Linked schedules appear in{" "}
            <Link to="/reminders">Reminder Center</Link>.
          </p>
          <div className="planner-actions">
            {(["daily", "weekly", "review"] as const).map((kind) => (
              <button
                type="button"
                className="button secondary"
                key={kind}
                onClick={() =>
                  open(
                    <ReminderForm
                      plan={plan}
                      detail={detail}
                      kind={kind}
                      close={close}
                    />,
                  )
                }
              >
                {reminderKinds[kind]}
                {detail.reminders.some(
                  (row) => row.kind === kind && row.enabled,
                )
                  ? " · On"
                  : ""}
              </button>
            ))}
          </div>
          {plan.status !== "active" && (
            <p className="muted">Plan reminders are paused.</p>
          )}
        </section>
      </div>
      {(ended || review) && (
        <section className="surface planner-panel">
          <h2>Plan review</h2>
          <p className="muted">
            Take stock of what happened and choose what you want to take
            forward.
          </p>
          <div className="planner-gauges">
            <div>
              <strong>
                {completed.length} completed{" "}
                {completed.length === 1 ? "goal" : "goals"}
              </strong>
              <p>
                {
                  detail.goals.filter(
                    (goal) => !goalDone(goal) && goal.value > 0,
                  ).length
                }{" "}
                goals in progress
              </p>
              <p>{milestones.length} milestones completed</p>
            </div>
            <ul className="planner-simple">
              {(
                [
                  "studySessions",
                  "focusSessions",
                  "readingSessions",
                  "pages",
                  "practiceSessions",
                  "habitDays",
                ] as const
              ).map((metric) => (
                <li key={metric}>
                  {metrics[metric]} · {formatValue(detail.review[metric] ?? 0)}
                </li>
              ))}
            </ul>
          </div>
          {completed.length > 0 && (
            <ul className="planner-simple">
              {completed.map((goal) => (
                <li key={goal.id}>✓ {goal.title}</li>
              ))}
            </ul>
          )}
          <label className="planner-check">
            <input
              type="checkbox"
              checked={include}
              onChange={(event) => setInclude(event.target.checked)}
            />{" "}
            Include my reflections in this view
          </label>
          {include &&
            detail.reflections.map((row) => (
              <blockquote
                className="planner-note"
                key={`${row.period}:${row.day}`}
              >
                {row.body}
              </blockquote>
            ))}
          <div className="planner-actions">
            <button
              className="button secondary"
              type="button"
              onClick={() => go("Reflections")}
            >
              Write a reflection
            </button>
            <button
              className="button secondary"
              type="button"
              disabled={detail.goals.every(goalDone)}
              onClick={() =>
                open(
                  <DuplicateForm
                    plan={plan}
                    detail={detail}
                    today={today}
                    carry
                    close={close}
                  />,
                )
              }
            >
              Carry unfinished goals forward
            </button>
          </div>
        </section>
      )}
      {!ended && !review && (
        <button
          type="button"
          className="button secondary planner-fit"
          onClick={() => setReview(true)}
        >
          Preview plan review
        </button>
      )}
    </>
  );
}

export function Goals({
  plan,
  detail,
  today,
  open,
  close,
  initialGoal,
}: Context & { initialGoal?: string }) {
  const { act, busy } = usePlanner();
  const [expanded, setExpanded] = useState<string | null>(initialGoal ?? null);
  const [selectedMilestone, setSelectedMilestone] = useState<string | null>(
    null,
  );
  const revealMilestone = (goalId: string, milestoneId: string) => {
    setExpanded(goalId);
    setSelectedMilestone(milestoneId);
  };
  useEffect(() => {
    if (!selectedMilestone) return;
    const goalId = detail.milestones.find(
      (row) => row.id === selectedMilestone,
    )?.goalId;
    if (goalId !== expanded) return;
    const node = document.getElementById(`milestone-${selectedMilestone}`);
    node?.focus({ preventScroll: true });
    const reducedMotion =
      document.documentElement.dataset.motion === "reduced" ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
    node?.scrollIntoView?.({
      behavior: reducedMotion ? "auto" : "smooth",
      block: "center",
    });
  }, [detail.milestones, expanded, selectedMilestone]);
  const milestones = detail.milestones;
  return (
    <section className="surface planner-panel">
      <header>
        <h2>Goals</h2>
        <button
          type="button"
          className="button primary"
          onClick={() =>
            open(<GoalForm plan={plan} detail={detail} close={close} />)
          }
        >
          New goal
        </button>
      </header>
      {!detail.goals.length && (
        <div className="planner-empty">
          <Sparkles size={32} />
          <p>Choose a goal you’d like to make room for.</p>
        </div>
      )}
      {plan.rewards && milestones.length > 0 && (
        <section
          className="planner-constellation"
          aria-labelledby="planner-constellation-title"
        >
          <header>
            <div>
              <h3 id="planner-constellation-title">Milestone constellation</h3>
              <p className="muted">
                Each light is a saved milestone. Completed stars stay part of
                your story.
              </p>
            </div>
            <span className="planner-constellation-count">
              {milestones.filter((row) => row.completedAt !== null).length} /{" "}
              {milestones.length} completed
            </span>
          </header>
          <div
            className="planner-constellation-stars"
            role="group"
            aria-label="Milestones by constellation"
          >
            {milestones.map((milestone, index) => {
              const complete = milestone.completedAt !== null;
              return (
                <button
                  key={milestone.id}
                  type="button"
                  className="planner-constellation-star"
                  data-complete={complete}
                  style={{ "--star-index": index } as CSSProperties}
                  aria-label={`View milestone: ${milestone.title}, ${complete ? "completed" : "upcoming"}`}
                  aria-controls={`goal-${milestone.goalId}`}
                  onClick={() =>
                    revealMilestone(milestone.goalId, milestone.id)
                  }
                >
                  <span aria-hidden="true">{complete ? "✦" : "✧"}</span>
                  <small>{milestone.title}</small>
                </button>
              );
            })}
          </div>
          <details className="planner-constellation-list">
            <summary>View the milestone list</summary>
            <ul>
              {milestones.map((milestone) => {
                const complete = milestone.completedAt !== null;
                return (
                  <li key={milestone.id}>
                    <button
                      type="button"
                      onClick={() =>
                        revealMilestone(milestone.goalId, milestone.id)
                      }
                    >
                      <span aria-hidden="true">{complete ? "✦" : "✧"}</span>
                      {milestone.title} · {complete ? "Completed" : "Upcoming"}
                    </button>
                  </li>
                );
              })}
            </ul>
          </details>
        </section>
      )}
      {detail.goals.map((goal) => {
        const list = detail.milestones.filter((row) => row.goalId === goal.id);
        const checked = list.filter((row) => row.completedAt !== null).length;
        return (
          <article
            className="planner-entry"
            id={`goal-${goal.id}`}
            key={goal.id}
          >
            <header>
              <div>
                <h3>{goal.title}</h3>
                <p className="muted">
                  {[
                    goal.category,
                    goal.priority === "high" ? "High priority" : "",
                    metrics[goal.metric],
                    labelDay(goal.endsOn),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              <button
                className="button secondary"
                type="button"
                aria-expanded={expanded === goal.id}
                onClick={() =>
                  setExpanded(expanded === goal.id ? null : goal.id)
                }
              >
                {expanded === goal.id ? "Hide details" : "Goal details"}
              </button>
            </header>
            {goal.description && (
              <p className="planner-note">{goal.description}</p>
            )}
            <div className="planner-meter">
              <progress
                aria-label={`${goal.title} progress`}
                value={Math.min(goal.target, goal.value)}
                max={goal.target}
              />
              <span>
                {formatValue(goal.value)} / {formatValue(goal.target)}{" "}
                {goal.unit}
                {goalDone(goal) ? " · Complete" : ""}
              </span>
            </div>
            <div className="planner-actions">
              {goal.metric === "manual" && (
                <button
                  type="button"
                  className="button secondary"
                  disabled={today < goal.startsOn}
                  onClick={() =>
                    open(
                      <ProgressForm
                        plan={plan}
                        goal={goal}
                        today={today}
                        close={close}
                      />,
                    )
                  }
                >
                  Log progress
                </button>
              )}
              <button
                type="button"
                className="button secondary"
                onClick={() =>
                  open(
                    <MilestoneForm
                      plan={plan}
                      detail={detail}
                      goal={goal}
                      close={close}
                    />,
                  )
                }
              >
                Add milestone
              </button>
            </div>
            {plan.rewards && checked > 0 && (
              <div
                className="planner-stars"
                aria-label={`${checked} milestones completed`}
              >
                {Array.from({ length: Math.min(checked, 12) }, (_, i) => (
                  <span aria-hidden="true" key={i}>
                    ✦
                  </span>
                ))}
              </div>
            )}
            {expanded === goal.id && (
              <>
                <div className="planner-actions">
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() =>
                      open(
                        <GoalForm
                          key={goal.id}
                          plan={plan}
                          detail={detail}
                          goal={goal}
                          close={close}
                        />,
                      )
                    }
                  >
                    Edit goal
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    disabled={busy}
                    onClick={() =>
                      void act({
                        type: "completeGoal",
                        id: goal.id,
                        completed: goal.completedAt === null,
                      })
                    }
                  >
                    {goal.completedAt === null
                      ? "Mark goal complete"
                      : "Clear manual completion"}
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() =>
                      open(
                        <ReminderForm
                          plan={plan}
                          detail={detail}
                          kind="goal"
                          ownerId={goal.id}
                          close={close}
                        />,
                      )
                    }
                  >
                    Deadline reminder
                  </button>
                  <button
                    type="button"
                    className="text-link"
                    onClick={() =>
                      open(
                        <Confirm
                          title="Delete goal?"
                          description="This also removes the goal’s milestones and manual progress entries."
                          action={{ type: "deleteGoal", id: goal.id }}
                          close={close}
                        />,
                      )
                    }
                  >
                    Delete goal
                  </button>
                </div>
                <div>
                  <h4>
                    Milestones · {checked} of {list.length}
                  </h4>
                  {list.map((row) => (
                    <div
                      className="planner-row"
                      id={`milestone-${row.id}`}
                      key={row.id}
                      tabIndex={-1}
                    >
                      <div>
                        <strong>{row.title}</strong>
                        <p className="muted">
                          {row.dueOn && `${labelDay(row.dueOn)} · `}
                          {row.completedAt === null ? "Open" : "Complete"}
                        </p>
                        {row.description && <p>{row.description}</p>}
                        {row.notes && (
                          <p className="planner-note">{row.notes}</p>
                        )}
                        {row.taskIds.some((id) =>
                          detail.tasks.some((task) => task.id === id),
                        ) && (
                          <p className="muted">
                            Tasks ·{" "}
                            {detail.tasks
                              .filter((task) => row.taskIds.includes(task.id))
                              .map((task) => task.title)
                              .join(", ")}
                          </p>
                        )}
                        {row.activityIds.length > 0 && (
                          <p className="muted">
                            Activities ·{" "}
                            {detail.activities
                              .filter((entry) =>
                                row.activityIds.includes(entry.id),
                              )
                              .map((entry) => entry.title)
                              .join(", ")}
                          </p>
                        )}
                      </div>
                      <div className="planner-actions">
                        <button
                          type="button"
                          className="button secondary"
                          disabled={busy}
                          onClick={() =>
                            void act({
                              type: "completeMilestone",
                              id: row.id,
                              completed: row.completedAt === null,
                            })
                          }
                        >
                          {row.completedAt === null
                            ? "Complete milestone"
                            : "Reopen milestone"}
                        </button>
                        <button
                          type="button"
                          className="text-link"
                          onClick={() =>
                            open(
                              <MilestoneForm
                                plan={plan}
                                detail={detail}
                                goal={goal}
                                milestone={row}
                                close={close}
                              />,
                            )
                          }
                        >
                          Edit milestone
                        </button>
                        {row.dueOn && (
                          <button
                            type="button"
                            className="text-link"
                            onClick={() =>
                              open(
                                <ReminderForm
                                  plan={plan}
                                  detail={detail}
                                  kind="milestone"
                                  ownerId={row.id}
                                  close={close}
                                />,
                              )
                            }
                          >
                            Reminder
                          </button>
                        )}
                        <button
                          type="button"
                          className="text-link"
                          onClick={() =>
                            open(
                              <Confirm
                                title="Delete milestone?"
                                description={row.title}
                                action={{ type: "deleteMilestone", id: row.id }}
                                close={close}
                              />,
                            )
                          }
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                {goal.metric === "manual" && (
                  <div>
                    <h4>Progress history</h4>
                    {detail.progress
                      .filter((row) => row.goalId === goal.id)
                      .map((row) => (
                        <div className="planner-row" key={row.id}>
                          <div>
                            {labelDay(row.day)} · {formatValue(row.amount)}{" "}
                            {goal.unit}
                            {row.notes && (
                              <p className="planner-note">{row.notes}</p>
                            )}
                          </div>
                          <div className="planner-actions">
                            <button
                              type="button"
                              className="text-link"
                              onClick={() =>
                                open(
                                  <ProgressForm
                                    plan={plan}
                                    goal={goal}
                                    row={row}
                                    today={today}
                                    close={close}
                                  />,
                                )
                              }
                            >
                              Edit entry
                            </button>
                            <button
                              type="button"
                              className="text-link"
                              onClick={() =>
                                open(
                                  <Confirm
                                    title="Remove progress entry?"
                                    description={goal.title}
                                    action={{
                                      type: "deleteProgress",
                                      id: row.id,
                                    }}
                                    close={close}
                                  />,
                                )
                              }
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </>
            )}
          </article>
        );
      })}
    </section>
  );
}

export function calendarState(
  detail: Pick<Detail, "days" | "activities">,
  day: string,
) {
  const activities = detail.activities.filter((row) => row.day === day);
  if (detail.days.some((row) => row.day === day && row.rest)) return "Rest day";
  if (activities.length === 0) return "Open day";
  if (activities.every((row) => row.completedAt !== null)) return "Complete";
  return `${activities.filter((row) => row.completedAt === null).length} planned`;
}

const inPlan = (day: string, plan: Plan) =>
  day >= plan.startsOn && day <= plan.endsOn;
const bounded = (day: string, plan: Plan) =>
  day < plan.startsOn ? plan.startsOn : day > plan.endsOn ? plan.endsOn : day;

function ActivityRow({
  entry,
  index,
  total,
  context,
}: {
  entry: Activity;
  index: number;
  total: number;
  context: Context;
}) {
  const { plan, detail, open, close } = context;
  const { act, busy } = usePlanner();
  return (
    <li className="planner-entry">
      <header>
        <div>
          <h3>{entry.title}</h3>
          <p className="muted">
            {[
              activityKinds[entry.kind],
              entry.priority === "high" ? "High priority" : "",
              entry.minute === null ? "" : timeLabel(entry.minute),
              entry.taskId ? "Linked task" : "",
              entry.completedAt === null ? "Planned" : "Complete",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <button
          type="button"
          className="button secondary"
          disabled={busy}
          aria-label={`${entry.completedAt === null ? "Complete" : "Reopen"} ${entry.title}`}
          onClick={() =>
            void act({
              type: "completeActivity",
              id: entry.id,
              completed: entry.completedAt === null,
            })
          }
        >
          {entry.completedAt === null ? "Complete" : "Reopen"}
        </button>
      </header>
      {entry.notes && <p className="planner-note">{entry.notes}</p>}
      <div className="planner-actions">
        <button
          className="text-link"
          type="button"
          onClick={() =>
            open(
              <ActivityForm
                plan={plan}
                detail={detail}
                day={entry.day}
                activity={entry}
                close={close}
              />,
            )
          }
        >
          Edit
        </button>
        <button
          className="text-link"
          type="button"
          onClick={() =>
            open(<MoveForm plan={plan} activity={entry} close={close} />)
          }
        >
          Reschedule
        </button>
        <button
          className="button secondary"
          type="button"
          aria-label={`Move ${entry.title} earlier`}
          disabled={busy || index === 0}
          onClick={() =>
            void act({ type: "reorderActivity", id: entry.id, earlier: true })
          }
        >
          ↑
        </button>
        <button
          className="button secondary"
          type="button"
          aria-label={`Move ${entry.title} later`}
          disabled={busy || index === total - 1}
          onClick={() =>
            void act({ type: "reorderActivity", id: entry.id, earlier: false })
          }
        >
          ↓
        </button>
        {entry.kind === "study" && (
          <button
            type="button"
            className="text-link"
            onClick={() =>
              open(
                <ReminderForm
                  plan={plan}
                  detail={detail}
                  kind="study"
                  ownerId={entry.id}
                  close={close}
                />,
              )
            }
          >
            Reminder
          </button>
        )}
        <button
          type="button"
          className="text-link"
          onClick={() =>
            open(
              <Confirm
                title="Remove planned activity?"
                description={entry.title}
                action={{ type: "deleteActivity", id: entry.id }}
                close={close}
              />,
            )
          }
        >
          Remove
        </button>
      </div>
    </li>
  );
}

function Targets({
  context,
  day,
  period,
}: {
  context: Context;
  day: string;
  period: Period;
}) {
  const { plan, detail, open, close } = context;
  const targets = detail.targets.filter(
    (row) => row.day === day && row.period === period,
  );
  return (
    <section
      className="planner-entry"
      aria-label={period === "day" ? "Daily targets" : "Weekly targets"}
    >
      <header>
        <h3>{period === "day" ? "Daily targets" : "Weekly targets"}</h3>
        <button
          className="button secondary"
          type="button"
          disabled={!detail.goals.length}
          onClick={() =>
            open(
              <TargetForm
                plan={plan}
                detail={detail}
                day={day}
                period={period}
                close={close}
              />,
            )
          }
        >
          Set target
        </button>
      </header>
      {!targets.length && (
        <p className="muted">
          {detail.goals.length
            ? "Add a target if it helps you plan this period."
            : "Create a goal to set a target."}
        </p>
      )}
      {targets.map((row) => {
        const goal = detail.goals.find((goal) => goal.id === row.goalId);
        return (
          <div className="planner-row" key={row.id}>
            <div>
              <strong>{goal?.title}</strong>
              <div className="planner-meter">
                <progress
                  aria-label={`${goal?.title} target progress`}
                  max={row.target}
                  value={Math.min(row.target, row.value)}
                />
                <span>
                  {formatValue(row.value)} / {formatValue(row.target)}{" "}
                  {goal?.unit}
                </span>
              </div>
            </div>
            <div className="planner-actions">
              <button
                type="button"
                className="text-link"
                onClick={() =>
                  open(
                    <TargetForm
                      plan={plan}
                      detail={detail}
                      day={day}
                      period={period}
                      target={row}
                      close={close}
                    />,
                  )
                }
              >
                Edit target
              </button>
              <button
                type="button"
                className="text-link"
                onClick={() =>
                  open(
                    <Confirm
                      title="Remove target?"
                      description={
                        goal?.title ?? "This removes the period target."
                      }
                      action={{ type: "deleteTarget", id: row.id }}
                      close={close}
                    />,
                  )
                }
              >
                Remove
              </button>
            </div>
          </div>
        );
      })}
    </section>
  );
}

export function Daily({
  context,
  day,
  setDay,
}: {
  context: Context;
  day: string;
  setDay: (day: string) => void;
}) {
  const { plan, detail, today, open, close } = context;
  const record = detail.days.find((row) => row.day === day);
  const entries = detail.activities.filter((row) => row.day === day);
  const tasks = detail.tasks.filter(
    (task) => task.dueOn === day && task.completedAt === null,
  );
  const habits = detail.habitSchedule.filter((habit) => {
    const logs = detail.habitEntries.filter((row) => row.habitId === habit.id);
    const log = logs.find((row) => row.day === day);
    const bit = 1 << dayIndex(day);
    return (
      day >= habit.startsOn &&
      (!habit.endsOn || day <= habit.endsOn) &&
      !["rest", "skipped", "rescheduled"].includes(log?.status ?? "") &&
      ((habit.weekdays & ~habit.restDays & bit) !== 0 ||
        logs.some((row) => row.movedTo === day))
    );
  });
  function navigate(direction: number) {
    setDay(bounded(shiftDay(day, direction), plan));
  }
  return (
    <section className="surface planner-panel" aria-label="Daily planner">
      <header>
        <div>
          <h2>Daily planner</h2>
          <p className="muted">
            {labelDay(day, {
              weekday: "long",
              month: "long",
              day: "numeric",
              year: "numeric",
            })}
            {day === today ? " · Today" : ""}
          </p>
        </div>
        <div className="planner-actions">
          <button
            className="icon-button"
            type="button"
            aria-label="Previous day"
            disabled={day <= plan.startsOn}
            onClick={() => navigate(-1)}
          >
            <ChevronLeft size={20} />
          </button>
          <button
            className="icon-button"
            type="button"
            aria-label="Next day"
            disabled={day >= plan.endsOn}
            onClick={() => navigate(1)}
          >
            <ChevronRight size={20} />
          </button>
          <button
            type="button"
            className="button primary"
            onClick={() =>
              open(
                <ActivityForm
                  plan={plan}
                  detail={detail}
                  day={day}
                  close={close}
                />,
              )
            }
          >
            Plan activity
          </button>
        </div>
      </header>
      <div className="planner-actions">
        <button
          className="button secondary"
          type="button"
          onClick={() =>
            open(
              <DayForm plan={plan} day={day} record={record} close={close} />,
            )
          }
        >
          Day notes and rest
        </button>
        {record?.rest && (
          <span className="planner-pill">
            <Moon size={14} /> Rest day
          </span>
        )}
      </div>
      {record?.notes && <p className="planner-note">{record.notes}</p>}
      <div className="planner-columns">
        <section className="planner-entry">
          <h3>Scheduled habits</h3>
          {habits.length ? (
            <ul className="planner-simple">
              {habits.map((habit) => (
                <li key={habit.id}>
                  {habit.name}
                  {detail.habitEntries.some(
                    (row) =>
                      row.habitId === habit.id &&
                      row.day === day &&
                      row.status === "complete",
                  )
                    ? " · Complete"
                    : ""}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No habits scheduled for this day.</p>
          )}
        </section>
        <section className="planner-entry">
          <h3>Tasks due</h3>
          {tasks.length ? (
            <ul className="planner-simple">
              {tasks.map((task) => (
                <li key={task.id}>{task.title}</li>
              ))}
            </ul>
          ) : (
            <p className="muted">No open tasks due this day.</p>
          )}
        </section>
      </div>
      <Targets context={context} day={day} period="day" />
      <section>
        <h3>Planned activities</h3>
        {entries.length === 0 && (
          <div className="planner-empty">
            <Moon size={27} />
            <p>This day has room for whatever you need.</p>
          </div>
        )}
        <ul className="planner-list">
          {entries.map((entry, index) => (
            <ActivityRow
              key={entry.id}
              entry={entry}
              index={index}
              total={entries.length}
              context={context}
            />
          ))}
        </ul>
      </section>
    </section>
  );
}

function Tile({
  day,
  today,
  detail,
  selected,
  enabled,
  onClick,
}: {
  day: string;
  today: string;
  detail: Detail;
  selected: boolean;
  enabled: boolean;
  onClick: () => void;
}) {
  const status = calendarState(detail, day);
  return (
    <button
      className={`planner-tile ${status === "Complete" ? "is-complete" : status === "Rest day" ? "is-rest" : status !== "Open day" ? "is-planned" : ""}`}
      type="button"
      disabled={!enabled}
      aria-pressed={selected}
      aria-current={day === today ? "date" : undefined}
      aria-label={`${labelDay(day)} · ${status}${day === today ? " · Today" : ""}`}
      onClick={onClick}
    >
      <span>{Number(day.slice(-2))}</span>
      <span aria-hidden="true">
        {status === "Complete"
          ? "✦"
          : status === "Rest day"
            ? "☾"
            : status !== "Open day"
              ? "✿"
              : "·"}
      </span>
    </button>
  );
}

export function Weekly({
  context,
  day,
  setDay,
  reflect,
}: {
  context: Context;
  day: string;
  setDay: (day: string) => void;
  reflect: (period: ReflectionPeriod) => void;
}) {
  const { plan, detail, today } = context;
  const days = weekDays(day);
  const first = days[0];
  const last = days[6];
  const during = (value: string) =>
    value >= first && value <= last && inPlan(value, plan);
  const exams = detail.exams.filter((exam) => during(exam.day));
  const deadlines = detail.goals.filter((row) => during(row.endsOn));
  const milestones = detail.milestones.filter(
    (row) => row.dueOn && during(row.dueOn),
  );
  const tasks = detail.tasks.filter((row) => row.dueOn && during(row.dueOn));
  const completed = detail.activities.filter(
    (row) => row.completedAt !== null && during(row.day),
  );
  const move = (direction: number) =>
    setDay(bounded(shiftDay(day, 7 * direction), plan));
  return (
    <>
      <section className="surface planner-panel" aria-label="Weekly planner">
        <header>
          <div>
            <h2>Weekly planner</h2>
            <p className="muted">
              {labelDay(first)} – {labelDay(last)}
            </p>
          </div>
          <div className="planner-actions">
            <button
              type="button"
              className="icon-button"
              disabled={first <= plan.startsOn}
              aria-label="Previous week"
              onClick={() => move(-1)}
            >
              <ChevronLeft size={20} />
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={last >= plan.endsOn}
              onClick={() => move(1)}
            >
              Plan next week <ChevronRight size={16} />
            </button>
            <button
              type="button"
              className="button secondary"
              onClick={() => reflect("week")}
            >
              Weekly reflection
            </button>
          </div>
        </header>
        <div
          className="planner-week-grid"
          role="group"
          aria-label="Planned activities by day"
        >
          {days.map((date) => {
            const entries = detail.activities.filter((row) => row.day === date);
            const rest = detail.days.find(
              (row) => row.day === date && row.rest,
            );
            return (
              <article
                className="planner-week-day"
                key={date}
                data-selected={date === day}
              >
                <header>
                  <div>
                    <strong>{weekdayNames[dayIndex(date)]}</strong>
                    <small>
                      {labelDay(date, { month: "short", day: "numeric" })}
                      {date === today ? " · Today" : ""}
                    </small>
                  </div>
                  <Tile
                    day={date}
                    today={today}
                    detail={detail}
                    selected={date === day}
                    enabled={inPlan(date, plan)}
                    onClick={() => setDay(date)}
                  />
                </header>
                {rest && (
                  <p className="planner-week-rest">
                    ☾ Rest day{rest.notes ? ` · ${rest.notes}` : ""}
                  </p>
                )}
                {entries.length ? (
                  <ul>
                    {entries.map((entry) => (
                      <li
                        key={entry.id}
                        data-complete={entry.completedAt !== null}
                      >
                        <span aria-hidden="true">
                          {entry.completedAt !== null ? "✦" : "✧"}
                        </span>
                        <span>
                          <strong>{entry.title}</strong>
                          <small>
                            {activityKinds[entry.kind]}
                            {entry.minute !== null
                              ? ` · ${timeLabel(entry.minute)}`
                              : ""}
                            {entry.taskId ? " · Linked task" : ""}
                          </small>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  !rest && (
                    <p className="muted planner-week-empty">
                      Room for something gentle.
                    </p>
                  )
                )}
              </article>
            );
          })}
        </div>
        <Targets context={context} day={first} period="week" />
        <div className="planner-columns">
          <section className="planner-entry">
            <h3>Exams and deadlines</h3>
            {!(exams.length + deadlines.length + tasks.length) && (
              <p className="muted">Nothing scheduled this week.</p>
            )}
            <ul className="planner-simple">
              {exams.map((row) => (
                <li key={row.id}>
                  {row.title} · {labelDay(row.day)}
                </li>
              ))}
              {deadlines.map((row) => (
                <li key={row.id}>
                  {row.title} · {labelDay(row.endsOn)}
                </li>
              ))}
              {tasks.map((row) => (
                <li key={row.id}>
                  {row.title} · {labelDay(row.dueOn!)}
                </li>
              ))}
            </ul>
          </section>
          <section className="planner-entry">
            <h3>Milestones and completed activities</h3>
            {!(milestones.length + completed.length) && (
              <p className="muted">Room to plan the week.</p>
            )}
            <ul className="planner-simple">
              {milestones.map((row) => (
                <li key={row.id}>
                  {row.title} · {labelDay(row.dueOn!)}
                  {row.completedAt !== null ? " ✓" : ""}
                </li>
              ))}
              {completed.map((row) => (
                <li key={row.id}>{row.title} ✓</li>
              ))}
            </ul>
          </section>
        </div>
      </section>
      <Daily context={context} day={day} setDay={setDay} />
    </>
  );
}

export function Calendar({
  context,
  day,
  setDay,
}: {
  context: Context;
  day: string;
  setDay: (day: string) => void;
}) {
  const { plan, detail, today } = context;
  return (
    <>
      <section className="surface planner-panel" aria-label="Plan calendar">
        <header>
          <div>
            <h2>Calendar</h2>
            <p className="muted">
              {labelDay(day, { month: "long", year: "numeric" })}
            </p>
          </div>
          <div className="planner-actions">
            <button
              className="icon-button"
              type="button"
              aria-label="Previous month"
              disabled={day.slice(0, 7) <= plan.startsOn.slice(0, 7)}
              onClick={() => setDay(bounded(changeMonth(day, -1), plan))}
            >
              <ChevronLeft size={20} />
            </button>
            <button
              className="icon-button"
              type="button"
              aria-label="Next month"
              disabled={day.slice(0, 7) >= plan.endsOn.slice(0, 7)}
              onClick={() => setDay(bounded(changeMonth(day, 1), plan))}
            >
              <ChevronRight size={20} />
            </button>
          </div>
        </header>
        <div className="planner-grid">
          {weekdayNames.map((name) => (
            <small key={name}>{name.slice(0, 3)}</small>
          ))}
          {monthDays(day).map((date) => (
            <Tile
              day={date}
              key={date}
              today={today}
              detail={detail}
              enabled={
                inPlan(date, plan) && date.slice(0, 7) === day.slice(0, 7)
              }
              selected={date === day}
              onClick={() => setDay(date)}
            />
          ))}
        </div>
        <p className="muted">✦ Completed · ☾ Rest · ✿ Planned · · Open</p>
      </section>
      <Daily context={context} day={day} setDay={setDay} />
    </>
  );
}

const prompts = [
  "What went well today?",
  "What did I learn?",
  "What was challenging?",
  "What would I like to try tomorrow?",
  "What am I proud of?",
  "What helped me stay focused?",
  "What could make my routine more manageable?",
];
export function Reflections({
  plan,
  detail,
  day,
  period,
  setPeriod,
}: Pick<Context, "plan" | "detail"> & {
  day: string;
  period: ReflectionPeriod;
  setPeriod: (period: ReflectionPeriod) => void;
}) {
  const date =
    period === "week"
      ? weekDays(day)[0]
      : period === "review"
        ? plan.endsOn
        : day;
  const saved = detail.reflections.find(
    (row) => row.day === date && row.period === period,
  );
  return (
    <section className="surface planner-panel">
      <header>
        <h2>Reflections</h2>
        <div
          className="planner-actions"
          role="group"
          aria-label="Reflection period"
        >
          {(["day", "week", "review"] as const).map((row) => (
            <button
              className="button secondary"
              type="button"
              key={row}
              aria-pressed={period === row}
              onClick={() => setPeriod(row)}
            >
              {row === "day"
                ? "Daily"
                : row === "week"
                  ? "Weekly"
                  : "Plan review"}
            </button>
          ))}
        </div>
      </header>
      <p className="muted">
        Reflections are optional. They are stored in the workspace database
        without encryption. Anyone with access to the database or your shared
        workspace can read them.
      </p>
      <ReflectionEditor
        key={`${plan.id}:${date}:${period}`}
        plan={plan}
        date={date}
        period={period}
        saved={saved?.body ?? ""}
      />
    </section>
  );
}

function ReflectionEditor({
  plan,
  date,
  period,
  saved,
}: {
  plan: Plan;
  date: string;
  period: ReflectionPeriod;
  saved: string;
}) {
  const { act, busy } = usePlanner();
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <form
      className="form-stack"
      onSubmit={async (event) => {
        event.preventDefault();
        if (
          await act({
            type: "saveReflection",
            planId: plan.id,
            day: date,
            period,
            body: draft ?? saved,
          })
        )
          setDraft(null);
      }}
    >
      <label>
        {period === "week" ? `Week of ${labelDay(date)}` : labelDay(date)}
        <textarea
          rows={7}
          maxLength={12000}
          value={draft ?? saved}
          onChange={(event) => setDraft(event.target.value)}
        />
      </label>
      <details>
        <summary>Reflection prompts</summary>
        <ul className="planner-list">
          {prompts.map((prompt) => (
            <li key={prompt}>
              <button
                type="button"
                className="text-link"
                onClick={() => {
                  const body = draft ?? saved;
                  setDraft(
                    `${body}${body ? "\n\n" : ""}${prompt}\n`.slice(0, 12000),
                  );
                }}
              >
                {prompt}
              </button>
            </li>
          ))}
        </ul>
      </details>
      <div className="planner-actions">
        <button
          type="submit"
          className="button primary"
          disabled={busy || draft === null || !(draft ?? saved).trim()}
        >
          Save reflection
        </button>
        {saved && (
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={async () => {
              if (
                await act({
                  type: "saveReflection",
                  planId: plan.id,
                  day: date,
                  period,
                  body: "",
                })
              )
                setDraft(null);
            }}
          >
            Delete reflection
          </button>
        )}
      </div>
    </form>
  );
}
