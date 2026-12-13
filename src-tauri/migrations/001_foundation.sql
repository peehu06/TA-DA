CREATE TABLE tasks (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
    description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 2000),
    category TEXT NOT NULL DEFAULT '' CHECK(length(category) <= 40),
    priority TEXT NOT NULL CHECK(priority IN ('low', 'normal', 'high')),
    due_at INTEGER,
    completed_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE INDEX tasks_due ON tasks(due_at) WHERE completed_at IS NULL;
CREATE INDEX tasks_completed ON tasks(completed_at) WHERE completed_at IS NOT NULL;

CREATE TABLE preferences (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    display_name TEXT NOT NULL DEFAULT '' CHECK(length(display_name) <= 40),
    theme TEXT NOT NULL DEFAULT 'dark' CHECK(theme IN ('dark', 'light')),
    reduced_motion INTEGER NOT NULL DEFAULT 0 CHECK(reduced_motion IN (0, 1))
);

INSERT INTO preferences (id) VALUES (1);
