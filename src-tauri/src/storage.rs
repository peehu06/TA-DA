use rusqlite::{Connection, Row, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use std::{path::Path, time::SystemTime};
use uuid::Uuid;

const MIGRATIONS: &[&str] = &[
    include_str!("../migrations/001_foundation.sql"),
    include_str!("../migrations/002_star_garden.sql"),
    include_str!("../migrations/003_reminders.sql"),
    include_str!("../migrations/004_learning.sql"),
    include_str!("../migrations/005_focus_started_at.sql"),
    include_str!("../migrations/006_moonlight_meditation.sql"),
    include_str!("../migrations/007_little_star.sql"),
    include_str!("../migrations/008_dreamscape.sql"),
    include_str!("../migrations/009_tiny_rituals.sql"),
    include_str!("../migrations/010_monthly_plans.sql"),
    include_str!("../migrations/011_journey.sql"),
];
const TASK_FIELDS: &str =
    "id, title, description, category, priority, due_at, completed_at, created_at, updated_at";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    id: String,
    title: String,
    description: String,
    category: String,
    priority: Priority,
    due_at: Option<i64>,
    completed_at: Option<i64>,
    created_at: i64,
    updated_at: i64,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Priority {
    Low,
    Normal,
    High,
}

impl Priority {
    fn as_str(self) -> &'static str {
        match self {
            Self::Low => "low",
            Self::Normal => "normal",
            Self::High => "high",
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TaskInput {
    title: String,
    description: String,
    category: String,
    priority: Priority,
    due_at: Option<i64>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Preferences {
    display_name: String,
    theme: String,
    reduced_motion: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    studio: Option<crate::personalization::Studio>,
    #[serde(skip_serializing_if = "Option::is_none")]
    avatar_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    background_id: Option<String>,
}

#[derive(Debug)]
pub enum StorageError {
    Sql(rusqlite::Error),
    Message(&'static str),
}

impl From<rusqlite::Error> for StorageError {
    fn from(error: rusqlite::Error) -> Self {
        Self::Sql(error)
    }
}

impl StorageError {
    pub fn for_ui(self) -> String {
        match self {
            Self::Message(message) => message.to_owned(),
            Self::Sql(error) => {
                eprintln!(
                    "TA-DA database operation failed: {}",
                    error
                        .sqlite_error_code()
                        .map_or_else(|| "database error".to_owned(), |code| format!("{code:?}"),)
                );
                "Could not access your local data. Please try again.".to_owned()
            }
        }
    }
}

pub(crate) type Result<T> = std::result::Result<T, StorageError>;

pub(crate) const MAIN_VERSION: i32 = 19;
const MAIN_MIGRATIONS: &[(i32, &str)] = &[
    (13, include_str!("../migrations/013_personalization.sql")),
    (14, include_str!("../migrations/014_desktop_behavior.sql")),
    (15, include_str!("../migrations/015_dreamscape_media.sql")),
    (
        16,
        include_str!("../migrations/016_dreamscape_favorites.sql"),
    ),
    (17, include_str!("../migrations/017_course_appearance.sql")),
    (18, include_str!("../migrations/018_workspace_mode.sql")),
    (
        MAIN_VERSION,
        include_str!("../migrations/019_academic_requests.sql"),
    ),
];

pub(crate) fn legacy_archive_reference() -> Result<Connection> {
    migrate_edition(Connection::open_in_memory()?, &MAIN_MIGRATIONS[..2])
}

pub fn open(path: &Path) -> Result<Connection> {
    open_with_migrations(path, MAIN_MIGRATIONS)
}

#[cfg(any(test, all(feature = "desktop", windows)))]
pub(crate) fn open_activity(path: &Path) -> Result<Connection> {
    open_with_migrations(
        path,
        &[(12, include_str!("../migrations/012_pc_activity.sql"))],
    )
}

fn open_with_migrations(path: &Path, edition: &[(i32, &str)]) -> Result<Connection> {
    migrate_edition(Connection::open(path)?, edition)
}

pub(crate) fn migrate(db: Connection, activity: bool) -> Result<Connection> {
    migrate_edition(
        db,
        if activity {
            &[(12, include_str!("../migrations/012_pc_activity.sql"))]
        } else {
            MAIN_MIGRATIONS
        },
    )
}

fn migrate_edition(mut db: Connection, edition: &[(i32, &str)]) -> Result<Connection> {
    db.busy_timeout(std::time::Duration::from_secs(3))?;
    db.pragma_update(None, "foreign_keys", true)?;
    let migration = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let version: i32 = migration.pragma_query_value(None, "user_version", |row| row.get(0))?;
    if !(0..=MIGRATIONS.len() as i32).contains(&version)
        && !edition.iter().any(|(id, _)| *id == version)
    {
        return Err(StorageError::Message(
            "This data requires a newer version of TA-DA.",
        ));
    }
    for (index, sql) in MIGRATIONS.iter().enumerate().skip(version as usize) {
        migration.execute_batch(sql)?;
        migration.pragma_update(None, "user_version", (index + 1) as i64)?;
    }
    for (id, sql) in edition.iter().filter(|(id, _)| *id > version) {
        migration.execute_batch(sql)?;
        migration.pragma_update(None, "user_version", id)?;
    }
    migration.commit()?;
    Ok(db)
}

fn read_task(row: &Row<'_>) -> rusqlite::Result<Task> {
    let priority = match row.get_ref(4)?.as_str() {
        Ok("low") => Priority::Low,
        Ok("normal") => Priority::Normal,
        Ok("high") => Priority::High,
        _ => return Err(rusqlite::Error::InvalidQuery),
    };
    Ok(Task {
        id: row.get(0)?,
        title: row.get(1)?,
        description: row.get(2)?,
        category: row.get(3)?,
        priority,
        due_at: row.get(5)?,
        completed_at: row.get(6)?,
        created_at: row.get(7)?,
        updated_at: row.get(8)?,
    })
}

pub(crate) fn now() -> Result<i64> {
    let elapsed = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .map_err(|_| StorageError::Message("Check your computer’s date and time."))?;
    Ok(elapsed.as_millis() as i64)
}

pub fn list_tasks(db: &Connection) -> Result<Vec<Task>> {
    let mut query = db.prepare(&format!(
        "SELECT {TASK_FIELDS} FROM tasks ORDER BY created_at DESC, id"
    ))?;
    Ok(query
        .query_map([], read_task)?
        .collect::<rusqlite::Result<_>>()?)
}

fn validate_id(id: &str) -> Result<()> {
    Uuid::parse_str(id).map_err(|_| StorageError::Message("Invalid task identifier."))?;
    Ok(())
}

pub fn save_task(db: &Connection, id: Option<String>, input: TaskInput) -> Result<Task> {
    let (title, description, category) = validate_task_input(&input)?;
    let timestamp = now()?;
    let sql;
    let id = match id {
        Some(id) => {
            validate_id(&id)?;
            sql = "UPDATE tasks SET title=?2, description=?3, category=?4, priority=?5, due_at=?6, updated_at=?7 WHERE id=?1";
            id
        }
        None => {
            sql = "INSERT INTO tasks (id, title, description, category, priority, due_at, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?7)";
            Uuid::new_v4().to_string()
        }
    };
    db.query_row(
        &format!("{sql} RETURNING {TASK_FIELDS}"),
        params![
            id,
            title,
            description,
            category,
            input.priority.as_str(),
            input.due_at,
            timestamp
        ],
        read_task,
    )
    .map_err(task_error)
}

fn validate_task_input(input: &TaskInput) -> Result<(String, String, String)> {
    let title = input.title.trim();
    let description = input.description.trim();
    let category = input.category.trim();
    if title.is_empty() || title.chars().count() > 120 {
        return Err(StorageError::Message(
            "Enter a task name of 1 to 120 characters.",
        ));
    }
    if description.chars().count() > 2000 || category.chars().count() > 40 {
        return Err(StorageError::Message(
            "Your notes or category are too long.",
        ));
    }
    if input
        .due_at
        .is_some_and(|date| !(-62_135_596_800_000..=253_402_300_799_999).contains(&date))
    {
        return Err(StorageError::Message("Enter a valid due date."));
    }
    Ok((
        title.to_owned(),
        description.to_owned(),
        category.to_owned(),
    ))
}

pub(crate) fn save_task_with_id(
    db: &Connection,
    id: &str,
    input: TaskInput,
    expected_updated_at: Option<i64>,
) -> Result<Task> {
    validate_id(id)?;
    let (title, description, category) = validate_task_input(&input)?;
    let timestamp = now()?;
    if let Some(expected_updated_at) = expected_updated_at {
        let changed = db.execute(
            "UPDATE tasks SET title=?2,description=?3,category=?4,priority=?5,due_at=?6,updated_at=max(?7,updated_at+1) \
             WHERE id=?1 AND updated_at=?8",
            params![
                id,
                title,
                description,
                category,
                input.priority.as_str(),
                input.due_at,
                timestamp,
                expected_updated_at
            ],
        )?;
        if changed != 1 {
            return Err(StorageError::Message(
                "This task changed on the server while you were editing. Your draft is preserved; refresh and review the latest task before trying again.",
            ));
        }
    } else {
        let inserted = db.execute(
            "INSERT INTO tasks(id,title,description,category,priority,due_at,created_at,updated_at) \
             VALUES(?1,?2,?3,?4,?5,?6,?7,?7)",
            params![
                id,
                title,
                description,
                category,
                input.priority.as_str(),
                input.due_at,
                timestamp
            ],
        );
        if let Err(error) = inserted {
            return Err(if matches!(error, rusqlite::Error::SqliteFailure(_, _)) {
                StorageError::Message("This task request could not be applied safely.")
            } else {
                error.into()
            });
        }
    }
    db.query_row(
        &format!("SELECT {TASK_FIELDS} FROM tasks WHERE id=?1"),
        [id],
        read_task,
    )
    .map_err(task_error)
}

pub(crate) fn complete_task_with_revision(
    db: &Connection,
    id: &str,
    completed: bool,
    expected_updated_at: i64,
) -> Result<Task> {
    validate_id(id)?;
    let timestamp = now()?;
    db.query_row(
        &format!(
            "UPDATE tasks SET completed_at=CASE WHEN ?2 THEN coalesce(completed_at,?3) END,updated_at=max(?3,updated_at+1) \
             WHERE id=?1 AND updated_at=?4 RETURNING {TASK_FIELDS}"
        ),
        params![id, completed, timestamp, expected_updated_at],
        read_task,
    )
    .map_err(|error| match error {
        rusqlite::Error::QueryReturnedNoRows => StorageError::Message(
            "This task changed on the server. Refresh and review its latest state before trying again.",
        ),
        other => other.into(),
    })
}

pub(crate) fn delete_task_with_revision(
    db: &Connection,
    id: &str,
    expected_updated_at: i64,
) -> Result<()> {
    validate_id(id)?;
    let changed = db.execute(
        "DELETE FROM tasks WHERE id=?1 AND updated_at=?2",
        params![id, expected_updated_at],
    )?;
    if changed != 1 {
        return Err(StorageError::Message(
            "This task changed on the server. Refresh and review its latest state before deleting it.",
        ));
    }
    Ok(())
}

fn task_error(error: rusqlite::Error) -> StorageError {
    match error {
        rusqlite::Error::QueryReturnedNoRows => {
            StorageError::Message("This task no longer exists.")
        }
        other => other.into(),
    }
}

pub fn complete_task(db: &Connection, id: &str, completed: bool) -> Result<Task> {
    validate_id(id)?;
    let timestamp = now()?;
    db.query_row(
        &format!(
            "UPDATE tasks SET completed_at = CASE WHEN ?2 THEN coalesce(completed_at, ?3) END,
             updated_at = ?3 WHERE id = ?1 RETURNING {TASK_FIELDS}"
        ),
        params![id, completed, timestamp],
        read_task,
    )
    .map_err(task_error)
}

pub fn delete_task(db: &Connection, id: &str) -> Result<()> {
    validate_id(id)?;
    db.execute("DELETE FROM tasks WHERE id = ?1", [id])?;
    Ok(())
}

fn read_preferences(row: &Row<'_>) -> rusqlite::Result<Preferences> {
    let studio = row
        .get::<_, Option<String>>(3)?
        .map(|stored| {
            serde_json::from_str(&stored).map_err(|error| {
                rusqlite::Error::FromSqlConversionFailure(
                    3,
                    rusqlite::types::Type::Text,
                    Box::new(error),
                )
            })
        })
        .transpose()?;
    Ok(Preferences {
        display_name: row.get(0)?,
        theme: row.get(1)?,
        reduced_motion: row.get(2)?,
        studio,
        avatar_id: row.get(4)?,
        background_id: row.get(5)?,
    })
}

pub fn preferences(db: &Connection) -> Result<Preferences> {
    Ok(db.query_row(
        "SELECT display_name,theme,reduced_motion,studio_json,
         (SELECT id FROM preference_images WHERE kind='avatar'),
         (SELECT id FROM preference_images WHERE kind='background')
         FROM preferences WHERE id=1",
        [],
        read_preferences,
    )?)
}

#[cfg(all(feature = "desktop", windows))]
pub(crate) fn notification_audio(db: &Connection) -> Result<bool> {
    Ok(preferences(db)?
        .studio
        .as_ref()
        .is_none_or(crate::personalization::Studio::notification_audio))
}

pub fn save_preferences(db: &Connection, mut input: Preferences) -> Result<Preferences> {
    let name = input.display_name.trim();
    if name.chars().count() > 40
        || name.chars().any(char::is_control)
        || !matches!(input.theme.as_str(), "dark" | "light")
    {
        return Err(StorageError::Message("Check your name and theme settings."));
    }
    if let Some(studio) = &mut input.studio {
        studio.validate()?;
    }
    let studio = input
        .studio
        .as_ref()
        .map(serde_json::to_string)
        .transpose()
        .map_err(|_| StorageError::Message("Could not save these settings."))?;
    db.execute(
        "UPDATE preferences SET display_name=?1,theme=?2,reduced_motion=?3,studio_json=coalesce(?4,studio_json) WHERE id=1",
        params![name,input.theme,input.reduced_motion,studio],
    )?;
    preferences(db)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(title: &str) -> TaskInput {
        TaskInput {
            title: title.to_owned(),
            description: "Read chapter one".to_owned(),
            category: "Study".to_owned(),
            priority: Priority::High,
            due_at: Some(1_800_000_000_000),
        }
    }

    #[test]
    fn task_lifecycle_survives_reopening_sqlite() {
        let path = std::env::temp_dir().join(format!("ta-da-test-{}.sqlite3", Uuid::new_v4()));
        let result = (|| -> Result<()> {
            let db = open(&path)?;
            assert!(list_tasks(&db)?.is_empty());
            let created = save_task(&db, None, input("  Learn Rust  "))?;
            assert_eq!(created.title, "Learn Rust");
            let updated = save_task(&db, Some(created.id.clone()), input("Practice Rust"))?;
            assert_eq!(updated.created_at, created.created_at);
            assert!(updated.completed_at.is_none());

            let completed = complete_task(&db, &created.id, true)?;
            assert!(completed.completed_at.is_some());
            assert_eq!(
                complete_task(&db, &created.id, true)?.completed_at,
                completed.completed_at
            );
            save_preferences(
                &db,
                Preferences {
                    display_name: "River".into(),
                    theme: "light".into(),
                    reduced_motion: true,
                    studio: None,
                    avatar_id: None,
                    background_id: None,
                },
            )?;
            drop(db);

            let db = open(&path)?;
            let tasks = list_tasks(&db)?;
            assert_eq!(tasks.len(), 1);
            assert_eq!(tasks[0].title, "Practice Rust");
            assert_eq!(tasks[0].completed_at, completed.completed_at);
            assert_eq!(tasks[0].due_at, Some(1_800_000_000_000));
            assert_eq!(preferences(&db)?.display_name, "River");
            assert!(
                complete_task(&db, &created.id, false)?
                    .completed_at
                    .is_none()
            );
            delete_task(&db, &created.id)?;
            drop(db);
            assert!(list_tasks(&open(&path)?)?.is_empty());
            Ok(())
        })();
        let _ = std::fs::remove_file(path);
        result.unwrap();
    }

    #[test]
    fn invalid_tasks_and_newer_schema_are_rejected() {
        let db = open(Path::new(":memory:")).unwrap();
        assert!(save_task(&db, None, input(" ")).is_err());
        assert!(save_task(&db, None, input(&"x".repeat(121))).is_err());
        assert!(save_task(&db, Some(Uuid::new_v4().to_string()), input("Missing")).is_err());
        assert!(list_tasks(&db).unwrap().is_empty());

        let path = std::env::temp_dir().join(format!("ta-da-test-{}.sqlite3", Uuid::new_v4()));
        let db = Connection::open(&path).unwrap();
        db.pragma_update(None, "user_version", MAIN_VERSION + 1)
            .unwrap();
        drop(db);
        let rejected = open(&path);
        let _ = std::fs::remove_file(path);
        assert!(matches!(rejected, Err(StorageError::Message(_))));
    }

    #[test]
    fn dreamscape_favorites_migration_preserves_existing_boards() {
        let db =
            migrate_edition(Connection::open_in_memory().unwrap(), &MAIN_MIGRATIONS[..3]).unwrap();
        db.execute(
            "INSERT INTO dream_boards(id,title,description,background,accent,gradient,stars,guides,created_at,updated_at)
             VALUES('legacy-board','Quiet plans','Keep these words','#211832','#634680',1,1,0,100,200)",
            [],
        )
        .unwrap();
        let db = migrate_edition(db, MAIN_MIGRATIONS).unwrap();
        let board: (String, bool, i64) = db
            .query_row(
                "SELECT title,favorite,updated_at FROM dream_boards WHERE id='legacy-board'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_eq!(board, ("Quiet plans".into(), false, 200));
        assert_eq!(
            db.pragma_query_value(None, "user_version", |row| row.get::<_, i32>(0))
                .unwrap(),
            MAIN_VERSION
        );
    }

    #[test]
    fn course_appearance_migration_preserves_legacy_courses_and_assigns_defaults() {
        let db =
            migrate_edition(Connection::open_in_memory().unwrap(), &MAIN_MIGRATIONS[..4]).unwrap();
        db.execute(
            "INSERT INTO courses(id,title,description,period,archived) VALUES('legacy','Biology','Cell notes','2025–26',0)",
            [],
        )
        .unwrap();

        let db = migrate_edition(db, MAIN_MIGRATIONS).unwrap();
        let course: (String, String, String, String, String) = db
            .query_row(
                "SELECT title,period,accent,icon,emblem FROM courses WHERE id='legacy'",
                [],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                    ))
                },
            )
            .unwrap();
        assert_eq!(
            course,
            (
                "Biology".into(),
                "2025–26".into(),
                "lavender".into(),
                "lucide:book".into(),
                "shooting-star".into(),
            )
        );
        assert_eq!(
            db.pragma_query_value(None, "user_version", |row| row.get::<_, i32>(0))
                .unwrap(),
            MAIN_VERSION
        );
    }

    #[test]
    fn workspace_mode_migration_preserves_existing_desktop_preferences() {
        let db =
            migrate_edition(Connection::open_in_memory().unwrap(), &MAIN_MIGRATIONS[..5]).unwrap();
        db.execute(
            "UPDATE desktop_preferences SET close_to_tray=0, width=1460, height=940",
            [],
        )
        .unwrap();

        let db = migrate_edition(db, MAIN_MIGRATIONS).unwrap();
        let values: (String, Option<String>, Option<String>, i64, i64, i64) = db
            .query_row(
                "SELECT workspace_mode,workspace_origin,workspace_server_id,close_to_tray,width,height FROM desktop_preferences WHERE id=1",
                [],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                        row.get(5)?,
                    ))
                },
            )
            .unwrap();
        assert_eq!(values, ("standalone".into(), None, None, 0, 1460, 940));
        assert_eq!(
            db.pragma_query_value(None, "user_version", |row| row.get::<_, i32>(0))
                .unwrap(),
            MAIN_VERSION
        );
    }

    #[test]
    fn schema_14_to_19_upgrade_preserves_synthetic_record_identity_and_links() {
        let mut db =
            migrate_edition(Connection::open_in_memory().unwrap(), &MAIN_MIGRATIONS[..2]).unwrap();
        db.execute_batch(
            "INSERT INTO tasks(id,title,description,category,priority,created_at,updated_at)
                 VALUES('task-stable','Migration fixture','','','normal',1,2);
             INSERT INTO courses(id,title,description,period,archived)
                 VALUES('course-stable','Migration course','Synthetic','2026',0);
             INSERT INTO dream_boards(id,title,description,background,accent,gradient,stars,guides,created_at,updated_at)
                 VALUES('board-stable','Migration board','Synthetic','#211832','#634680',1,1,0,3,4);
             INSERT INTO dream_assets(id,file_name,name,width,height,created_at)
                 VALUES('asset-stable','asset-stable.png','Synthetic image',2,2,5);
             INSERT INTO dream_board_assets(board_id,asset_id)
                 VALUES('board-stable','asset-stable');
             UPDATE desktop_preferences SET close_to_tray=0,width=1460,height=940 WHERE id=1;",
        )
        .unwrap();

        for (migration_count, expected_version) in [(3, 15), (4, 16), (5, 17), (6, 18), (7, 19)] {
            db = migrate_edition(db, &MAIN_MIGRATIONS[..migration_count]).unwrap();
            assert_eq!(
                db.pragma_query_value(None, "user_version", |row| row.get::<_, i32>(0))
                    .unwrap(),
                expected_version
            );
            assert_eq!(
                db.query_row(
                    "SELECT title FROM tasks WHERE id='task-stable'",
                    [],
                    |row| row.get::<_, String>(0)
                )
                .unwrap(),
                "Migration fixture"
            );
            assert_eq!(
                db.query_row(
                    "SELECT count(*) FROM dream_board_assets WHERE board_id='board-stable' AND asset_id='asset-stable'",
                    [],
                    |row| row.get::<_, i64>(0),
                )
                .unwrap(),
                1
            );
            crate::backup::check_database(&db).unwrap();

            match expected_version {
                15 => {
                    assert_eq!(
                        db.query_row(
                            "SELECT file_name FROM dream_assets WHERE id='asset-stable'",
                            [],
                            |row| row.get::<_, String>(0),
                        )
                        .unwrap(),
                        "asset-stable.png"
                    );
                    assert!(!db
                        .query_row(
                            "SELECT EXISTS(SELECT 1 FROM dream_asset_blobs WHERE asset_id='asset-stable')",
                            [],
                            |row| row.get::<_, bool>(0),
                        )
                        .unwrap());
                }
                16 => assert!(!db
                    .query_row(
                        "SELECT favorite FROM dream_boards WHERE id='board-stable'",
                        [],
                        |row| row.get::<_, bool>(0),
                    )
                    .unwrap()),
                17 => assert_eq!(
                    db.query_row(
                        "SELECT accent || '|' || icon || '|' || emblem FROM courses WHERE id='course-stable'",
                        [],
                        |row| row.get::<_, String>(0),
                    )
                    .unwrap(),
                    "lavender|lucide:book|shooting-star"
                ),
                18 => assert_eq!(
                    db.query_row(
                        "SELECT workspace_mode || '|' || close_to_tray || '|' || width || '|' || height FROM desktop_preferences WHERE id=1",
                        [],
                        |row| row.get::<_, String>(0),
                    )
                    .unwrap(),
                    "standalone|0|1460|940"
                ),
                19 => assert!(db
                    .query_row(
                        "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND name='academic_requests')",
                        [],
                        |row| row.get::<_, bool>(0),
                    )
                    .unwrap()),
                _ => unreachable!(),
            }
        }
    }

    #[test]
    fn failed_schema_19_migration_rolls_back_and_keeps_schema_18_data() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("synthetic-schema-18.sqlite3");
        let db = migrate_edition(Connection::open(&path).unwrap(), &MAIN_MIGRATIONS[..6]).unwrap();
        db.execute(
            "INSERT INTO tasks(id,title,description,category,priority,created_at,updated_at)
             VALUES('task-before-failure','Keep on failure','','','normal',1,2)",
            [],
        )
        .unwrap();
        // A name collision deterministically forces the real migration DDL to fail.
        // This object is fault injection, not a claimed historical schema feature.
        db.execute_batch("CREATE VIEW academic_requests AS SELECT 1 AS id;")
            .unwrap();
        drop(db);

        assert!(open_with_migrations(&path, MAIN_MIGRATIONS).is_err());

        let db = Connection::open(&path).unwrap();
        assert_eq!(
            db.pragma_query_value(None, "user_version", |row| row.get::<_, i32>(0))
                .unwrap(),
            18
        );
        assert_eq!(
            db.query_row(
                "SELECT title FROM tasks WHERE id='task-before-failure'",
                [],
                |row| row.get::<_, String>(0)
            )
            .unwrap(),
            "Keep on failure"
        );
        assert!(
            db.query_row(
                "SELECT type='view' FROM sqlite_schema WHERE name='academic_requests'",
                [],
                |row| row.get::<_, bool>(0),
            )
            .unwrap()
        );
    }
}
