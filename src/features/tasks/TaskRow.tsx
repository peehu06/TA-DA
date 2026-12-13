import { useState } from "react";
import {
  CalendarDays,
  Check,
  Pencil,
  Sparkle,
  Sparkles,
  Trash2,
} from "lucide-react";
import { message, type Task } from "../../services/storage";
import { useUniverse } from "../../stores/universe";
import { DataError } from "../../components/State";
import { dueDate } from "./task-dates";
import { playFocusChime, unlockFocusAudio } from "../focus/focus-audio";
import { useLittleGenieIntent } from "../starmind/GenieIntent";
import { geniePrompts } from "../starmind/genie-prompts";

export function TaskRow({
  task,
  edit,
  remove,
  genieShortcut = false,
}: {
  task: Task;
  edit?: (task: Task) => void;
  remove?: (task: Task) => void;
  genieShortcut?: boolean;
}) {
  const complete = useUniverse((state) => state.complete);
  const [busy, setBusy] = useState(false);
  const [celebrate, setCelebrate] = useState(false);
  const [error, setError] = useState("");
  const checked = task.completedAt !== null;
  const preferences = useUniverse((state) => state.preferences);
  const effects = preferences?.studio?.effects;
  const genie = useLittleGenieIntent();
  const categoryColor = Array.from(task.category.toLowerCase()).reduce(
    (sum, letter) => (sum * 31 + (letter.codePointAt(0) ?? 0)) % 5,
    0,
  );
  async function toggle() {
    setBusy(true);
    setError("");
    setCelebrate(false);
    try {
      if (
        !checked &&
        preferences?.studio?.audio.tasks &&
        !preferences.studio.audio.mute
      ) {
        void unlockFocusAudio();
      }
      await complete(task.id, !checked, task.updatedAt);
      if (!checked) {
        setCelebrate(
          effects?.celebration !== false &&
            effects?.intensity !== "off" &&
            !preferences?.reducedMotion &&
            !window.matchMedia?.(
              "(prefers-reduced-motion: reduce), (forced-colors: active)",
            ).matches,
        );
        playFocusChime("tasks");
      }
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <li
      className="task-item"
      data-priority={task.priority}
      data-completed={checked}
    >
      <div className="task-row">
        <button
          className="task-checkbox"
          type="button"
          role="checkbox"
          aria-checked={checked}
          disabled={busy}
          aria-label={`Complete ${task.title}`}
          onClick={() => void toggle()}
        >
          {checked ? (
            <Check size={15} aria-hidden="true" />
          ) : (
            <Sparkle size={11} aria-hidden="true" />
          )}
          {celebrate && (
            <Sparkles
              className="task-sparkle"
              aria-hidden="true"
              size={22}
              onAnimationEnd={() => setCelebrate(false)}
            />
          )}
        </button>
        <div className="task-text">
          <span className={checked ? "completed-title" : ""}>{task.title}</span>
          {task.description && <small>{task.description}</small>}
          {(task.category || task.dueAt !== null) && (
            <div className="task-meta">
              {task.category && (
                <span
                  className="task-category"
                  data-category-tone={categoryColor}
                >
                  {task.category}
                </span>
              )}
              {task.dueAt !== null && (
                <time dateTime={new Date(task.dueAt).toISOString()}>
                  <CalendarDays size={13} /> {dueDate.format(task.dueAt)}
                </time>
              )}
            </div>
          )}
        </div>
        <span className={`priority priority-${task.priority}`}>
          {task.priority}
        </span>
        {(edit || remove || (genieShortcut && genie.available)) && (
          <div className="task-actions">
            {genieShortcut && genie.available && (
              <button
                className="icon-button genie-task-action"
                type="button"
                title="Open a fresh Little Genie chat"
                aria-label={`Open a fresh Little Genie chat to break down ${task.title}`}
                onClick={() =>
                  genie.prepare({
                    prompt: geniePrompts.taskBreakdown.prompt,
                    context: { kind: "task", id: task.id },
                  })
                }
              >
                <Sparkles size={16} aria-hidden="true" />
              </button>
            )}
            {edit && (
              <button
                className="icon-button"
                type="button"
                onClick={() => edit(task)}
                aria-label={`Edit ${task.title}`}
              >
                <Pencil size={16} />
              </button>
            )}
            {remove && (
              <button
                className="icon-button"
                type="button"
                onClick={() => remove(task)}
                aria-label={`Delete ${task.title}`}
              >
                <Trash2 size={16} />
              </button>
            )}
          </div>
        )}
      </div>
      {error && <DataError error={error} />}
    </li>
  );
}
