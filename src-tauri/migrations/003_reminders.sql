CREATE TABLE reminder_settings (
    singleton INTEGER PRIMARY KEY CHECK(singleton=1),
    enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
    quiet_enabled INTEGER NOT NULL DEFAULT 0 CHECK(quiet_enabled IN (0,1)),
    quiet_start INTEGER NOT NULL DEFAULT 1320 CHECK(quiet_start BETWEEN 0 AND 1439),
    quiet_end INTEGER NOT NULL DEFAULT 420 CHECK(quiet_end BETWEEN 0 AND 1439)
);
INSERT INTO reminder_settings (singleton) VALUES (1);

CREATE TABLE reminders (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
    description TEXT NOT NULL CHECK(length(description) <= 800),
    kind TEXT NOT NULL CHECK(kind IN ('custom','water','reading','meditation','hobby')),
    repeat TEXT NOT NULL CHECK(repeat IN ('once','daily','weekly')),
    weekdays INTEGER NOT NULL CHECK(weekdays BETWEEN 0 AND 127),
    local_date TEXT NOT NULL,
    local_minute INTEGER NOT NULL CHECK(local_minute BETWEEN 0 AND 1439),
    next_day TEXT,
    next_at INTEGER,
    completed_at INTEGER,
    CHECK((next_day IS NULL) = (next_at IS NULL))
);
CREATE INDEX reminders_next ON reminders(next_at) WHERE next_at IS NOT NULL;

CREATE TABLE reminder_history (
    id TEXT PRIMARY KEY NOT NULL,
    reminder_id TEXT NOT NULL REFERENCES reminders(id) ON DELETE CASCADE,
    local_date TEXT NOT NULL,
    scheduled_at INTEGER NOT NULL,
    deliver_at INTEGER NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('queued','snoozed','claimed','sent','missed','muted','failed','dismissed','completed')),
    attempt INTEGER NOT NULL DEFAULT 0,
    attempted_at INTEGER,
    UNIQUE(reminder_id,local_date)
);
CREATE INDEX reminder_pending ON reminder_history(deliver_at) WHERE status IN ('queued','snoozed');
CREATE INDEX reminder_recent ON reminder_history(scheduled_at DESC,id DESC);
CREATE INDEX reminder_throttle ON reminder_history(attempted_at) WHERE attempted_at IS NOT NULL;
