CREATE TABLE activity_preferences (
  singleton INTEGER PRIMARY KEY CHECK(singleton = 1),
  consent_at INTEGER,
  idle_seconds INTEGER NOT NULL DEFAULT 300 CHECK(idle_seconds BETWEEN 30 AND 1800),
  retention INTEGER NOT NULL DEFAULT 30 CHECK(retention IN (0,7,30,90,365)),
  show_summary INTEGER NOT NULL DEFAULT 0 CHECK(show_summary IN (0,1)),
  break_enabled INTEGER NOT NULL DEFAULT 0 CHECK(break_enabled IN (0,1)),
  break_minutes INTEGER NOT NULL DEFAULT 60 CHECK(break_minutes BETWEEN 15 AND 240),
  break_start INTEGER NOT NULL DEFAULT 540 CHECK(break_start BETWEEN 0 AND 1439),
  break_end INTEGER NOT NULL DEFAULT 1080 CHECK(break_end BETWEEN 0 AND 1439),
  break_message TEXT NOT NULL DEFAULT 'A small stretch or a sip of water might feel nice.'
);
INSERT INTO activity_preferences (singleton) VALUES (1);
CREATE TABLE activity_categories (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK(length(name) BETWEEN 1 AND 40),
  color TEXT NOT NULL CHECK(length(color) = 7)
);
INSERT INTO activity_categories VALUES
 ('00000000-0000-4000-8000-000000000001','Learning','#a78bfa'),
 ('00000000-0000-4000-8000-000000000002','Development','#818cf8'),
 ('00000000-0000-4000-8000-000000000003','Work','#7dd3fc'),
 ('00000000-0000-4000-8000-000000000004','Creativity','#f0abfc'),
 ('00000000-0000-4000-8000-000000000005','Communication','#f9a8d4'),
 ('00000000-0000-4000-8000-000000000006','Entertainment','#fcd34d'),
 ('00000000-0000-4000-8000-000000000007','Utilities','#86efac'),
 ('00000000-0000-4000-8000-000000000008','Unclassified','#c4b5fd');
CREATE TABLE activity_applications (
  id TEXT PRIMARY KEY NOT NULL,
  identity TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category_id TEXT REFERENCES activity_categories(id) ON DELETE SET NULL
);
CREATE TABLE activity_exclusions (identity TEXT PRIMARY KEY NOT NULL);
CREATE TABLE activity_segments (
  id TEXT PRIMARY KEY NOT NULL,
  application_id TEXT REFERENCES activity_applications(id) ON DELETE CASCADE,
  idle INTEGER NOT NULL CHECK(idle IN (0,1)),
  started_at INTEGER NOT NULL,
  ended_at INTEGER NOT NULL CHECK(ended_at > started_at),
  CHECK((application_id IS NULL) = idle)
);
CREATE INDEX activity_segment_time ON activity_segments(ended_at,started_at);
CREATE INDEX activity_segment_application ON activity_segments(application_id);
CREATE TABLE activity_goals (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
  completed INTEGER NOT NULL DEFAULT 0 CHECK(completed IN (0,1))
);
CREATE TABLE activity_breaks (
  reminder_id TEXT PRIMARY KEY NOT NULL REFERENCES reminders(id) ON DELETE CASCADE
);
