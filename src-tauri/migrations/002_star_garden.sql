CREATE TABLE focus_timer (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    phase TEXT NOT NULL CHECK (phase IN ('focus', 'break')),
    focus_minutes INTEGER NOT NULL CHECK (focus_minutes BETWEEN 1 AND 180),
    break_minutes INTEGER NOT NULL CHECK (break_minutes BETWEEN 1 AND 60),
    sound_enabled INTEGER NOT NULL CHECK (sound_enabled IN (0, 1)),
    task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
    timer_id TEXT,
    ends_at INTEGER,
    paused_ms INTEGER CHECK (paused_ms BETWEEN 1 AND 10800000),
    CHECK (
        (timer_id IS NULL AND ends_at IS NULL AND paused_ms IS NULL) OR
        (timer_id IS NOT NULL AND (ends_at IS NULL) <> (paused_ms IS NULL))
    )
);

INSERT INTO focus_timer (singleton, phase, focus_minutes, break_minutes, sound_enabled)
VALUES (1, 'focus', 25, 5, 0);

CREATE TABLE focus_sessions (
    id TEXT PRIMARY KEY NOT NULL,
    task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
    duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 1 AND 180),
    completed_at INTEGER NOT NULL
);

CREATE INDEX focus_sessions_completed_at ON focus_sessions(completed_at DESC, id DESC);
CREATE INDEX focus_sessions_task_id ON focus_sessions(task_id);
