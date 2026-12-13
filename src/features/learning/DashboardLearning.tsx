import { Link } from "react-router";
import { useLearning } from "./learning-store";
import {
  activityWeek,
  countdown,
  dateLabel,
  studyActivity,
  upcomingExams,
} from "./learning-selectors";
import { Panel } from "./LearningPanel";

export function DashboardLearning({ today }: { today: Date }) {
  const data = useLearning((state) => state.data);
  const error = useLearning((state) => state.error);
  if (!data)
    return (
      <Panel title="Learning">
        <p className="muted" role="status">
          {error
            ? "Learning records could not be loaded."
            : "Loading learning records…"}
        </p>
      </Panel>
    );
  const exams = upcomingExams(data, today);
  const goals = data.skills
    .filter((row) => !row.archived && row.goal.trim())
    .sort((a, b) => (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999"));
  const targets = data.subjects
    .filter(
      (subject) =>
        subject.weeklyMinutes > 0 &&
        data.courses.some(
          (course) => course.id === subject.courseId && !course.archived,
        ),
    )
    .slice(0, 3);
  const sessions = targets.length ? studyActivity(data) : [];
  return (
    <div className="learning-columns">
      <Panel
        title="Upcoming exams"
        action={
          <Link className="text-link" to="/study?view=exams">
            Study Galaxy
          </Link>
        }
      >
        {exams.length ? (
          <ul className="learning-list">
            {exams.slice(0, 3).map((exam) => (
              <li key={exam.id} className="learning-row">
                <div>
                  <strong>{exam.title}</strong>
                  <p>
                    {exam.subject} · {dateLabel(exam.examOn)}
                  </p>
                </div>
                <span className="learning-tag">
                  {countdown(today, exam.examOn)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No upcoming exams scheduled.</p>
        )}
      </Panel>
      {targets.length > 0 && (
        <Panel
          title="Study goals"
          action={
            <Link className="text-link" to="/study">
              Study Galaxy
            </Link>
          }
        >
          <ul className="learning-list">
            {targets.map((subject) => {
              const minutes = Math.round(
                activityWeek(
                  sessions.filter(({ targetId }) => targetId === subject.id),
                  today,
                ).minutes,
              );
              return (
                <li key={subject.id} className="learning-row">
                  <div>
                    <strong>{subject.title}</strong>
                    <p>
                      {minutes} of {subject.weeklyMinutes} min in the last 7
                      days
                    </p>
                    <progress
                      max={subject.weeklyMinutes}
                      value={Math.min(minutes, subject.weeklyMinutes)}
                      aria-label={`${subject.title} study progress`}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}
      <Panel
        title="Active learning goals"
        action={
          <Link className="text-link" to="/skills">
            Skill Constellation
          </Link>
        }
      >
        {goals.length ? (
          <ul className="learning-list">
            {goals.slice(0, 3).map((skill) => (
              <li key={skill.id} className="learning-row">
                <div>
                  <Link className="text-link" to={`/skills?skill=${skill.id}`}>
                    {skill.title}
                  </Link>
                  <p className="learning-goal-preview">{skill.goal}</p>
                  {skill.deadline && (
                    <p>Deadline {dateLabel(skill.deadline)}</p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No active learning goals recorded.</p>
        )}
      </Panel>
      {error && (
        <p className="muted" role="status">
          Showing the last confirmed learning snapshot; it may be out of date.
        </p>
      )}
    </div>
  );
}
