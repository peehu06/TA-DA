ALTER TABLE preferences ADD COLUMN studio_json TEXT;
ALTER TABLE reminder_settings ADD COLUMN snooze_minutes INTEGER NOT NULL DEFAULT 10 CHECK(snooze_minutes BETWEEN 1 AND 60);
ALTER TABLE reminder_settings ADD COLUMN recover_missed INTEGER NOT NULL DEFAULT 1 CHECK(recover_missed IN (0,1));
ALTER TABLE reminder_settings ADD COLUMN sound TEXT NOT NULL DEFAULT 'system' CHECK(sound IN ('system','chime','silent'));
CREATE TABLE preference_images (
    kind TEXT PRIMARY KEY CHECK(kind IN ('avatar','background')),
    id TEXT NOT NULL UNIQUE,
    png BLOB NOT NULL CHECK(length(png) BETWEEN 1 AND 6291456)
);
