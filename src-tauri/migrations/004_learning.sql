
CREATE TABLE courses (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL,
    period TEXT NOT NULL, archived INTEGER NOT NULL CHECK (archived IN (0,1))
);
CREATE TABLE semesters (
    id TEXT PRIMARY KEY, course_id TEXT NOT NULL REFERENCES courses ON DELETE CASCADE,
    title TEXT NOT NULL, starts_on TEXT, ends_on TEXT, UNIQUE (id,course_id)
);
CREATE TABLE subjects (
    id TEXT PRIMARY KEY, course_id TEXT NOT NULL REFERENCES courses ON DELETE CASCADE,
    semester_id TEXT REFERENCES semesters ON DELETE SET NULL, title TEXT NOT NULL,
    color TEXT NOT NULL, icon TEXT NOT NULL, exam_on TEXT, weekly_minutes INTEGER NOT NULL,
    difficulty TEXT NOT NULL, notes TEXT NOT NULL, resource TEXT NOT NULL
);
CREATE TABLE study_units (
    id TEXT PRIMARY KEY, subject_id TEXT NOT NULL REFERENCES subjects ON DELETE CASCADE,
    title TEXT NOT NULL
);
CREATE TABLE chapters (
    id TEXT PRIMARY KEY, unit_id TEXT NOT NULL REFERENCES study_units ON DELETE CASCADE,
    title TEXT NOT NULL
);
CREATE TABLE topics (
    id TEXT PRIMARY KEY, chapter_id TEXT NOT NULL REFERENCES chapters ON DELETE CASCADE,
    title TEXT NOT NULL, difficulty TEXT NOT NULL, notes TEXT NOT NULL,
    estimated_minutes INTEGER NOT NULL, revision_interval INTEGER NOT NULL,
    reminder_minute INTEGER, completed INTEGER NOT NULL CHECK (completed IN (0,1)),
    position INTEGER NOT NULL DEFAULT 0,
    revision_due TEXT, reminder_id TEXT REFERENCES reminders ON DELETE SET NULL
);
CREATE VIEW topic_subjects AS
    SELECT t.id AS topic_id, u.subject_id FROM topics t
    JOIN chapters c ON t.chapter_id=c.id JOIN study_units u ON c.unit_id=u.id;
CREATE TABLE revisions (
    id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES topics ON DELETE CASCADE,
    completed_at INTEGER NOT NULL, scheduled_on TEXT, notes TEXT NOT NULL
);
CREATE TABLE exams (
    id TEXT PRIMARY KEY, subject_id TEXT NOT NULL REFERENCES subjects ON DELETE CASCADE,
    title TEXT NOT NULL, exam_on TEXT NOT NULL, scope TEXT NOT NULL, status TEXT NOT NULL
);
CREATE TABLE study_sessions (
    id TEXT PRIMARY KEY, subject_id TEXT REFERENCES subjects ON DELETE SET NULL,
    topic_id TEXT REFERENCES topics ON DELETE SET NULL, started_at INTEGER NOT NULL,
    ended_at INTEGER NOT NULL CHECK (ended_at > started_at), notes TEXT NOT NULL
);
CREATE TABLE skills (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL,
    goal TEXT NOT NULL, deadline TEXT, weekly_minutes INTEGER NOT NULL,
    archived INTEGER NOT NULL CHECK (archived IN (0,1)),
    reminder_id TEXT REFERENCES reminders ON DELETE SET NULL
);
CREATE TABLE skill_milestones (
    id TEXT PRIMARY KEY, skill_id TEXT NOT NULL REFERENCES skills ON DELETE CASCADE,
    title TEXT NOT NULL, target_on TEXT, completed INTEGER NOT NULL CHECK (completed IN (0,1)),
    resource TEXT NOT NULL, notes TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE skill_steps (
    id TEXT PRIMARY KEY, milestone_id TEXT NOT NULL REFERENCES skill_milestones ON DELETE CASCADE,
    title TEXT NOT NULL, target_on TEXT, completed INTEGER NOT NULL CHECK (completed IN (0,1)),
    resource TEXT NOT NULL, notes TEXT NOT NULL
);
CREATE TABLE practice_sessions (
    id TEXT PRIMARY KEY, skill_id TEXT REFERENCES skills ON DELETE SET NULL,
    started_at INTEGER NOT NULL, ended_at INTEGER NOT NULL CHECK (ended_at > started_at),
    notes TEXT NOT NULL
);
CREATE TABLE certificates (
    id TEXT PRIMARY KEY, skill_id TEXT NOT NULL REFERENCES skills ON DELETE CASCADE,
    title TEXT NOT NULL, issuer TEXT NOT NULL, completed_on TEXT NOT NULL,
    verification TEXT NOT NULL
);
CREATE TABLE certificate_attachments (
    certificate_id TEXT PRIMARY KEY REFERENCES certificates ON DELETE CASCADE,
    name TEXT NOT NULL, data BLOB NOT NULL CHECK (length(data) BETWEEN 1 AND 5242880)
);

ALTER TABLE focus_timer ADD COLUMN subject_id TEXT REFERENCES subjects ON DELETE SET NULL;
ALTER TABLE focus_timer ADD COLUMN topic_id TEXT REFERENCES topics ON DELETE SET NULL;
ALTER TABLE focus_timer ADD COLUMN skill_id TEXT REFERENCES skills ON DELETE SET NULL;
ALTER TABLE focus_sessions ADD COLUMN subject_id TEXT REFERENCES subjects ON DELETE SET NULL;
ALTER TABLE focus_sessions ADD COLUMN topic_id TEXT REFERENCES topics ON DELETE SET NULL;
ALTER TABLE focus_sessions ADD COLUMN skill_id TEXT REFERENCES skills ON DELETE SET NULL;

CREATE INDEX semester_course ON semesters(course_id);
CREATE INDEX subject_course ON subjects(course_id);
CREATE INDEX subject_semester ON subjects(semester_id);
CREATE INDEX unit_subject ON study_units(subject_id);
CREATE INDEX chapter_unit ON chapters(unit_id);
CREATE INDEX topic_chapter ON topics(chapter_id,position,id);
CREATE INDEX topic_reminder ON topics(reminder_id);
CREATE INDEX revision_topic ON revisions(topic_id,completed_at);
CREATE INDEX exam_subject ON exams(subject_id,exam_on);
CREATE INDEX study_subject ON study_sessions(subject_id,ended_at);
CREATE INDEX study_topic ON study_sessions(topic_id);
CREATE INDEX milestone_skill ON skill_milestones(skill_id,position,id);
CREATE INDEX step_milestone ON skill_steps(milestone_id);
CREATE INDEX practice_skill ON practice_sessions(skill_id,ended_at);
CREATE INDEX certificate_skill ON certificates(skill_id,completed_on);
CREATE INDEX skill_reminder ON skills(reminder_id);
CREATE INDEX focus_subject ON focus_sessions(subject_id,completed_at) WHERE subject_id IS NOT NULL;
CREATE INDEX focus_topic ON focus_sessions(topic_id) WHERE topic_id IS NOT NULL;
CREATE INDEX focus_skill ON focus_sessions(skill_id,completed_at) WHERE skill_id IS NOT NULL;

CREATE TRIGGER remove_topic_schedule BEFORE DELETE ON topics WHEN OLD.reminder_id IS NOT NULL
BEGIN
    UPDATE reminders SET next_day=NULL,next_at=NULL,completed_at=coalesce(completed_at, CAST(unixepoch('subsec')*1000 AS INTEGER))
    WHERE id=OLD.reminder_id;
    UPDATE reminder_history SET status='dismissed' WHERE reminder_id=OLD.reminder_id
      AND status IN ('queued','snoozed','claimed','sent','failed');
END;
CREATE TRIGGER remove_skill_schedule BEFORE DELETE ON skills WHEN OLD.reminder_id IS NOT NULL
BEGIN
    UPDATE reminders SET next_day=NULL,next_at=NULL,completed_at=coalesce(completed_at, CAST(unixepoch('subsec')*1000 AS INTEGER))
    WHERE id=OLD.reminder_id;
    UPDATE reminder_history SET status='dismissed' WHERE reminder_id=OLD.reminder_id
      AND status IN ('queued','snoozed','claimed','sent','failed');
END;
