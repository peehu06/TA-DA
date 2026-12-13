import { useState } from "react";
import { useSearchParams } from "react-router";
import { ListFilter, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import { DataError, EmptyState } from "../components/State";
import { IllustratedHeading } from "../components/IllustratedHeading";
import { DeleteTaskDialog } from "../features/tasks/TaskDialog";
import { TaskRow } from "../features/tasks/TaskRow";
import {
  initialTaskFilters,
  visibleTasks,
  type TaskDueFilter,
  type TaskPriorityFilter,
  type TaskSort,
  type TaskView,
} from "../features/tasks/task-selectors";
import type { Priority, Task } from "../services/storage";
import { useUniverse } from "../stores/universe";

const views: TaskView[] = [
  "All tasks",
  "Open tasks",
  "Today",
  "Upcoming",
  "Completed",
];
const dueOptions: readonly (readonly [TaskDueFilter, string])[] = [
  ["all", "Any due date"],
  ["overdue", "Overdue"],
  ["today", "Due today"],
  ["upcoming", "Upcoming dates"],
  ["no-date", "No due date"],
];
const priorities: readonly TaskPriorityFilter[] = [
  "all",
  "high",
  "normal",
  "low",
];

export function Tasks({
  add,
  edit,
  today,
}: {
  add: () => void;
  edit: (task: Task) => void;
  today: Date;
}) {
  const { tasks, load, loadError, preferences } = useUniverse();
  const [params, setParams] = useSearchParams();
  const view =
    views.find((option) => option === params.get("view")) ?? "All tasks";
  const [sort, setSort] = useState<TaskSort>("recent");
  const [deleting, setDeleting] = useState<Task | null>(null);
  const search = params.get("q") ?? "";
  const category = params.get("category") ?? initialTaskFilters.category;
  const priorityParam = params.get("priority");
  const priority: TaskPriorityFilter = priorities.includes(
    priorityParam as TaskPriorityFilter,
  )
    ? (priorityParam as TaskPriorityFilter)
    : initialTaskFilters.priority;
  const dueParam = params.get("due");
  const due = dueOptions.some(([value]) => value === dueParam)
    ? (dueParam as TaskDueFilter)
    : initialTaskFilters.due;
  const filtered = visibleTasks(tasks, view, search, sort, today, {
    category,
    priority,
    due,
  });
  const categories = Array.from(
    new Set(tasks.map((task) => task.category.trim()).filter(Boolean)),
  ).sort((first, second) => first.localeCompare(second));
  const completed = tasks.filter(
    ({ completedAt }) => completedAt !== null,
  ).length;
  const percent = tasks.length
    ? Math.round((completed / tasks.length) * 100)
    : 0;
  const setFilter = (
    name: "view" | "q" | "category" | "priority" | "due",
    value: string,
  ) => {
    const next = new URLSearchParams(params);
    const normalized =
      (name === "view" && value === "All tasks") ||
      ((name === "priority" || name === "due") && value === "all")
        ? ""
        : value;
    if (normalized) next.set(name, normalized);
    else next.delete(name);
    setParams(next, { replace: true });
  };
  const activeFilters =
    Number(Boolean(category)) +
    Number(priority !== "all") +
    Number(due !== "all");
  return (
    <>
      <IllustratedHeading
        title="TA-DA Tasks"
        description="Make a little space for what matters."
        tone="stationery"
        art={["ruled-notebook", "gold-pencil"]}
      >
        <button
          className="button primary"
          type="button"
          onClick={add}
          disabled={!preferences}
        >
          <Plus size={18} /> New task
        </button>
      </IllustratedHeading>
      {loadError && <DataError error={loadError} retry={() => void load()} />}
      {preferences && (
        <section className="surface tasks-progress" aria-label="Task progress">
          <div>
            <strong>
              {completed} of {tasks.length} complete
            </strong>
            <span>{percent}%</span>
          </div>
          <progress
            max={100}
            value={percent}
            aria-label="Percentage of tasks complete"
          />
        </section>
      )}
      <section
        className="surface task-panel stationery-panel"
        aria-label="Task list"
      >
        <div className="task-toolbar">
          <div className="task-views" role="group" aria-label="Task views">
            {views.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() =>
                  setFilter("view", option === "All tasks" ? "" : option)
                }
                aria-pressed={view === option}
              >
                {option}
              </button>
            ))}
          </div>
          <div className="task-tools">
            <div className="search-field">
              <Search size={17} />
              <input
                aria-label="Filter tasks"
                placeholder="Filter tasks…"
                value={search}
                onChange={(event) => setFilter("q", event.target.value)}
              />
              {search && (
                <button
                  className="icon-button"
                  type="button"
                  aria-label="Clear filter"
                  onClick={() => setFilter("q", "")}
                >
                  <X size={16} />
                </button>
              )}
            </div>
            <label className="sort-field">
              <ListFilter size={17} />
              <select
                aria-label="Sort tasks"
                value={sort}
                onChange={(event) => setSort(event.target.value as TaskSort)}
              >
                <option value="recent">Recently added</option>
                <option value="due">Due date</option>
                <option value="priority">Priority</option>
              </select>
            </label>
            <details className="task-filter-details">
              <summary className="button secondary">
                <SlidersHorizontal size={16} aria-hidden="true" />
                Filters
                {activeFilters > 0 && (
                  <span
                    className="task-filter-count"
                    aria-label={`${activeFilters} filters active`}
                  >
                    {activeFilters}
                  </span>
                )}
              </summary>
              <div className="task-filter-panel" id="task-filters">
                <label>
                  Category
                  <select
                    aria-label="Filter by category"
                    value={category}
                    onChange={(event) =>
                      setFilter("category", event.target.value)
                    }
                  >
                    <option value="">All categories</option>
                    {categories.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Priority
                  <select
                    aria-label="Filter by priority"
                    value={priority}
                    onChange={(event) =>
                      setFilter("priority", event.target.value)
                    }
                  >
                    <option value="all">Any priority</option>
                    {(["high", "normal", "low"] as Priority[]).map((option) => (
                      <option key={option} value={option}>
                        {option[0].toUpperCase() + option.slice(1)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Due date
                  <select
                    aria-label="Filter by due date"
                    value={due}
                    onChange={(event) => setFilter("due", event.target.value)}
                  >
                    {dueOptions.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </details>
          </div>
        </div>
        {preferences &&
          (filtered.length ? (
            <ul className="task-list">
              {filtered.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  edit={edit}
                  remove={setDeleting}
                  genieShortcut
                />
              ))}
            </ul>
          ) : (
            <EmptyState
              art="ruled-notebook"
              title={
                search.trim()
                  ? "No matching tasks"
                  : tasks.length
                    ? `Nothing in ${view.toLowerCase()}`
                    : "Your task list is open and clear"
              }
              action={
                !tasks.length &&
                !search.trim() && (
                  <button
                    className="button secondary"
                    type="button"
                    onClick={add}
                  >
                    <Plus size={17} /> Add your first task
                  </button>
                )
              }
            >
              {search.trim()
                ? "Try a different search."
                : tasks.length
                  ? "Choose another view to see more tasks."
                  : "Start with one thing you’d like to get done."}
            </EmptyState>
          ))}
        {!preferences && !loadError && (
          <p className="loading" role="status">
            Loading your tasks…
          </p>
        )}
      </section>
      {deleting && (
        <DeleteTaskDialog task={deleting} onClose={() => setDeleting(null)} />
      )}
    </>
  );
}
