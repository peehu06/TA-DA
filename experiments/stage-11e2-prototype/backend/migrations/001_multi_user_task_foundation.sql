CREATE TABLE users (
    id TEXT PRIMARY KEY NOT NULL CHECK(length(id) = 36),
    synthetic_identity TEXT NOT NULL UNIQUE CHECK(synthetic_identity IN ('synthetic-a', 'synthetic-b')),
    created_at INTEGER NOT NULL
);

CREATE TABLE user_profiles (
    user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    display_name TEXT NOT NULL CHECK(length(display_name) BETWEEN 1 AND 40),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE workspaces (
    id TEXT PRIMARY KEY NOT NULL CHECK(length(id) = 36),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 60),
    owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE workspace_memberships (
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    role TEXT NOT NULL CHECK(role IN ('owner', 'editor', 'viewer')),
    status TEXT NOT NULL CHECK(status IN ('active', 'invited', 'removed')),
    created_at INTEGER NOT NULL,
    PRIMARY KEY(workspace_id, user_id)
);

CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY NOT NULL CHECK(length(token_hash) = 64),
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    revoked_at INTEGER,
    CHECK(expires_at > created_at)
);

CREATE INDEX sessions_user_expiry ON sessions(user_id, expires_at) WHERE revoked_at IS NULL;

CREATE TABLE task_categories (
    workspace_id TEXT NOT NULL,
    id TEXT NOT NULL CHECK(length(id) = 36),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 40),
    slug TEXT NOT NULL CHECK(length(slug) BETWEEN 1 AND 48),
    revision INTEGER NOT NULL DEFAULT 1 CHECK(revision >= 1),
    created_by TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY(workspace_id, id),
    UNIQUE(workspace_id, slug),
    FOREIGN KEY(workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
    FOREIGN KEY(workspace_id, created_by) REFERENCES workspace_memberships(workspace_id, user_id) ON DELETE RESTRICT
);

CREATE TABLE tasks (
    workspace_id TEXT NOT NULL,
    id TEXT NOT NULL CHECK(length(id) = 36),
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
    description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 2000),
    category_id TEXT,
    priority TEXT NOT NULL CHECK(priority IN ('low', 'normal', 'high')),
    completed_at INTEGER,
    revision INTEGER NOT NULL DEFAULT 1 CHECK(revision >= 1),
    created_by TEXT NOT NULL,
    updated_by TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER,
    PRIMARY KEY(workspace_id, id),
    FOREIGN KEY(workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
    FOREIGN KEY(workspace_id, category_id) REFERENCES task_categories(workspace_id, id) ON DELETE RESTRICT,
    FOREIGN KEY(workspace_id, created_by) REFERENCES workspace_memberships(workspace_id, user_id) ON DELETE RESTRICT,
    FOREIGN KEY(workspace_id, updated_by) REFERENCES workspace_memberships(workspace_id, user_id) ON DELETE RESTRICT
);

CREATE INDEX tasks_workspace_active_updated ON tasks(workspace_id, deleted_at, updated_at, id);

CREATE TABLE task_subtasks (
    workspace_id TEXT NOT NULL,
    id TEXT NOT NULL CHECK(length(id) = 36),
    task_id TEXT NOT NULL,
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
    completed INTEGER NOT NULL DEFAULT 0 CHECK(completed IN (0, 1)),
    revision INTEGER NOT NULL DEFAULT 1 CHECK(revision >= 1),
    created_by TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER,
    PRIMARY KEY(workspace_id, id),
    FOREIGN KEY(workspace_id, task_id) REFERENCES tasks(workspace_id, id) ON DELETE RESTRICT,
    FOREIGN KEY(workspace_id, created_by) REFERENCES workspace_memberships(workspace_id, user_id) ON DELETE RESTRICT
);

CREATE INDEX task_subtasks_parent ON task_subtasks(workspace_id, task_id, deleted_at, id);

CREATE TABLE record_revisions (
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
    sequence INTEGER NOT NULL CHECK(sequence >= 1),
    entity_type TEXT NOT NULL CHECK(entity_type IN ('task', 'task_category', 'task_subtask')),
    entity_id TEXT NOT NULL CHECK(length(entity_id) = 36),
    revision INTEGER NOT NULL CHECK(revision >= 1),
    change_kind TEXT NOT NULL CHECK(change_kind IN ('create', 'update', 'complete', 'delete')),
    operation_id TEXT NOT NULL CHECK(length(operation_id) = 36),
    actor_user_id TEXT NOT NULL,
    committed_at INTEGER NOT NULL,
    PRIMARY KEY(workspace_id, sequence),
    FOREIGN KEY(workspace_id, actor_user_id) REFERENCES workspace_memberships(workspace_id, user_id) ON DELETE RESTRICT
);

CREATE TABLE operation_receipts (
    workspace_id TEXT NOT NULL,
    actor_user_id TEXT NOT NULL,
    operation_id TEXT NOT NULL CHECK(length(operation_id) = 36),
    request_hash TEXT NOT NULL CHECK(length(request_hash) = 64),
    entity_type TEXT NOT NULL CHECK(entity_type IN ('task', 'task_category', 'task_subtask')),
    entity_id TEXT NOT NULL CHECK(length(entity_id) = 36),
    resulting_revision INTEGER NOT NULL CHECK(resulting_revision >= 1),
    accepted_at INTEGER NOT NULL,
    PRIMARY KEY(workspace_id, actor_user_id, operation_id),
    FOREIGN KEY(workspace_id, actor_user_id) REFERENCES workspace_memberships(workspace_id, user_id) ON DELETE RESTRICT
);

CREATE INDEX operation_receipts_accepted ON operation_receipts(workspace_id, accepted_at);

CREATE TABLE media_objects (
    workspace_id TEXT NOT NULL,
    id TEXT NOT NULL CHECK(length(id) = 36),
    linked_task_id TEXT,
    content_type TEXT NOT NULL CHECK(content_type IN ('image/png', 'image/jpeg', 'image/webp')),
    byte_length INTEGER NOT NULL CHECK(byte_length BETWEEN 1 AND 1048576),
    sha256 TEXT NOT NULL CHECK(length(sha256) = 64),
    payload BLOB,
    uploaded_by TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    deleted_at INTEGER,
    PRIMARY KEY(workspace_id, id),
    FOREIGN KEY(workspace_id, linked_task_id) REFERENCES tasks(workspace_id, id) ON DELETE RESTRICT,
    FOREIGN KEY(workspace_id, uploaded_by) REFERENCES workspace_memberships(workspace_id, user_id) ON DELETE RESTRICT,
    CHECK((deleted_at IS NULL AND payload IS NOT NULL) OR (deleted_at IS NOT NULL AND payload IS NULL))
);

CREATE INDEX media_objects_workspace ON media_objects(workspace_id, deleted_at, created_at);
