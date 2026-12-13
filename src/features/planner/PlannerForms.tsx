import { connectedDaily } from "../workspace/daily-life";
import { usePlannerAction } from "./planner-store";
import { useState, type ReactNode } from "react";
import { Dialog } from "../../components/ui/dialog";
import { shiftDay } from "../rituals/calendar";
import { webWorkspace } from "../../services/web-workspace";
import {
  activityKinds,
  colors,
  covers,
  coverStyles,
  filterKind,
  goalDone,
  metrics,
  reminderKinds,
  templates,
  timeLabel,
  usePlanner,
  type Action,
  type Activity,
  type ActivityInput,
  type Day,
  type Detail,
  type Goal,
  type GoalInput,
  type Metric,
  type Milestone,
  type Period,
  type Plan,
  type PlanInput,
  type Priority,
  type Progress,
  type ReminderKind,
  type Target,
} from "./planner-store";

const value = (data: FormData, name: string) => String(data.get(name) ?? "");
const optional = (data: FormData, name: string) => value(data, name) || null;
const number = (data: FormData, name: string) => Number(value(data, name));
const time = (value: string) =>
  value ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3)) : null;
export type OpenForm = (form: ReactNode) => void;

function Form({
  title,
  description,
  close,
  submit,
  children,
  label = "Save",
}: {
  title: string;
  description: string;
  close: () => void;
  submit: (form: FormData) => Promise<boolean>;
  children?: ReactNode;
  label?: string;
}) {
  const { busy, error, refresh } = usePlanner();
  const [dirty, setDirty] = useState(false);
  return (
    <Dialog
      title={title}
      description={description}
      onClose={close}
      busy={busy}
      dirty={dirty}
    >
      <form
        className="form-stack"
        onChangeCapture={() => setDirty(true)}
        onSubmit={async (event) => {
          event.preventDefault();
          if (await submit(new FormData(event.currentTarget))) close();
        }}
      >
        {children && (
          <fieldset className="form-stack" disabled={busy}>
            {children}
          </fieldset>
        )}
        {connectedDaily() && (
          <p className="muted">
            Connected ordinary records only. Private notes remain on the server
            and cannot be edited here.
          </p>
        )}
        {error && (
          <p className="field-error" role="alert">
            {error}
            <button
              type="button"
              className="text-link"
              onClick={() => void refresh()}
            >
              Retrieve latest records (keep draft)
            </button>
          </p>
        )}
        <div className="dialog-actions">
          <button
            className="button secondary"
            type="button"
            onClick={close}
            disabled={busy}
          >
            Cancel
          </button>
          <button className="button primary" type="submit" disabled={busy}>
            {busy ? "Saving…" : label}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function Confirm({
  title,
  description,
  action,
  close,
}: {
  title: string;
  description: string;
  action: Action;
  close: () => void;
}) {
  const act = usePlannerAction();
  return (
    <Form
      title={title}
      description={description}
      label="Confirm removal"
      close={close}
      submit={() => act(action)}
    />
  );
}

export function PlanForm({
  plan,
  today,
  close,
}: {
  plan?: Plan;
  today: string;
  close: () => void;
}) {
  const act = usePlannerAction();
  const [start, setStart] = useState(plan?.startsOn ?? today);
  const [end, setEnd] = useState(plan?.endsOn ?? shiftDay(today, 29));
  const [color, setColor] = useState<PlanInput["color"]>(
    plan?.color ?? "lavender",
  );
  const [cover, setCover] = useState<PlanInput["cover"]>(
    plan?.cover ?? "celestialNight",
  );
  const [rewards, setRewards] = useState(plan?.rewards ?? true);
  return (
    <Form
      title={plan ? "Edit plan" : "New plan"}
      description="Choose the dates and cover for your planner."
      close={close}
      label="Save plan"
      submit={(form) =>
        act({
          type: "savePlan",
          id: plan?.id ?? null,
          template: optional(form, "template"),
          input: {
            title: value(form, "title"),
            description: value(form, "description"),
            startsOn: start,
            endsOn: end,
            color,
            cover,
            rewards,
          },
        })
      }
    >
      <label>
        Plan name
        <input
          name="title"
          maxLength={120}
          required
          defaultValue={plan?.title}
          data-initial-focus
        />
      </label>
      <label>
        Description
        <textarea
          name="description"
          maxLength={3000}
          rows={3}
          defaultValue={plan?.description}
        />
      </label>
      {!plan && (
        <label>
          Starter template
          <select name="template" defaultValue="">
            <option value="">Blank plan</option>
            {Object.entries(templates).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="planner-fields">
        <label>
          Start date
          <input
            type="date"
            value={start}
            required
            onChange={(event) => setStart(event.target.value)}
          />
        </label>
        <label>
          End date
          <input
            type="date"
            value={end}
            min={start}
            required
            onChange={(event) => setEnd(event.target.value)}
          />
        </label>
        <button
          type="button"
          className="button secondary"
          disabled={!start}
          onClick={() => setEnd(shiftDay(start, 29))}
        >
          Use 30 days
        </button>
      </div>
      <section
        className="planner-customize"
        aria-labelledby="planner-cover-label"
      >
        <header className="planner-customize-header">
          <div>
            <h3 id="planner-cover-label">Make this cover yours</h3>
            <p className="muted">Choose a little decoration for this plan.</p>
          </div>
          <button
            type="button"
            className="text-link"
            onClick={() => {
              setCover("celestialNight");
              setColor("lavender");
              setRewards(true);
            }}
          >
            Restore defaults
          </button>
        </header>
        <div
          className="planner-cover-options"
          role="group"
          aria-label="Planner cover style"
        >
          {([...coverStyles, "moon", "stars", "garden", "ribbon"] as const).map(
            (style) => (
              <button
                type="button"
                key={style}
                className={`planner-cover-option planner-cover-${style}`}
                aria-pressed={cover === style}
                onClick={() => setCover(style)}
              >
                <span className="planner-cover-glyph" aria-hidden="true">
                  {style === "botanicalGarden" || style === "garden"
                    ? "✿"
                    : style === "moon"
                      ? "☾"
                      : style === "ribbon"
                        ? "⌘"
                        : style === "peachDaydream"
                          ? "☼"
                          : style === "minimalCream"
                            ? "·"
                            : style === "lavenderJournal"
                              ? "▤"
                              : "✦"}
                </span>
                <span>{covers[style]}</span>
              </button>
            ),
          )}
        </div>
        <div className="planner-fields planner-accent-field">
          <label>
            Accent color
            <select
              name="color"
              value={color}
              onChange={(event) =>
                setColor(event.target.value as PlanInput["color"])
              }
            >
              {colors.map((item) => (
                <option key={item} value={item}>
                  {item[0].toUpperCase() + item.slice(1)}
                </option>
              ))}
            </select>
          </label>
          <input type="hidden" name="cover" value={cover} />
        </div>
      </section>
      <label className="planner-check">
        <input
          type="checkbox"
          checked={rewards}
          onChange={(event) => setRewards(event.target.checked)}
        />{" "}
        Show decorative milestone stars
      </label>
    </Form>
  );
}

function PriorityField({ current }: { current?: Priority }) {
  return (
    <label>
      Priority
      <select name="priority" defaultValue={current ?? "normal"}>
        <option value="gentle">Low</option>
        <option value="normal">Normal</option>
        <option value="high">High</option>
      </select>
    </label>
  );
}

export function GoalForm({
  plan,
  detail,
  goal,
  close,
}: {
  plan: Plan;
  detail: Detail;
  goal?: Goal;
  close: () => void;
}) {
  const act = usePlannerAction();
  const [metric, setMetric] = useState<Metric>(goal?.metric ?? "manual");
  const [filter, setFilter] = useState(goal?.filterId ?? "");
  const options = detail.filters.filter(
    (row) => row.kind === filterKind(metric),
  );
  return (
    <Form
      title={goal ? "Edit goal" : "New goal"}
      description="Set a target and choose how progress is measured."
      close={close}
      label="Save goal"
      submit={(form) =>
        act({
          type: "saveGoal",
          planId: plan.id,
          id: goal?.id ?? null,
          input: {
            title: value(form, "title"),
            description: value(form, "description"),
            category: value(form, "category"),
            priority: value(form, "priority") as Priority,
            startsOn: value(form, "start"),
            endsOn: value(form, "end"),
            target: number(form, "target"),
            unit: value(form, "unit"),
            metric,
            filterId: filter || null,
          } satisfies GoalInput,
        })
      }
    >
      <label>
        Goal title
        <input
          name="title"
          maxLength={140}
          required
          defaultValue={goal?.title}
          data-initial-focus
        />
      </label>
      <label>
        Description
        <textarea
          name="description"
          maxLength={3000}
          rows={3}
          defaultValue={goal?.description}
        />
      </label>
      <div className="planner-fields">
        <label>
          Category
          <input name="category" maxLength={60} defaultValue={goal?.category} />
        </label>
        <PriorityField current={goal?.priority} />
        <label>
          Goal start
          <input
            name="start"
            type="date"
            min={plan.startsOn}
            max={plan.endsOn}
            defaultValue={goal?.startsOn ?? plan.startsOn}
            required
          />
        </label>
        <label>
          Target date
          <input
            name="end"
            type="date"
            min={plan.startsOn}
            max={plan.endsOn}
            defaultValue={goal?.endsOn ?? plan.endsOn}
            required
          />
        </label>
      </div>
      <div className="planner-fields">
        <label>
          Target value
          <input
            name="target"
            type="number"
            min={0.000001}
            max={1_000_000_000}
            step="any"
            defaultValue={goal?.target ?? 1}
            required
          />
        </label>
        <label>
          Measurement unit
          <input
            name="unit"
            maxLength={45}
            defaultValue={goal?.unit ?? "sessions"}
            placeholder="Pages, hours, or your own"
            required
          />
        </label>
      </div>
      <label>
        Tracking method
        <select
          value={metric}
          onChange={(event) => {
            setMetric(event.target.value as Metric);
            setFilter("");
          }}
        >
          {Object.entries(metrics).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {filterKind(metric) && (
        <label>
          Linked activity
          <select
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          >
            <option value="">All matching activity</option>
            {filter && !options.some((row) => row.id === filter) && (
              <option value={filter}>Previously linked item (removed)</option>
            )}
            {options.map((row) => (
              <option key={row.id} value={row.id}>
                {row.title}
              </option>
            ))}
          </select>
        </label>
      )}
    </Form>
  );
}

export function ProgressForm({
  plan,
  goal,
  row,
  today,
  close,
}: {
  plan: Plan;
  goal: Goal;
  row?: Progress;
  today: string;
  close: () => void;
}) {
  const act = usePlannerAction();
  const [id] = useState(() => row?.id ?? crypto.randomUUID());
  const start = [plan.startsOn, goal.startsOn].sort()[1];
  const end = [plan.endsOn, goal.endsOn, today].sort()[0];
  return (
    <Form
      title={row ? "Edit progress" : "Log progress"}
      description={goal.title}
      close={close}
      submit={(form) =>
        act({
          type: "saveProgress",
          goalId: goal.id,
          id,
          day: value(form, "day"),
          amount: number(form, "amount"),
          notes: value(form, "notes"),
        })
      }
    >
      <div className="planner-fields">
        <label>
          Date
          <input
            name="day"
            type="date"
            min={start}
            max={end}
            defaultValue={row?.day ?? end}
            required
          />
        </label>
        <label>
          Amount ({goal.unit})
          <input
            name="amount"
            type="number"
            min={0.000001}
            max={1_000_000_000}
            step="any"
            defaultValue={row?.amount ?? 1}
            required
          />
        </label>
      </div>
      {!connectedDaily() && (
        <label>
          Notes
          <textarea
            name="notes"
            maxLength={1200}
            rows={3}
            defaultValue={row?.notes}
          />
        </label>
      )}
    </Form>
  );
}

export function ActivityForm({
  plan,
  detail,
  day,
  activity,
  close,
}: {
  plan: Plan;
  detail: Detail;
  day: string;
  activity?: Activity;
  close: () => void;
}) {
  const act = usePlannerAction();
  const [linked, setLinked] = useState(activity?.taskId ?? "");
  return (
    <Form
      title={activity ? "Edit activity" : "Plan an activity"}
      description="Start with a date. Adding a time is optional."
      close={close}
      label="Save activity"
      submit={(form) =>
        act({
          type: "saveActivity",
          planId: plan.id,
          id: activity?.id ?? null,
          input: {
            title: value(form, "title"),
            kind: value(form, "kind") as ActivityInput["kind"],
            notes: value(form, "notes"),
            day: value(form, "day"),
            minute: time(value(form, "time")),
            priority: value(form, "priority") as Priority,
            goalId: optional(form, "goal"),
            taskId: linked || null,
          },
        })
      }
    >
      <label>
        Link existing task
        <select
          value={linked}
          onChange={(event) => setLinked(event.target.value)}
        >
          <option value="">None</option>
          {detail.tasks.map((task) => (
            <option value={task.id} key={task.id}>
              {task.title}
            </option>
          ))}
        </select>
      </label>
      <label>
        Activity title
        <input
          name="title"
          maxLength={160}
          required={!linked}
          disabled={!!linked}
          defaultValue={activity?.title}
        />
      </label>
      <div className="planner-fields">
        <label>
          Activity type
          <select name="kind" defaultValue={activity?.kind ?? "other"}>
            {Object.entries(activityKinds).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <PriorityField current={activity?.priority} />
        <label>
          Scheduled date
          <input
            name="day"
            type="date"
            min={plan.startsOn}
            max={plan.endsOn}
            defaultValue={activity?.day ?? day}
            required
          />
        </label>
        <label>
          Optional time
          <input
            name="time"
            type="time"
            defaultValue={
              activity?.minute == null ? "" : timeLabel(activity.minute)
            }
          />
        </label>
      </div>
      <label>
        Related monthly goal
        <select name="goal" defaultValue={activity?.goalId ?? ""}>
          <option value="">None</option>
          {detail.goals.map((goal) => (
            <option key={goal.id} value={goal.id}>
              {goal.title}
            </option>
          ))}
        </select>
      </label>
      {!connectedDaily() && (
        <label>
          Notes
          <textarea
            name="notes"
            maxLength={3000}
            rows={3}
            defaultValue={activity?.notes}
          />
        </label>
      )}
    </Form>
  );
}

export function MoveForm({
  plan,
  activity,
  close,
}: {
  plan: Plan;
  activity: Activity;
  close: () => void;
}) {
  const act = usePlannerAction();
  return (
    <Form
      title="Reschedule activity"
      description={activity.title}
      close={close}
      submit={(form) =>
        act({ type: "moveActivity", id: activity.id, day: value(form, "day") })
      }
    >
      <label>
        New date
        <input
          name="day"
          type="date"
          required
          min={plan.startsOn}
          max={plan.endsOn}
          defaultValue={activity.day}
        />
      </label>
    </Form>
  );
}

export function MilestoneForm({
  plan,
  detail,
  goal,
  milestone,
  close,
}: {
  plan: Plan;
  detail: Detail;
  goal: Goal;
  milestone?: Milestone;
  close: () => void;
}) {
  const act = usePlannerAction();
  return (
    <Form
      title={milestone ? "Edit milestone" : "New milestone"}
      description={goal.title}
      close={close}
      label="Save milestone"
      submit={(form) =>
        act({
          type: "saveMilestone",
          goalId: goal.id,
          id: milestone?.id ?? null,
          input: {
            title: value(form, "title"),
            description: value(form, "description"),
            dueOn: optional(form, "due"),
            notes: value(form, "notes"),
            taskIds: form.getAll("tasks").map(String),
            activityIds: form.getAll("activities").map(String),
          },
        })
      }
    >
      <label>
        Milestone title
        <input
          name="title"
          required
          maxLength={140}
          defaultValue={milestone?.title}
        />
      </label>
      <label>
        Description
        <textarea
          name="description"
          rows={2}
          maxLength={3000}
          defaultValue={milestone?.description}
        />
      </label>
      <label>
        Deadline (optional)
        <input
          name="due"
          type="date"
          min={plan.startsOn}
          max={plan.endsOn}
          defaultValue={milestone?.dueOn ?? ""}
        />
      </label>
      {detail.tasks.length > 0 && (
        <fieldset>
          <legend>Associated tasks</legend>
          <div className="planner-link-items">
            {detail.tasks.map((task) => (
              <label className="planner-check" key={task.id}>
                <input
                  type="checkbox"
                  name="tasks"
                  value={task.id}
                  defaultChecked={milestone?.taskIds.includes(task.id)}
                />
                {task.title}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {detail.activities.length > 0 && (
        <fieldset>
          <legend>Associated activities</legend>
          <div className="planner-link-items">
            {detail.activities.map((entry) => (
              <label className="planner-check" key={entry.id}>
                <input
                  type="checkbox"
                  name="activities"
                  value={entry.id}
                  defaultChecked={milestone?.activityIds.includes(entry.id)}
                />
                {entry.title} · {entry.day}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {!connectedDaily() && (
        <label>
          Personal notes
          <textarea
            name="notes"
            rows={2}
            maxLength={3000}
            defaultValue={milestone?.notes}
          />
        </label>
      )}
    </Form>
  );
}

export function DayForm({
  plan,
  day,
  record,
  close,
}: {
  plan: Plan;
  day: string;
  record?: Day;
  close: () => void;
}) {
  const act = usePlannerAction();
  return (
    <Form
      title="Day notes and rest"
      description={day}
      close={close}
      submit={(form) =>
        act({
          type: "saveDay",
          planId: plan.id,
          day,
          rest: form.has("rest"),
          notes: value(form, "notes"),
        })
      }
    >
      <label className="planner-check">
        <input type="checkbox" name="rest" defaultChecked={record?.rest} /> Mark
        as a rest day
      </label>
      {!connectedDaily() && (
        <label>
          Daily notes
          <textarea
            name="notes"
            rows={5}
            maxLength={4000}
            defaultValue={record?.notes}
          />
        </label>
      )}
    </Form>
  );
}

export function TargetForm({
  plan,
  detail,
  day,
  period,
  target,
  close,
}: {
  plan: Plan;
  detail: Detail;
  day: string;
  period: Period;
  target?: Target;
  close: () => void;
}) {
  const act = usePlannerAction();
  return (
    <Form
      title={period === "day" ? "Daily target" : "Weekly target"}
      description="Set a smaller target for one of this plan’s goals."
      close={close}
      submit={(form) =>
        act({
          type: "saveTarget",
          planId: plan.id,
          goalId: value(form, "goal"),
          day,
          period,
          target: number(form, "target"),
        })
      }
    >
      <label>
        Goal
        <select name="goal" defaultValue={target?.goalId}>
          {detail.goals.map((goal) => (
            <option key={goal.id} value={goal.id}>
              {goal.title} ({goal.unit})
            </option>
          ))}
        </select>
      </label>
      <label>
        Target value
        <input
          name="target"
          type="number"
          min={0.000001}
          max={1_000_000_000}
          step="any"
          defaultValue={target?.target ?? 1}
          required
        />
      </label>
    </Form>
  );
}

export function DuplicateForm({
  plan,
  detail,
  today,
  carry,
  close,
}: {
  plan: Plan;
  detail: Detail;
  today: string;
  carry?: boolean;
  close: () => void;
}) {
  const act = usePlannerAction();
  const unfinished = detail.goals.filter((goal) => !goalDone(goal));
  return (
    <Form
      title={carry ? "Carry goals forward" : "Duplicate plan"}
      description="Copy editable structure to new dates. The copy starts with fresh progress."
      close={close}
      label="Create new plan"
      submit={(form) =>
        act({
          type: "duplicate",
          id: plan.id,
          startsOn: value(form, "start"),
          title: value(form, "title"),
          goalIds: carry ? form.getAll("goals").map(String) : null,
        })
      }
    >
      <label>
        New plan name
        <input
          name="title"
          defaultValue={`${plan.title.slice(0, 108)} ${carry ? "next" : "copy"}`}
          maxLength={120}
          required
        />
      </label>
      <label>
        New start date
        <input
          name="start"
          type="date"
          defaultValue={today > plan.endsOn ? today : shiftDay(plan.endsOn, 1)}
          required
        />
      </label>
      {carry && (
        <fieldset>
          <legend>Unfinished goals to carry</legend>
          {unfinished.map((goal) => (
            <label className="planner-check" key={goal.id}>
              <input name="goals" type="checkbox" value={goal.id} />
              {goal.title}
            </label>
          ))}
        </fieldset>
      )}
    </Form>
  );
}

export function ReminderForm({
  plan,
  detail,
  kind,
  ownerId,
  close,
}: {
  plan: Plan;
  detail: Detail;
  kind: ReminderKind;
  ownerId?: string;
  close: () => void;
}) {
  const act = usePlannerAction();
  const entry = detail.reminders.find(
    (row) => row.kind === kind && row.ownerId === (ownerId ?? null),
  );
  return (
    <Form
      title={reminderKinds[kind]}
      description={
        webWorkspace || connectedDaily()
          ? "Due reminders appear in Reminder Center when the shared workspace is reachable."
          : "Windows delivers eligible notifications while TA-DA runs, including in the tray."
      }
      close={close}
      submit={(form) =>
        act({
          type: "saveReminder",
          planId: plan.id,
          kind,
          ownerId: ownerId ?? null,
          enabled: form.has("enabled"),
          minute: time(value(form, "time")) ?? 0,
        })
      }
    >
      <label className="planner-check">
        <input
          type="checkbox"
          name="enabled"
          defaultChecked={entry?.enabled ?? true}
        />{" "}
        Enable reminder
      </label>
      <label>
        Local time
        <input
          name="time"
          type="time"
          required
          defaultValue={timeLabel(entry?.minute ?? 1080)}
        />
      </label>
      <p className="muted">
        Uses the quiet hours and notification preferences in Reminder Center.
      </p>
    </Form>
  );
}
