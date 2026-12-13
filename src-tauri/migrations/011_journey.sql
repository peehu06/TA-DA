CREATE TABLE journey_achievements (
    id TEXT PRIMARY KEY NOT NULL,
    earned_on TEXT NOT NULL,
    recorded_at INTEGER NOT NULL
);

CREATE TABLE journey_task_reopens (
    id INTEGER PRIMARY KEY,
    task_id TEXT NOT NULL,
    reopened_at INTEGER NOT NULL
);
CREATE INDEX journey_reopens_by_time ON journey_task_reopens(reopened_at);

CREATE TRIGGER journey_task_reopened AFTER UPDATE OF completed_at ON tasks
WHEN OLD.completed_at IS NOT NULL AND NEW.completed_at IS NULL
BEGIN
    INSERT INTO journey_task_reopens(task_id,reopened_at) VALUES(NEW.id,NEW.updated_at);
END;
