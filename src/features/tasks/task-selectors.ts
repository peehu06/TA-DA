import type { Priority, Task } from "../../services/storage";
import { dayStart } from "./task-dates";

export type TaskView =
  "All tasks" | "Open tasks" | "Today" | "Upcoming" | "Completed";
export type TaskSort = "recent" | "due" | "priority";
export type TaskPriorityFilter = "all" | Priority;
export type TaskDueFilter =
  "all" | "overdue" | "today" | "upcoming" | "no-date";
export interface TaskFilters {
  category: string;
  priority: TaskPriorityFilter;
  due: TaskDueFilter;
}

export const initialTaskFilters: TaskFilters = {
  category: "",
  priority: "all",
  due: "all",
};

const priorityOrder = { high: 0, normal: 1, low: 2 };

export function visibleTasks(
  tasks: Task[],
  view: TaskView,
  query: string,
  sort: TaskSort,
  now: Date,
  filters: TaskFilters = initialTaskFilters,
) {
  const start = +dayStart(now);
  const next = +dayStart(now, 1);
  const search = query.trim().toLocaleLowerCase();
  return tasks
    .filter((task) => {
      const matches = [task.title, task.description, task.category].some(
        (value) => value.toLocaleLowerCase().includes(search),
      );
      if (!matches) return false;
      if (view === "Completed" && task.completedAt === null) return false;
      if (view === "Open tasks" && task.completedAt !== null) return false;
      if (
        view === "Today" &&
        !(
          task.completedAt === null &&
          task.dueAt !== null &&
          task.dueAt >= start &&
          task.dueAt < next
        )
      )
        return false;
      if (
        view === "Upcoming" &&
        !(
          task.completedAt === null &&
          task.dueAt !== null &&
          task.dueAt >= next
        )
      )
        return false;
      if (
        filters.category &&
        task.category.toLocaleLowerCase() !==
          filters.category.toLocaleLowerCase()
      )
        return false;
      if (filters.priority !== "all" && task.priority !== filters.priority)
        return false;
      if (filters.due === "no-date") return task.dueAt === null;
      if (filters.due === "overdue")
        return (
          task.completedAt === null && task.dueAt !== null && task.dueAt < start
        );
      if (filters.due === "today")
        return task.dueAt !== null && task.dueAt >= start && task.dueAt < next;
      if (filters.due === "upcoming")
        return task.dueAt !== null && task.dueAt >= next;
      return true;
    })
    .sort((a, b) => {
      if (sort === "priority")
        return (
          priorityOrder[a.priority] - priorityOrder[b.priority] ||
          b.createdAt - a.createdAt
        );
      if (sort === "due") {
        if (a.dueAt === b.dueAt) return b.createdAt - a.createdAt;
        if (a.dueAt === null) return 1;
        if (b.dueAt === null) return -1;
        return a.dueAt - b.dueAt;
      }
      return b.createdAt - a.createdAt;
    });
}

export function dashboardData(tasks: Task[], today: Date) {
  const start = +dayStart(today);
  const tomorrow = +dayStart(today, 1);
  const open = tasks.filter(({ completedAt }) => completedAt === null);
  const completedToday = tasks.filter(
    ({ completedAt }) =>
      completedAt !== null && completedAt >= start && completedAt < tomorrow,
  ).length;
  const dueToday = open.filter(
    ({ dueAt }) => dueAt !== null && dueAt >= start && dueAt < tomorrow,
  ).length;
  const priorities = open
    .filter(
      ({ priority, dueAt }) =>
        priority === "high" || (dueAt !== null && dueAt < tomorrow),
    )
    .sort(
      (a, b) =>
        (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity) ||
        priorityOrder[a.priority] - priorityOrder[b.priority],
    )
    .slice(0, 4);
  const week = Array.from({ length: 7 }, (_, index) => {
    const begin = dayStart(today, index - 6);
    const end = dayStart(today, index - 5);
    const count = tasks.filter(
      ({ completedAt }) =>
        completedAt !== null && completedAt >= +begin && completedAt < +end,
    ).length;
    return { begin, count };
  });
  return { open: open.length, completedToday, dueToday, priorities, week };
}
