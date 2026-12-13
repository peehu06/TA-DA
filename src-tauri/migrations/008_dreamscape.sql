
CREATE TABLE dream_assets (
    id TEXT PRIMARY KEY NOT NULL,
    file_name TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    width INTEGER NOT NULL CHECK (width > 0),
    height INTEGER NOT NULL CHECK (height > 0),
    created_at INTEGER NOT NULL
);

CREATE TABLE dream_boards (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    background TEXT NOT NULL,
    accent TEXT NOT NULL,
    gradient INTEGER NOT NULL CHECK (gradient IN (0,1)),
    stars INTEGER NOT NULL CHECK (stars IN (0,1)),
    guides INTEGER NOT NULL CHECK (guides IN (0,1)),
    cover_asset_id TEXT REFERENCES dream_assets ON DELETE SET NULL,
    archived_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    revision INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE dream_board_assets (
    board_id TEXT NOT NULL REFERENCES dream_boards ON DELETE CASCADE,
    asset_id TEXT NOT NULL REFERENCES dream_assets ON DELETE CASCADE,
    PRIMARY KEY (board_id,asset_id)
);
CREATE INDEX dream_asset_boards ON dream_board_assets(asset_id);

CREATE TABLE dream_items (
    board_id TEXT NOT NULL REFERENCES dream_boards ON DELETE CASCADE,
    id TEXT NOT NULL,
    position INTEGER NOT NULL,
    x REAL NOT NULL,
    y REAL NOT NULL,
    width REAL NOT NULL CHECK (width > 0),
    height REAL NOT NULL CHECK (height > 0),
    rotation REAL NOT NULL,
    content TEXT NOT NULL,
    image_id TEXT REFERENCES dream_assets ON DELETE RESTRICT,
    task_id TEXT REFERENCES tasks ON DELETE SET NULL,
    subject_id TEXT REFERENCES subjects ON DELETE SET NULL,
    skill_id TEXT REFERENCES skills ON DELETE SET NULL,
    goal_skill_id TEXT REFERENCES skills ON DELETE SET NULL,
    PRIMARY KEY (board_id,id),
    UNIQUE (board_id,position),
    CHECK ((task_id IS NOT NULL)+(subject_id IS NOT NULL)+(skill_id IS NOT NULL)+(goal_skill_id IS NOT NULL) <= 1),
    FOREIGN KEY (board_id,image_id) REFERENCES dream_board_assets(board_id,asset_id) ON DELETE RESTRICT
);
CREATE INDEX dream_item_asset ON dream_items(image_id);
CREATE INDEX dream_item_task ON dream_items(task_id);
CREATE INDEX dream_item_subject ON dream_items(subject_id);
CREATE INDEX dream_item_skill ON dream_items(skill_id);
CREATE INDEX dream_item_goal ON dream_items(goal_skill_id);

CREATE TABLE dream_letters (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    written_on TEXT NOT NULL,
    read_on TEXT,
    reminder_minute INTEGER CHECK (reminder_minute BETWEEN 0 AND 1439),
    reminder_id TEXT REFERENCES reminders ON DELETE SET NULL,
    updated_at INTEGER NOT NULL,
    CHECK (reminder_minute IS NULL OR read_on IS NOT NULL)
);
CREATE INDEX dream_letter_order ON dream_letters(updated_at DESC,id);
