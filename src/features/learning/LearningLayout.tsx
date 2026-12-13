import { createContext, useContext, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import { DataError, EmptyState } from "../../components/State";
import {
  entityNames,
  LearningEditor,
  recordEditor,
  type Editor,
} from "./LearningEditor";
import {
  duration,
  hours,
  progress,
  type ActivitySession,
  activityWeek,
} from "./learning-selectors";
import type { Entity, Inputs, LearningData, Saved } from "./learning-service";
import { useLearning } from "./learning-store";
import { Panel } from "./LearningPanel";

export { Panel } from "./LearningPanel";

export const OpenEditor = createContext<(editor: Editor) => void>(() => {});

export function LearningLayout({
  title,
  subtitle,
  kind,
  actions,
  children,
}: {
  title: string;
  subtitle: string;
  kind: "course" | "skill";
  actions?: ReactNode;
  children: (data: LearningData) => ReactNode;
}) {
  const { data, error, refresh, busy } = useLearning();
  const [editor, setEditor] = useState<Editor | null>(null);
  const open = (next: Editor) => {
    useLearning.setState({ error: null });
    setEditor(next);
  };
  return (
    <OpenEditor.Provider value={open}>
      <header className={`surface learning-hero ${kind}`}>
        <div>
          <h1>{title}</h1>
          <p>{subtitle}</p>
        </div>
        <svg viewBox="0 0 280 158" className="learning-art" aria-hidden="true">
          <ellipse
            cx="157"
            cy="79"
            rx="103"
            ry="52"
            transform="rotate(-14 157 79)"
          />
          <ellipse
            cx="157"
            cy="79"
            rx="124"
            ry="65"
            transform="rotate(-14 157 79)"
          />
          {kind === "course" ? (
            <path d="M157 51c-16-17-44-23-66-16v68c22-6 50 1 66 17 16-16 44-23 66-17V35c-22-7-50-1-66 16Zm0 0v69M103 48c13-2 29 1 43 10m-43 5c13-2 29 1 43 10m24-15c15-9 30-12 42-10m-42 25c15-9 30-12 42-10" />
          ) : (
            <path d="m71 101 36-37 46 27 40-50 35 29m-75 21 25 32M107 64l-13-29" />
          )}
          <path
            className="learning-art-stars"
            d="M55 43l2 6 6 2-6 2-2 6-2-6-6-2 6-2 2-6Zm185 65 3 8 8 3-8 3-3 8-3-8-8-3 8-3 3-8ZM206 9l2 6 6 2-6 2-2 6-2-6-6-2 6-2 2-6Z"
          />
        </svg>
        <button
          className="button primary"
          disabled={!data || busy}
          data-dialog-return
          onClick={() => open(recordEditor(kind))}
        >
          <Plus size={18} /> Add {kind}
        </button>
      </header>
      {actions && <div className="genie-shortcut-row">{actions}</div>}
      {error && !editor && (
        <DataError error={error} retry={() => void refresh()} />
      )}
      {!data && !error && (
        <p className="surface loading" role="status">
          Loading your learning records…
        </p>
      )}
      {data && <div className="learning-stack">{children(data)}</div>}
      {data && editor && (
        <LearningEditor
          editor={editor}
          data={data}
          close={() => setEditor(null)}
        />
      )}
    </OpenEditor.Provider>
  );
}

export function AddRecord<K extends Entity>({
  entity,
  values,
  label,
}: {
  entity: K;
  values: Partial<Inputs[K]>;
  label?: string;
}) {
  const open = useContext(OpenEditor);
  const busy = useLearning((state) => state.busy);
  return (
    <button
      type="button"
      className="button secondary learning-small"
      disabled={busy}
      onClick={() => open(recordEditor(entity, values))}
    >
      <Plus size={15} /> {label ?? `Add ${entityNames[entity]}`}
    </button>
  );
}

export function RecordButtons<K extends Entity>({
  entity,
  item,
  title,
  order,
}: {
  entity: K;
  item: Saved<K>;
  title: string;
  order?: { entity: "topic" | "milestone"; first: boolean; last: boolean };
}) {
  const open = useContext(OpenEditor);
  const { busy, save } = useLearning();
  return (
    <div className="learning-actions">
      {order && (
        <>
          <button
            className="icon-button"
            type="button"
            title="Move up"
            aria-label={`Move ${title} up`}
            disabled={busy || order.first}
            onClick={() =>
              void save({
                type: "move",
                entity: order.entity,
                id: item.id,
                direction: "up",
              })
            }
          >
            <ArrowUp size={17} />
          </button>
          <button
            className="icon-button"
            type="button"
            title="Move down"
            aria-label={`Move ${title} down`}
            disabled={busy || order.last}
            onClick={() =>
              void save({
                type: "move",
                entity: order.entity,
                id: item.id,
                direction: "down",
              })
            }
          >
            <ArrowDown size={17} />
          </button>
        </>
      )}
      <button
        className="icon-button"
        type="button"
        title="Edit"
        aria-label={`Edit ${title}`}
        disabled={busy}
        onClick={() => open(recordEditor(entity, item))}
      >
        <Pencil size={17} />
      </button>
      <button
        className="icon-button"
        type="button"
        title="Delete"
        aria-label={`Delete ${title}`}
        disabled={busy}
        onClick={() => open({ kind: "delete", entity, id: item.id, title })}
      >
        <Trash2 size={17} />
      </button>
    </div>
  );
}

type CompletionProps = {
  [K in "topic" | "milestone" | "step"]: { entity: K; item: Saved<K> };
}["topic" | "milestone" | "step"];

export function CompletionToggle(props: CompletionProps) {
  const { entity, item } = props;
  const { busy, save } = useLearning();
  return (
    <label className="learning-check learning-complete">
      <input
        type="checkbox"
        aria-label={`${item.title} Completed`}
        checked={item.completed}
        disabled={busy}
        onChange={(event) => {
          const completed = event.target.checked;
          const action = { type: "save" as const, id: item.id };
          switch (entity) {
            case "topic": {
              const { id: _, ...input } = props.item;
              void save({
                ...action,
                record: { entity, input: { ...input, completed } },
              });
              break;
            }
            case "milestone": {
              const { id: _, ...input } = props.item;
              void save({
                ...action,
                record: { entity, input: { ...input, completed } },
              });
              break;
            }
            case "step": {
              const { id: _, ...input } = props.item;
              void save({
                ...action,
                record: { entity, input: { ...input, completed } },
              });
            }
          }
        }}
      />
      Completed
    </label>
  );
}

export function Progress({
  items,
  label,
}: {
  items: { completed: boolean }[];
  label: string;
}) {
  const value = progress(items);
  return (
    <div className="learning-progress">
      <progress max={100} value={value.percent} aria-label={label} />
      <span>
        {value.percent}% · {value.complete}/{value.total}
      </span>
    </div>
  );
}

export function PracticeTarget({
  actual,
  goal,
}: {
  actual: number;
  goal: number;
}) {
  if (!goal)
    return <p className="muted">{duration(actual)} in the last 7 days</p>;
  return (
    <div className="learning-progress">
      <progress
        max={goal}
        value={Math.min(goal, actual)}
        aria-label="Weekly minutes against target"
      />
      <span>
        {duration(actual)} / {duration(goal)} in the last 7 days
      </span>
    </div>
  );
}

export function Resource({
  url,
  label = "Resource link",
}: {
  url: string;
  label?: string;
}) {
  return url ? (
    <a
      className="text-link"
      href={url}
      target="_blank"
      rel="noopener noreferrer"
    >
      {label}
    </a>
  ) : null;
}

export function ActivityChart({
  sessions,
  today,
  kind,
}: {
  sessions: ActivitySession[];
  today: Date;
  kind: "Study" | "Practice";
}) {
  const { days, minutes } = activityWeek(sessions, today);
  const maximum = Math.max(1, ...days.map((day) => day.minutes));
  return (
    <Panel title={`${kind} activity`}>
      <div className="learning-activity-total">
        <p>
          <strong>{duration(days[6].minutes)}</strong>
          <span>Today</span>
        </p>
        <p>
          <strong>{hours(minutes)} h</strong>
          <span>Last 7 days</span>
        </p>
      </div>
      <ol className="learning-chart">
        {days.map(({ day, key, minutes }) => (
          <li key={key}>
            <span>
              {day.toLocaleDateString(undefined, { weekday: "short" })}
            </span>
            <progress
              max={maximum}
              value={minutes}
              aria-label={day.toLocaleDateString()}
            />
            <span>{duration(minutes)}</span>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

export function History({
  sessions,
  data,
  kind,
  limit,
}: {
  sessions: ActivitySession[];
  data: LearningData;
  kind: "study" | "practice";
  limit?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const manual = kind === "study" ? data.studySessions : data.practiceSessions;
  const targets = kind === "study" ? data.subjects : data.skills;
  if (!sessions.length)
    return (
      <EmptyState art="moon-book" title="No sessions yet">
        Log a session or finish a linked interval in Star Garden.
      </EmptyState>
    );
  const visible = expanded || !limit ? sessions : sessions.slice(0, limit);
  return (
    <>
      <ul className="learning-list">
        {visible.map((row) => {
          const subject = targets.find((item) => item.id === row.targetId);
          const topic = data.topics.find((item) => item.id === row.topicId);
          const entry = manual.find((item) => item.id === row.id);
          const title = [
            subject?.title ?? "Former learning target",
            topic?.title,
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <li className="learning-row" key={row.id}>
              <div>
                <strong>{title}</strong>
                <p>
                  {new Date(row.endedAt).toLocaleString(undefined, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}{" "}
                  · {duration(row.minutes)} · {entry ? "Manual" : "Star Garden"}
                </p>
                {row.startedAt && (
                  <p>
                    Started{" "}
                    {new Date(row.startedAt).toLocaleString(undefined, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </p>
                )}
                {row.notes && <p className="learning-notes">{row.notes}</p>}
              </div>
              {entry &&
                (kind === "study" && "subjectId" in entry && entry.subjectId ? (
                  <RecordButtons
                    entity="studySession"
                    item={entry}
                    title={`${title} study session`}
                  />
                ) : kind === "practice" &&
                  "skillId" in entry &&
                  entry.skillId ? (
                  <RecordButtons
                    entity="practiceSession"
                    item={entry}
                    title={`${title} practice session`}
                  />
                ) : null)}
            </li>
          );
        })}
      </ul>
      {limit && sessions.length > limit && (
        <button className="text-link" onClick={() => setExpanded(!expanded)}>
          {expanded
            ? "Show recent sessions"
            : `Show all ${sessions.length} sessions`}
        </button>
      )}
    </>
  );
}
