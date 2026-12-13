import { useContext, useState } from "react";
import {
  Atom,
  BookOpen,
  CalendarDays,
  Clock3,
  Code,
  Globe,
  LayoutGrid,
  List,
  Music,
  Star,
  Timer,
} from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { EmptyState } from "../components/State";
import { GenieShortcutMenu } from "../features/starmind/GenieShortcutMenu";
import { geniePrompts } from "../features/starmind/genie-prompts";
import {
  AddRecord,
  ActivityChart,
  CompletionToggle,
  History,
  LearningLayout,
  OpenEditor,
  Panel,
  PracticeTarget,
  Progress,
  RecordButtons,
  Resource,
} from "../features/learning/LearningLayout";
import {
  activityWeek,
  countdown,
  dateLabel,
  duration,
  localDate,
  revisionSummary,
  studyActivity,
  studyTree,
  upcomingExams,
} from "../features/learning/learning-selectors";
import type { ActivitySession } from "../features/learning/learning-selectors";
import type {
  LearningData,
  Saved,
} from "../features/learning/learning-service";
import { CourseMark } from "../features/learning/course-appearance";

const subjectIcons = {
  book: BookOpen,
  atom: Atom,
  code: Code,
  globe: Globe,
  music: Music,
  star: Star,
};

function TopicRow({
  topic,
  index,
  total,
  data,
  today,
  archived,
}: {
  topic: Saved<"topic">;
  index: number;
  total: number;
  data: LearningData;
  today: Date;
  archived: boolean;
}) {
  const open = useContext(OpenEditor);
  const subject = studyTree(data).subjectForTopic(topic.chapterId);
  const due = data.topicSchedules.find(
    (row) => row.topicId === topic.id,
  )?.dueOn;
  const last = data.revisions.find((row) => row.topicId === topic.id);
  return (
    <li className="learning-row learning-topic">
      <div>
        <strong>{topic.title}</strong>
        <p className="learning-meta">
          <span>{topic.difficulty}</span>
          {topic.estimatedMinutes > 0 && (
            <span>{duration(topic.estimatedMinutes)} estimated</span>
          )}
        </p>
        {topic.notes && <p className="learning-notes">{topic.notes}</p>}
        {due && (
          <p>
            Revision {dateLabel(due)} · {countdown(today, due)}
          </p>
        )}
        {last && (
          <p>Last revised {new Date(last.completedAt).toLocaleDateString()}</p>
        )}
        {topic.completed && !archived && (
          <button
            className="text-link"
            onClick={() =>
              open({ kind: "revise", id: topic.id, title: topic.title })
            }
          >
            Record revision
          </button>
        )}
        {!archived && subject && (
          <Link
            className="button secondary learning-small"
            to={`/focus?subjectId=${encodeURIComponent(subject.id)}&topicId=${encodeURIComponent(topic.id)}`}
          >
            <Timer size={15} /> Focus this topic
          </Link>
        )}
      </div>
      <div className="learning-row-end">
        <CompletionToggle entity="topic" item={topic} />
        <RecordButtons
          entity="topic"
          item={topic}
          title={topic.title}
          order={{
            entity: "topic",
            first: index === 0,
            last: index === total - 1,
          }}
        />
      </div>
    </li>
  );
}

function Syllabus({
  subject,
  data,
  today,
  archived,
}: {
  subject: Saved<"subject">;
  data: LearningData;
  today: Date;
  archived: boolean;
}) {
  const units = data.units.filter((unit) => unit.subjectId === subject.id);
  return (
    <Panel
      title="Syllabus"
      action={<AddRecord entity="unit" values={{ subjectId: subject.id }} />}
    >
      {!units.length && (
        <EmptyState art="moon-book" title="No units yet">
          Add a unit to organize chapters and topics.
        </EmptyState>
      )}
      <div className="learning-stack">
        {units.map((unit) => (
          <section className="learning-unit" key={unit.id}>
            <div className="learning-heading">
              <h3>{unit.title}</h3>
              <div className="learning-actions">
                <AddRecord entity="chapter" values={{ unitId: unit.id }} />
                <RecordButtons entity="unit" item={unit} title={unit.title} />
              </div>
            </div>
            {data.chapters
              .filter((chapter) => chapter.unitId === unit.id)
              .map((chapter) => {
                const topics = data.topics.filter(
                  (item) => item.chapterId === chapter.id,
                );
                return (
                  <section className="learning-chapter" key={chapter.id}>
                    <div className="learning-heading">
                      <h4>{chapter.title}</h4>
                      <div className="learning-actions">
                        <AddRecord
                          entity="topic"
                          values={{ chapterId: chapter.id }}
                        />
                        <RecordButtons
                          entity="chapter"
                          item={chapter}
                          title={chapter.title}
                        />
                      </div>
                    </div>
                    <Progress
                      items={topics}
                      label={`${chapter.title} topic completion`}
                    />
                    {topics.length > 0 && (
                      <ul className="learning-list">
                        {topics.map((topic, index) => (
                          <TopicRow
                            key={topic.id}
                            topic={topic}
                            index={index}
                            total={topics.length}
                            data={data}
                            today={today}
                            archived={archived}
                          />
                        ))}
                      </ul>
                    )}
                  </section>
                );
              })}
          </section>
        ))}
      </div>
    </Panel>
  );
}

function ExamList({
  data,
  subject,
  today,
}: {
  data: LearningData;
  subject: Saved<"subject">;
  today: Date;
}) {
  const exams = data.exams.filter((exam) => exam.subjectId === subject.id);
  return (
    <Panel
      title="Subject exams"
      action={<AddRecord entity="exam" values={{ subjectId: subject.id }} />}
    >
      {subject.examOn && (
        <p className="muted">
          Subject exam date {dateLabel(subject.examOn)} ·{" "}
          {countdown(today, subject.examOn)}
        </p>
      )}
      {!exams.length && !subject.examOn && (
        <EmptyState title="No exams recorded">
          Add a date, syllabus scope, and preparation status.
        </EmptyState>
      )}
      <ul className="learning-list">
        {exams.map((exam) => (
          <li className="learning-row" key={exam.id}>
            <div>
              <strong>{exam.title}</strong>
              <p>
                {dateLabel(exam.examOn)} · {countdown(today, exam.examOn)} ·{" "}
                <span className="learning-status">{exam.status}</span>
              </p>
              <p className="learning-meta">
                <span>
                  {exam.examOn === localDate(today)
                    ? "Today"
                    : exam.examOn < localDate(today)
                      ? "Past exam"
                      : "Upcoming exam"}
                </span>
                {exam.scope && <span>Syllabus scope saved</span>}
              </p>
              {exam.scope && <p className="learning-notes">{exam.scope}</p>}
            </div>
            <RecordButtons entity="exam" item={exam} title={exam.title} />
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function SubjectDetail({
  data,
  subject,
  today,
  archived,
  sessions,
}: {
  data: LearningData;
  subject: Saved<"subject">;
  today: Date;
  archived: boolean;
  sessions: ActivitySession[];
}) {
  const Icon =
    subjectIcons[subject.icon as keyof typeof subjectIcons] ?? BookOpen;
  const { subjectForTopic } = studyTree(data);
  const topics = data.topics.filter(
    (topic) => subjectForTopic(topic.chapterId)?.id === subject.id,
  );
  const history = sessions.filter((row) => row.targetId === subject.id);
  return (
    <>
      <Panel
        title={subject.title}
        action={
          <RecordButtons
            entity="subject"
            item={subject}
            title={subject.title}
          />
        }
      >
        <div className="learning-subject-info">
          <span className={`learning-icon ${subject.color}`}>
            <Icon size={23} aria-hidden="true" />
          </span>
          <p className="learning-meta">
            <span>{subject.difficulty} difficulty</span>
            {subject.semesterId && (
              <span>
                {
                  data.semesters.find(
                    (semester) => semester.id === subject.semesterId,
                  )?.title
                }
              </span>
            )}
          </p>
        </div>
        {subject.notes && <p className="learning-notes">{subject.notes}</p>}
        <Resource url={subject.resource} />
        <Progress items={topics} label="Subject topic completion" />
        <PracticeTarget
          actual={activityWeek(history, today).minutes}
          goal={subject.weeklyMinutes}
        />
      </Panel>
      <Syllabus
        subject={subject}
        data={data}
        today={today}
        archived={archived}
      />
      <div className="learning-columns">
        <ExamList data={data} subject={subject} today={today} />
        <Panel
          title="Subject sessions"
          action={
            !archived && (
              <AddRecord
                entity="studySession"
                values={{ subjectId: subject.id }}
                label="Log study"
              />
            )
          }
        >
          <History sessions={history} data={data} kind="study" limit={4} />
        </Panel>
      </div>
    </>
  );
}

function nextSubjectExam(
  subject: Saved<"subject">,
  data: LearningData,
  today: Date,
) {
  const todayKey = localDate(today);
  const exams = data.exams
    .filter(
      (exam) =>
        exam.subjectId === subject.id &&
        exam.examOn >= todayKey &&
        exam.status !== "completed",
    )
    .map((exam) => ({ title: exam.title, examOn: exam.examOn }));
  if (
    subject.examOn &&
    subject.examOn >= todayKey &&
    !exams.some((exam) => exam.examOn === subject.examOn)
  )
    exams.push({ title: `${subject.title} exam`, examOn: subject.examOn });
  return exams.sort((a, b) => a.examOn.localeCompare(b.examOn))[0];
}

function Courses({
  data,
  today,
  sessions,
}: {
  data: LearningData;
  today: Date;
  sessions: ActivitySession[];
}) {
  const [courseId, setCourse] = useState("");
  const [subjectId, setSubject] = useState("");
  const [subjectView, setSubjectView] = useState<"cards" | "list">("cards");
  const course =
    data.courses.find((item) => item.id === courseId) ??
    data.courses.find((item) => !item.archived) ??
    data.courses[0];
  if (!course)
    return (
      <Panel title="Your library">
        <EmptyState art="open-book" title="No courses yet">
          Add a course for a class, a degree, or a subject you’re exploring on
          your own.
        </EmptyState>
      </Panel>
    );
  const subjects = data.subjects.filter((item) => item.courseId === course.id);
  const subject = subjects.find((item) => item.id === subjectId) ?? subjects[0];
  const semesters = data.semesters.filter(
    (item) => item.courseId === course.id,
  );
  const { subjectForTopic } = studyTree(data);
  const courseSummaries = data.courses.map((item) => {
    const items = data.subjects.filter((row) => row.courseId === item.id);
    const topicRows = data.topics.filter(
      (topic) => subjectForTopic(topic.chapterId)?.courseId === item.id,
    );
    const nextExam = items
      .map((row) => nextSubjectExam(row, data, today))
      .filter((exam) => exam !== undefined)
      .sort((a, b) => a.examOn.localeCompare(b.examOn))[0];
    return { course: item, subjects: items, topics: topicRows, nextExam };
  });
  const courseSemesterNames = data.semesters
    .filter((semester) => semester.courseId === course.id)
    .map((semester) => semester.title);
  return (
    <>
      <div className="learning-columns">
        <Panel title="Course library">
          <div className="learning-course-grid" aria-label="Select a course">
            {courseSummaries.map(
              ({ course: item, subjects: rows, topics, nextExam }) => (
                <article
                  className="learning-course-card"
                  data-selected={item.id === course.id}
                  data-course-accent={item.accent}
                  key={item.id}
                >
                  <button
                    type="button"
                    className="learning-course-card-select"
                    aria-pressed={item.id === course.id}
                    onClick={() => {
                      setCourse(item.id);
                      setSubject("");
                    }}
                  >
                    <CourseMark course={item} />
                    <span className="learning-course-title">
                      <strong>{item.title}</strong>
                      <small>{item.period || "Personal learning"}</small>
                    </span>
                    {item.archived && (
                      <span className="learning-tag">Archived</span>
                    )}
                    <Progress
                      items={topics}
                      label={`${item.title} topic completion`}
                    />
                    <span className="learning-course-facts">
                      <span>
                        {rows.length}{" "}
                        {rows.length === 1 ? "subject" : "subjects"}
                      </span>
                      {nextExam ? (
                        <span>
                          Next exam · {countdown(today, nextExam.examOn)}
                        </span>
                      ) : (
                        <span>No upcoming exam</span>
                      )}
                    </span>
                  </button>
                  <div className="learning-course-card-footer">
                    {courseSemesterNames.length > 0 &&
                      item.id === course.id && (
                        <span>{courseSemesterNames.join(" · ")}</span>
                      )}
                    <RecordButtons
                      entity="course"
                      item={item}
                      title={item.title}
                    />
                  </div>
                </article>
              ),
            )}
          </div>
        </Panel>
        <Panel
          title="Semesters"
          action={
            <AddRecord entity="semester" values={{ courseId: course.id }} />
          }
        >
          {!semesters.length && (
            <p className="muted">
              Add semesters if you divide this course into terms.
            </p>
          )}
          <ul className="learning-list">
            {semesters.map((semester) => (
              <li className="learning-row" key={semester.id}>
                <div>
                  <strong>{semester.title}</strong>
                  <p>
                    {[semester.startsOn, semester.endsOn]
                      .flatMap((value) => (value ? [dateLabel(value)] : []))
                      .join(" – ")}
                  </p>
                </div>
                <RecordButtons
                  entity="semester"
                  item={semester}
                  title={semester.title}
                />
              </li>
            ))}
          </ul>
        </Panel>
      </div>
      <Panel
        title="Subjects"
        action={
          <div className="learning-heading-actions">
            <div
              className="learning-picker"
              role="group"
              aria-label="Subject layout"
            >
              <button
                className="icon-button"
                type="button"
                aria-label="Card layout"
                aria-pressed={subjectView === "cards"}
                onClick={() => setSubjectView("cards")}
              >
                <LayoutGrid size={17} />
              </button>
              <button
                className="icon-button"
                type="button"
                aria-label="Compact list layout"
                aria-pressed={subjectView === "list"}
                onClick={() => setSubjectView("list")}
              >
                <List size={17} />
              </button>
            </div>
            <AddRecord entity="subject" values={{ courseId: course.id }} />
          </div>
        }
      >
        {!subjects.length && (
          <EmptyState art="lavender-sprig" title="No subjects yet">
            Create a subject to plan what to study, log sessions, and track
            exams.
          </EmptyState>
        )}
        {subjectView === "cards" ? (
          <div className="learning-subject-grid" aria-label="Select a subject">
            {subjects.map((item) => {
              const Icon =
                subjectIcons[item.icon as keyof typeof subjectIcons] ??
                BookOpen;
              const rows = sessions.filter((row) => row.targetId === item.id);
              const minutes = activityWeek(rows, today).minutes;
              const exam = nextSubjectExam(item, data, today);
              const topicRows = data.topics.filter(
                (topic) => subjectForTopic(topic.chapterId)?.id === item.id,
              );
              return (
                <article
                  className="learning-subject-card"
                  data-selected={item.id === subject?.id}
                  key={item.id}
                >
                  <button
                    type="button"
                    className="learning-subject-card-select"
                    aria-pressed={item.id === subject?.id}
                    onClick={() => setSubject(item.id)}
                  >
                    <span className={`learning-icon ${item.color}`}>
                      <Icon size={22} aria-hidden="true" />
                    </span>
                    <span className="learning-subject-card-title">
                      <strong>{item.title}</strong>
                      <small>{item.difficulty} difficulty</small>
                    </span>
                    <Progress
                      items={topicRows}
                      label={`${item.title} topic completion`}
                    />
                    <PracticeTarget
                      actual={minutes}
                      goal={item.weeklyMinutes}
                    />
                    {exam ? (
                      <span className="learning-subject-fact">
                        <CalendarDays size={15} aria-hidden="true" />
                        {exam.title} · {countdown(today, exam.examOn)}
                      </span>
                    ) : item.examOn ? (
                      <span className="learning-subject-fact">
                        <CalendarDays size={15} aria-hidden="true" />
                        Previous subject exam · {countdown(today, item.examOn)}
                      </span>
                    ) : (
                      <span className="learning-subject-fact">
                        No exam date set
                      </span>
                    )}
                    <span className="learning-subject-fact">
                      <Clock3 size={15} aria-hidden="true" />
                      {rows[0]
                        ? `Last studied ${new Date(rows[0].endedAt).toLocaleDateString(undefined, { dateStyle: "medium" })}`
                        : "No study sessions yet"}
                    </span>
                  </button>
                  <div className="learning-subject-card-footer">
                    <Link
                      className="button secondary learning-small"
                      to={`/focus?subjectId=${encodeURIComponent(item.id)}`}
                    >
                      <Timer size={15} /> Focus in Star Garden
                    </Link>
                    <RecordButtons
                      entity="subject"
                      item={item}
                      title={item.title}
                    />
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <ul
            className="learning-subject-compact-list"
            aria-label="Select a subject"
          >
            {subjects.map((item) => {
              const Icon =
                subjectIcons[item.icon as keyof typeof subjectIcons] ??
                BookOpen;
              const topicRows = data.topics.filter(
                (topic) => subjectForTopic(topic.chapterId)?.id === item.id,
              );
              return (
                <li key={item.id} data-selected={item.id === subject?.id}>
                  <button
                    type="button"
                    className="learning-subject-compact-select"
                    aria-pressed={item.id === subject?.id}
                    onClick={() => setSubject(item.id)}
                  >
                    <span className={`learning-subject-symbol ${item.color}`}>
                      <Icon size={18} aria-hidden="true" />
                    </span>
                    <strong>{item.title}</strong>
                    <Progress
                      items={topicRows}
                      label={`${item.title} topic completion`}
                    />
                  </button>
                  <Link
                    className="button secondary learning-small"
                    to={`/focus?subjectId=${encodeURIComponent(item.id)}`}
                  >
                    <Timer size={15} /> Focus
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
      {subject && (
        <SubjectDetail
          key={subject.id}
          data={data}
          subject={subject}
          archived={course.archived}
          sessions={sessions}
          today={today}
        />
      )}
    </>
  );
}

function Revisions({ data, today }: { data: LearningData; today: Date }) {
  const open = useContext(OpenEditor);
  const { activeSubjects, subjectForTopic } = studyTree(data);
  const active = new Set(activeSubjects.map((row) => row.id));
  const topics = new Map(data.topics.map((row) => [row.id, row]));
  const due = data.topicSchedules
    .flatMap((row) => {
      const item = topics.get(row.topicId);
      const subject = item && subjectForTopic(item.chapterId);
      return row.dueOn && item && subject && active.has(subject.id)
        ? [{ ...row, dueOn: row.dueOn, item, subject }]
        : [];
    })
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  const calendarDays = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() + index,
    );
    const dateKey = localDate(date);
    return {
      date,
      dateKey,
      items: due.filter((row) => row.dueOn === dateKey),
    };
  });
  const summary = revisionSummary(data.revisions, today);
  const [all, setAll] = useState(false);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const visibleDue = selectedDay
    ? due.filter((row) => row.dueOn === selectedDay)
    : due;
  return (
    <Panel
      title="Revision planner"
      id="revisions"
      action={
        <Link className="text-link" to="/reminders">
          Reminder Center
        </Link>
      }
    >
      <p className="muted">
        {summary.recent} completed revisions across {summary.activeDays} of the
        last 7 days.
        {summary.scheduled > 0 &&
          ` ${summary.onTime} of ${summary.scheduled} scheduled revisions were done by their due date.`}
      </p>
      <h3>Next seven days</h3>
      <div
        className="learning-revision-calendar"
        role="list"
        aria-label="Revisions by due date for the next seven days"
      >
        {calendarDays.map(({ date, dateKey, items }) => (
          <section
            className="learning-revision-day"
            role="listitem"
            aria-label={`Revisions due ${dateKey}`}
            key={dateKey}
          >
            <div className="learning-revision-day-heading">
              <button
                type="button"
                className="learning-revision-day-select"
                aria-label={`Show revisions due ${dateKey}`}
                aria-pressed={selectedDay === dateKey}
                onClick={() =>
                  setSelectedDay((current) =>
                    current === dateKey ? null : dateKey,
                  )
                }
              >
                <span>
                  {date.toLocaleDateString(undefined, { weekday: "short" })}
                </span>
                <time dateTime={dateKey}>{date.getDate()}</time>
              </button>
            </div>
            {items.length ? (
              <ul>
                {items.map(({ item, subject }) => (
                  <li key={item.id}>
                    <strong>{item.title}</strong>
                    <small>{subject.title}</small>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">No revisions</p>
            )}
          </section>
        ))}
      </div>
      {selectedDay && (
        <button
          type="button"
          className="text-link"
          onClick={() => setSelectedDay(null)}
        >
          Show all scheduled revisions
        </button>
      )}
      {!due.length && (
        <p className="muted">
          Complete a topic with a revision interval to add it here.
        </p>
      )}
      {!!due.length && <h3>Scheduled revision cards</h3>}
      {selectedDay && !visibleDue.length && (
        <p className="muted">No revisions are scheduled for {selectedDay}.</p>
      )}
      <ul className="learning-list">
        {visibleDue.map(({ item, subject, dueOn, reminderId }) => (
          <li className="learning-row" key={item.id}>
            <div>
              <strong>{item.title}</strong>
              <p>
                {subject.title} · {dateLabel(dueOn)} ·{" "}
                {dueOn < localDate(today) ? "Overdue" : countdown(today, dueOn)}
              </p>
              {reminderId && <p>Linked to Reminder Center</p>}
            </div>
            <button
              className="button secondary learning-small"
              onClick={() =>
                open({ kind: "revise", id: item.id, title: item.title })
              }
            >
              Record revision
            </button>
          </li>
        ))}
      </ul>
      {data.revisions.length > 0 && (
        <>
          <h3>Revision history</h3>
          <ul className="learning-list">
            {(all ? data.revisions : data.revisions.slice(0, 5)).map((row) => (
              <li className="learning-row" key={row.id}>
                <div>
                  <strong>{topics.get(row.topicId)?.title}</strong>
                  <p>
                    {new Date(row.completedAt).toLocaleDateString(undefined, {
                      dateStyle: "medium",
                    })}
                  </p>
                  {row.notes && <p className="learning-notes">{row.notes}</p>}
                </div>
              </li>
            ))}
          </ul>
          {data.revisions.length > 5 && (
            <button className="text-link" onClick={() => setAll(!all)}>
              {all ? "Show recent revisions" : "Show all revisions"}
            </button>
          )}
        </>
      )}
    </Panel>
  );
}

function StudyOverview({
  data,
  today,
  sessions,
}: {
  data: LearningData;
  today: Date;
  sessions: ActivitySession[];
}) {
  const upcoming = upcomingExams(data, today);
  const { subjectForTopic } = studyTree(data);
  const activeSubjects = data.subjects.filter(
    (subject) =>
      !data.courses.find((course) => course.id === subject.courseId)?.archived,
  );
  const subjectMinutes = activeSubjects
    .map((subject) => ({
      subject,
      minutes: activityWeek(
        sessions.filter((row) => row.targetId === subject.id),
        today,
      ).minutes,
    }))
    .sort((a, b) => b.minutes - a.minutes);
  const hard = data.topics.filter(
    (item) => item.difficulty === "hard" && !item.completed,
  );
  return (
    <>
      <div className="learning-columns">
        <Panel title="Upcoming exams" id="upcoming-exams">
          {upcoming.length ? (
            <ul className="learning-list">
              {upcoming.map((exam) => (
                <li className="learning-row" key={exam.id}>
                  <div>
                    <strong>{exam.title}</strong>
                    <p>
                      {exam.subject} · {dateLabel(exam.examOn)} ·{" "}
                      {countdown(today, exam.examOn)}
                    </p>
                    {"status" in exam && (
                      <p className="learning-meta">
                        <span>{exam.status}</span>
                      </p>
                    )}
                    {"scope" in exam && exam.scope && (
                      <p className="learning-notes">{exam.scope}</p>
                    )}
                  </div>
                  <span className="learning-tag">
                    {countdown(today, exam.examOn)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">
              Upcoming exams will appear here when you set a subject exam date
              or add an exam entry.
            </p>
          )}
        </Panel>
        <ActivityChart kind="Study" sessions={sessions} today={today} />
      </div>
      <div className="learning-columns">
        <Panel title="Course completion">
          {!data.courses.length && (
            <p className="muted">Add a course to track topic completion.</p>
          )}
          <ul className="learning-list">
            {data.courses.map((course) => (
              <li
                className="learning-course-progress"
                data-course-accent={course.accent}
                key={course.id}
              >
                <span className="learning-course-progress-title">
                  <CourseMark course={course} size={18} />
                  <strong>{course.title}</strong>
                </span>
                {course.archived && <span className="muted"> · Archived</span>}
                <Progress
                  label={`${course.title} completion`}
                  items={data.topics.filter(
                    (topic) =>
                      subjectForTopic(topic.chapterId)?.courseId === course.id,
                  )}
                />
                {data.subjects
                  .filter((row) => row.courseId === course.id)
                  .map((subject) => (
                    <div className="learning-progress-child" key={subject.id}>
                      <span>{subject.title}</span>
                      <Progress
                        label={`${subject.title} completion`}
                        items={data.topics.filter(
                          (topic) =>
                            subjectForTopic(topic.chapterId)?.id === subject.id,
                        )}
                      />
                    </div>
                  ))}
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Difficult topics">
          {!hard.length && (
            <p className="muted">
              Unfinished topics marked hard will appear here.
            </p>
          )}
          <ul className="learning-list">
            {hard.map((topic) => (
              <li key={topic.id} className="learning-row">
                <div>
                  <strong>{topic.title}</strong>
                  <p>
                    {subjectForTopic(topic.chapterId)?.title}
                    {topic.estimatedMinutes > 0 &&
                      ` · ${duration(topic.estimatedMinutes)} estimated`}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
      <Panel title="Study time by subject">
        {!subjectMinutes.length ? (
          <p className="muted">Add a subject to see its study activity here.</p>
        ) : (
          <ul className="learning-subject-time-list">
            {subjectMinutes.map(({ subject, minutes }) => (
              <li key={subject.id}>
                <div className="learning-heading">
                  <strong>{subject.title}</strong>
                  <span>{duration(minutes)} this week</span>
                </div>
                <div
                  className="learning-subject-time-track"
                  role="img"
                  aria-label={`${subject.title}: ${duration(minutes)} this week`}
                >
                  <span
                    style={{
                      width: `${Math.min(100, (minutes / Math.max(1, ...subjectMinutes.map((row) => row.minutes))) * 100)}%`,
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel title="Recent study sessions">
        <History sessions={sessions} data={data} kind="study" limit={5} />
      </Panel>
    </>
  );
}

function StudyContent({ data, today }: { data: LearningData; today: Date }) {
  const [params, setParams] = useSearchParams();
  const views = [
    { key: "library", label: "Library" },
    { key: "exams", label: "Exams & analytics" },
    { key: "revisions", label: "Revision planner" },
  ];
  const view = params.get("view") ?? "library";
  const sessions = studyActivity(data);
  return (
    <>
      <div
        className="learning-picker"
        role="group"
        aria-label="Study Galaxy views"
      >
        {views.map(({ key, label }) => (
          <button
            className="button secondary"
            aria-pressed={view === key}
            onClick={() => setParams(key === "library" ? {} : { view: key })}
            key={key}
          >
            {label}
          </button>
        ))}
      </div>
      {view !== "exams" && view !== "revisions" && (
        <Courses data={data} today={today} sessions={sessions} />
      )}
      {view === "exams" && (
        <StudyOverview data={data} today={today} sessions={sessions} />
      )}
      {view === "revisions" && <Revisions data={data} today={today} />}
    </>
  );
}

export function StudyGalaxy({ today }: { today: Date }) {
  return (
    <LearningLayout
      title="Study Galaxy"
      subtitle="Organize your courses, plan revisions, and keep track of your study time."
      kind="course"
      actions={
        <GenieShortcutMenu area="Study Galaxy" shortcuts={geniePrompts.study} />
      }
    >
      {(data) => <StudyContent data={data} today={today} />}
    </LearningLayout>
  );
}
