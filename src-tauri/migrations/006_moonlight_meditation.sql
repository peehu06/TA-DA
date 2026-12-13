
CREATE TABLE meditation_settings (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    default_minutes INTEGER NOT NULL CHECK (default_minutes BETWEEN 1 AND 180),
    breath_seconds INTEGER NOT NULL CHECK (breath_seconds BETWEEN 3 AND 10),
    animate INTEGER NOT NULL CHECK (animate IN (0, 1)),
    celebrate INTEGER NOT NULL CHECK (celebrate IN (0, 1)),
    muted INTEGER NOT NULL CHECK (muted IN (0, 1)),
    reminder_minute INTEGER NOT NULL CHECK (reminder_minute BETWEEN 0 AND 1439),
    reminder_id TEXT REFERENCES reminders(id) ON DELETE SET NULL
);
INSERT INTO meditation_settings VALUES (1, 5, 4, 1, 1, 0, 1200, NULL);

CREATE TABLE meditation_sounds (
    sound TEXT PRIMARY KEY NOT NULL CHECK (sound IN ('rain', 'forest', 'ocean', 'wind', 'night')),
    volume INTEGER NOT NULL CHECK (volume BETWEEN 0 AND 100),
    enabled INTEGER NOT NULL CHECK (enabled IN (0, 1))
);
INSERT INTO meditation_sounds VALUES
    ('rain', 35, 1), ('forest', 35, 0), ('ocean', 35, 0), ('wind', 35, 0), ('night', 35, 0);

CREATE TABLE meditation_timer (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    id TEXT NOT NULL UNIQUE,
    duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 1 AND 180),
    started_at INTEGER NOT NULL,
    ends_at INTEGER,
    paused_ms INTEGER CHECK (paused_ms BETWEEN 1 AND duration_minutes * 60000),
    mood_before TEXT CHECK (mood_before IN ('calm', 'steady', 'restless', 'tired', 'low', 'bright')),
    CHECK ((ends_at IS NULL) <> (paused_ms IS NULL))
);

CREATE TABLE meditation_sessions (
    id TEXT PRIMARY KEY NOT NULL,
    duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 1 AND 180),
    started_at INTEGER NOT NULL,
    completed_at INTEGER NOT NULL,
    mood_before TEXT CHECK (mood_before IN ('calm', 'steady', 'restless', 'tired', 'low', 'bright')),
    mood_after TEXT CHECK (mood_after IN ('calm', 'steady', 'restless', 'tired', 'low', 'bright'))
);
CREATE INDEX meditation_sessions_completion ON meditation_sessions(completed_at DESC, id);
