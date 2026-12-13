CREATE TABLE ritual_habits (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL,
    icon TEXT NOT NULL,
    color TEXT NOT NULL,
    starts_on TEXT NOT NULL,
    ends_on TEXT,
    weekdays INTEGER NOT NULL CHECK (weekdays BETWEEN 1 AND 127),
    rest_days INTEGER NOT NULL CHECK (rest_days BETWEEN 0 AND 127),
    target REAL CHECK (target > 0),
    unit TEXT NOT NULL,
    rank INTEGER NOT NULL,
    archived_at INTEGER,
    updated_at INTEGER NOT NULL,
    CHECK (ends_on IS NULL OR ends_on >= starts_on)
);
CREATE INDEX ritual_habit_order ON ritual_habits(archived_at, rank, id);

CREATE TABLE ritual_habit_logs (
    habit_id TEXT NOT NULL REFERENCES ritual_habits(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('complete','partial','skipped','rest','rescheduled')),
    amount REAL CHECK (amount >= 0),
    moved_to TEXT,
    meditation_id TEXT UNIQUE REFERENCES meditation_sessions(id) ON DELETE SET NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (habit_id, day),
    CHECK ((status = 'rescheduled') = (moved_to IS NOT NULL))
);
CREATE INDEX ritual_habit_moves ON ritual_habit_logs(habit_id, moved_to);

CREATE TABLE ritual_books (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    author TEXT NOT NULL,
    genre TEXT NOT NULL,
    total_pages INTEGER CHECK (total_pages > 0),
    current_page INTEGER NOT NULL CHECK (current_page >= 0),
    status TEXT NOT NULL CHECK (status IN ('want','reading','finished','paused')),
    starts_on TEXT,
    finished_on TEXT,
    notes TEXT NOT NULL,
    favorite INTEGER NOT NULL CHECK (favorite IN (0,1)),
    goal_pages INTEGER CHECK (goal_pages > 0),
    archived_at INTEGER,
    updated_at INTEGER NOT NULL,
    CHECK (total_pages IS NULL OR current_page <= total_pages)
);

CREATE TABLE ritual_hobbies (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    icon TEXT NOT NULL,
    goals TEXT NOT NULL,
    notes TEXT NOT NULL,
    weekdays INTEGER NOT NULL CHECK (weekdays BETWEEN 0 AND 127),
    archived_at INTEGER,
    updated_at INTEGER NOT NULL
);

CREATE TABLE ritual_sessions (
    id TEXT PRIMARY KEY NOT NULL,
    book_id TEXT REFERENCES ritual_books(id) ON DELETE CASCADE,
    hobby_id TEXT REFERENCES ritual_hobbies(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    minutes INTEGER NOT NULL CHECK (minutes BETWEEN 0 AND 1440),
    pages INTEGER NOT NULL CHECK (pages >= 0),
    notes TEXT NOT NULL,
    focus_id TEXT UNIQUE REFERENCES focus_sessions(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    CHECK ((book_id IS NOT NULL) <> (hobby_id IS NOT NULL)),
    CHECK (minutes > 0 OR pages > 0),
    CHECK (hobby_id IS NULL OR pages = 0)
);
CREATE INDEX ritual_reading_history ON ritual_sessions(book_id, day DESC);
CREATE INDEX ritual_practice_history ON ritual_sessions(hobby_id, day DESC);

CREATE TABLE ritual_milestones (
    id TEXT PRIMARY KEY NOT NULL,
    hobby_id TEXT NOT NULL REFERENCES ritual_hobbies(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    day TEXT NOT NULL,
    notes TEXT NOT NULL
);
CREATE INDEX ritual_milestone_hobby ON ritual_milestones(hobby_id, day DESC);

CREATE TABLE ritual_images (
    id TEXT PRIMARY KEY NOT NULL,
    book_id TEXT UNIQUE REFERENCES ritual_books(id) ON DELETE CASCADE,
    hobby_id TEXT UNIQUE REFERENCES ritual_hobbies(id) ON DELETE CASCADE,
    png BLOB NOT NULL,
    CHECK ((book_id IS NOT NULL) <> (hobby_id IS NOT NULL))
);

CREATE TABLE ritual_reminder_settings (
    id TEXT PRIMARY KEY NOT NULL,
    habit_id TEXT UNIQUE REFERENCES ritual_habits(id) ON DELETE CASCADE,
    book_id TEXT UNIQUE REFERENCES ritual_books(id) ON DELETE CASCADE,
    hobby_id TEXT UNIQUE REFERENCES ritual_hobbies(id) ON DELETE CASCADE,
    water INTEGER NOT NULL CHECK (water IN (0,1)),
    enabled INTEGER NOT NULL CHECK (enabled IN (0,1)),
    weekdays INTEGER NOT NULL CHECK (weekdays BETWEEN 1 AND 127),
    start_minute INTEGER NOT NULL CHECK (start_minute BETWEEN 0 AND 1439),
    end_minute INTEGER NOT NULL CHECK (end_minute BETWEEN 0 AND 1439),
    interval_minutes INTEGER NOT NULL CHECK (interval_minutes BETWEEN 0 AND 1440),
    log_completion INTEGER NOT NULL CHECK (log_completion IN (0,1)),
    CHECK ((habit_id IS NOT NULL) + (book_id IS NOT NULL) + (hobby_id IS NOT NULL) + water = 1)
);
CREATE UNIQUE INDEX ritual_one_water_schedule ON ritual_reminder_settings(water) WHERE water = 1;

CREATE TABLE ritual_reminder_slots (
    setting_id TEXT NOT NULL REFERENCES ritual_reminder_settings(id) ON DELETE CASCADE,
    minute INTEGER NOT NULL,
    reminder_id TEXT NOT NULL UNIQUE REFERENCES reminders(id) ON DELETE CASCADE,
    PRIMARY KEY (setting_id, minute)
);

ALTER TABLE reminders ADD COLUMN ends_on TEXT;

CREATE TABLE ritual_water_logs (
    id TEXT PRIMARY KEY NOT NULL,
    day TEXT NOT NULL,
    logged_at INTEGER NOT NULL
);
CREATE INDEX ritual_water_log_day ON ritual_water_logs(day, logged_at);
