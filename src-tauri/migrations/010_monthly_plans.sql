CREATE TABLE monthly_plans (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    starts_on TEXT NOT NULL,
    ends_on TEXT NOT NULL CHECK (ends_on >= starts_on),
    color TEXT NOT NULL,
    cover TEXT NOT NULL,
    rewards INTEGER NOT NULL CHECK (rewards IN (0,1)),
    status TEXT NOT NULL CHECK (status IN ('active','paused','archived')),
    updated_at INTEGER NOT NULL
);

CREATE TABLE plan_goals (
    id TEXT PRIMARY KEY NOT NULL,
    plan_id TEXT NOT NULL REFERENCES monthly_plans(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL,
    priority TEXT NOT NULL CHECK (priority IN ('gentle','normal','high')),
    starts_on TEXT NOT NULL,
    ends_on TEXT NOT NULL CHECK (ends_on >= starts_on),
    target REAL NOT NULL CHECK (target > 0),
    unit TEXT NOT NULL,
    metric TEXT NOT NULL,
    filter_id TEXT,
    completed_at INTEGER
);
CREATE INDEX plan_goals_by_plan ON plan_goals(plan_id, ends_on, id);

CREATE TABLE plan_progress (
    id TEXT PRIMARY KEY NOT NULL,
    goal_id TEXT NOT NULL REFERENCES plan_goals(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    amount REAL NOT NULL CHECK (amount > 0),
    notes TEXT NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE INDEX plan_progress_by_goal ON plan_progress(goal_id, day, id);

CREATE TABLE plan_activities (
    id TEXT PRIMARY KEY NOT NULL,
    plan_id TEXT NOT NULL REFERENCES monthly_plans(id) ON DELETE CASCADE,
    goal_id TEXT REFERENCES plan_goals(id) ON DELETE SET NULL,
    task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    kind TEXT NOT NULL,
    notes TEXT NOT NULL,
    day TEXT NOT NULL,
    minute INTEGER CHECK (minute BETWEEN 0 AND 1439),
    priority TEXT NOT NULL CHECK (priority IN ('gentle','normal','high')),
    position INTEGER NOT NULL,
    completed_at INTEGER
);
CREATE INDEX plan_activities_by_day ON plan_activities(plan_id, day, position, id);

CREATE TABLE plan_milestones (
    id TEXT PRIMARY KEY NOT NULL,
    goal_id TEXT NOT NULL REFERENCES plan_goals(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    due_on TEXT,
    notes TEXT NOT NULL,
    completed_at INTEGER
);
CREATE INDEX plan_milestones_by_goal ON plan_milestones(goal_id, due_on, id);

CREATE TABLE plan_milestone_tasks (
    milestone_id TEXT NOT NULL REFERENCES plan_milestones(id) ON DELETE CASCADE,
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    PRIMARY KEY (milestone_id, task_id)
);
CREATE TABLE plan_milestone_activities (
    milestone_id TEXT NOT NULL REFERENCES plan_milestones(id) ON DELETE CASCADE,
    activity_id TEXT NOT NULL REFERENCES plan_activities(id) ON DELETE CASCADE,
    PRIMARY KEY (milestone_id, activity_id)
);

CREATE TABLE plan_days (
    plan_id TEXT NOT NULL REFERENCES monthly_plans(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    rest INTEGER NOT NULL CHECK (rest IN (0,1)),
    notes TEXT NOT NULL,
    PRIMARY KEY (plan_id, day)
);

CREATE TABLE plan_period_targets (
    id TEXT PRIMARY KEY NOT NULL,
    plan_id TEXT NOT NULL REFERENCES monthly_plans(id) ON DELETE CASCADE,
    goal_id TEXT NOT NULL REFERENCES plan_goals(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    period TEXT NOT NULL CHECK (period IN ('day','week')),
    target REAL NOT NULL CHECK (target > 0),
    UNIQUE (goal_id,day,period)
);
CREATE INDEX plan_period_targets_by_plan ON plan_period_targets(plan_id,day);

CREATE TABLE plan_reflections (
    plan_id TEXT NOT NULL REFERENCES monthly_plans(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    period TEXT NOT NULL CHECK (period IN ('day','week','review')),
    body TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (plan_id,day,period)
);

CREATE TABLE plan_reminders (
    id TEXT PRIMARY KEY NOT NULL,
    plan_id TEXT NOT NULL REFERENCES monthly_plans(id) ON DELETE CASCADE,
    goal_id TEXT REFERENCES plan_goals(id) ON DELETE CASCADE,
    milestone_id TEXT REFERENCES plan_milestones(id) ON DELETE CASCADE,
    activity_id TEXT REFERENCES plan_activities(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    owner_key TEXT NOT NULL,
    enabled INTEGER NOT NULL CHECK (enabled IN (0,1)),
    minute INTEGER NOT NULL CHECK (minute BETWEEN 0 AND 1439),
    reminder_id TEXT REFERENCES reminders(id) ON DELETE SET NULL,
    UNIQUE (plan_id,kind,owner_key)
);
CREATE UNIQUE INDEX plan_reminder_by_reminder ON plan_reminders(reminder_id) WHERE reminder_id IS NOT NULL;

ALTER TABLE topics ADD COLUMN completed_at INTEGER;
ALTER TABLE skill_milestones ADD COLUMN completed_at INTEGER;

CREATE TRIGGER date_completed_topic AFTER UPDATE OF completed ON topics WHEN OLD.completed <> NEW.completed
BEGIN
    UPDATE topics SET completed_at=CASE WHEN NEW.completed=1 THEN CAST(unixepoch('subsec')*1000 AS INTEGER) END WHERE id=NEW.id;
END;
CREATE TRIGGER date_inserted_topic AFTER INSERT ON topics WHEN NEW.completed=1 AND NEW.completed_at IS NULL
BEGIN
    UPDATE topics SET completed_at=CAST(unixepoch('subsec')*1000 AS INTEGER) WHERE id=NEW.id;
END;
CREATE TRIGGER date_completed_skill_milestone AFTER UPDATE OF completed ON skill_milestones WHEN OLD.completed <> NEW.completed
BEGIN
    UPDATE skill_milestones SET completed_at=CASE WHEN NEW.completed=1 THEN CAST(unixepoch('subsec')*1000 AS INTEGER) END WHERE id=NEW.id;
END;
CREATE TRIGGER date_inserted_skill_milestone AFTER INSERT ON skill_milestones WHEN NEW.completed=1 AND NEW.completed_at IS NULL
BEGIN
    UPDATE skill_milestones SET completed_at=CAST(unixepoch('subsec')*1000 AS INTEGER) WHERE id=NEW.id;
END;

ALTER TABLE dream_items ADD COLUMN monthly_plan_id TEXT REFERENCES monthly_plans(id) ON DELETE SET NULL;
ALTER TABLE dream_items ADD COLUMN monthly_goal_id TEXT REFERENCES plan_goals(id) ON DELETE SET NULL;
