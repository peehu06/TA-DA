import type { LearningData } from "./learning-service";

export function localDate(day: Date) {
  return [day.getFullYear(), day.getMonth() + 1, day.getDate()]
    .map((value, index) => String(value).padStart(index === 0 ? 4 : 2, "0"))
    .join("-");
}

export function dateLabel(value: string) {
  return new Date(value + "T12:00:00").toLocaleDateString(undefined, {
    dateStyle: "medium",
  });
}

export function calendarDays(from: string, to: string) {
  return (
    (Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) /
    86_400_000
  );
}

export function countdown(today: Date, date: string) {
  const days = calendarDays(localDate(today), date);
  return days === 0
    ? "Today"
    : days === 1
      ? "Tomorrow"
      : days < 0
        ? `${Math.abs(days)} days ago`
        : `${days} days away`;
}

export function progress(items: { completed: boolean }[]) {
  const complete = items.filter((item) => item.completed).length;
  return {
    complete,
    total: items.length,
    percent: items.length ? Math.round((100 * complete) / items.length) : 0,
  };
}

export function studyTree(data: LearningData) {
  const subjects = new Map(
    data.subjects.map((subject) => [subject.id, subject]),
  );
  const units = new Map(data.units.map((unit) => [unit.id, unit]));
  const chapters = new Map(
    data.chapters.map((chapter) => [chapter.id, chapter]),
  );
  function subjectForTopic(chapterId: string) {
    const unit = units.get(chapters.get(chapterId)?.unitId ?? "");
    return subjects.get(unit?.subjectId ?? "");
  }
  const courses = new Map(data.courses.map((course) => [course.id, course]));
  const activeSubjects = data.subjects.filter(
    (subject) => !courses.get(subject.courseId)?.archived,
  );
  return { subjectForTopic, activeSubjects };
}

export function upcomingExams(data: LearningData, today: Date) {
  const { activeSubjects } = studyTree(data);
  const owners = new Map(
    activeSubjects.map((subject) => [subject.id, subject]),
  );
  const date = localDate(today);
  const exams = data.exams
    .filter(
      (exam) =>
        owners.has(exam.subjectId) &&
        exam.examOn >= date &&
        exam.status !== "completed",
    )
    .map((exam) => ({ ...exam, subject: owners.get(exam.subjectId)?.title }));
  return [
    ...exams,
    ...activeSubjects.flatMap((subject) => {
      if (
        !subject.examOn ||
        subject.examOn < date ||
        data.exams.some(
          (exam) =>
            exam.subjectId === subject.id && exam.examOn === subject.examOn,
        )
      )
        return [];
      return [
        {
          id: subject.id,
          title: `${subject.title} exam`,
          examOn: subject.examOn,
          subject: subject.title,
        },
      ];
    }),
  ].sort((a, b) => a.examOn.localeCompare(b.examOn));
}

export interface ActivitySession {
  id: string;
  targetId: string | null;
  topicId?: string | null;
  startedAt?: number | null;
  endedAt: number;
  minutes: number;
  notes: string;
}

export function studyActivity(data: LearningData): ActivitySession[] {
  return [
    ...data.studySessions.map((row) => ({
      ...row,
      targetId: row.subjectId,
      minutes: (row.endedAt - row.startedAt) / 60_000,
    })),
    ...data.focusSessions
      .filter((row) => row.subjectId)
      .map((row) => ({
        ...row,
        targetId: row.subjectId,
        minutes: row.durationMinutes,
        notes: "",
      })),
  ].sort((a, b) => b.endedAt - a.endedAt);
}

export function practiceActivity(data: LearningData): ActivitySession[] {
  return [
    ...data.practiceSessions.map((row) => ({
      ...row,
      targetId: row.skillId,
      minutes: (row.endedAt - row.startedAt) / 60_000,
    })),
    ...data.focusSessions
      .filter((row) => row.skillId)
      .map((row) => ({
        ...row,
        targetId: row.skillId,
        minutes: row.durationMinutes,
        notes: "",
      })),
  ].sort((a, b) => b.endedAt - a.endedAt);
}

export function activityWeek(sessions: ActivitySession[], today: Date) {
  const days = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() - 6 + index,
    );
    return { day, key: localDate(day), minutes: 0 };
  });
  const lookup = new Map(days.map((day) => [day.key, day]));
  for (const row of sessions) {
    const match = lookup.get(localDate(new Date(row.endedAt)));
    if (match) match.minutes += row.minutes;
  }
  return { days, minutes: days.reduce((sum, day) => sum + day.minutes, 0) };
}

export function hours(minutes: number) {
  return (minutes / 60).toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export function duration(minutes: number) {
  return `${Math.round(minutes).toLocaleString()} min`;
}

export function revisionSummary(
  revisions: LearningData["revisions"],
  today: Date,
) {
  const date = localDate(today);
  const recent = revisions.filter((revision) => {
    const age = calendarDays(localDate(new Date(revision.completedAt)), date);
    return age >= 0 && age < 7;
  });
  return {
    recent: recent.length,
    activeDays: new Set(
      recent.map((revision) => localDate(new Date(revision.completedAt))),
    ).size,
    onTime: recent.filter(
      (revision) =>
        revision.scheduledOn &&
        calendarDays(
          localDate(new Date(revision.completedAt)),
          revision.scheduledOn,
        ) >= 0,
    ).length,
    scheduled: recent.filter((revision) => revision.scheduledOn).length,
  };
}
