//! Revision guarded web operations that still need the private PWA data shape.
//! These commands are intentionally not exposed through the Connected Windows allowlist.
use crate::{
    academic, dreamscape, planner, reminders, rituals,
    storage::{self, Result, StorageError, TaskInput},
};
use rusqlite::Connection;
use serde::Deserialize;
use serde_json::{Value, json};

fn error(message: &'static str) -> StorageError {
    StorageError::Message(message)
}

fn versioned(mut data: Value, basis: Value) -> Result<Value> {
    let revision = academic::hash(&basis)?;
    let Some(object) = data.as_object_mut() else {
        return Err(error("This workspace response cannot be versioned."));
    };
    object.insert("revision".into(), revision.into());
    Ok(data)
}

pub(crate) fn tasks_data(db: &Connection) -> Result<Value> {
    let tasks = storage::list_tasks(db)?;
    let basis =
        serde_json::to_value(&tasks).map_err(|_| error("Could not read shared task records."))?;
    versioned(json!({ "tasks": tasks }), basis)
}

#[derive(Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub(crate) enum TaskMutation {
    Save {
        id: String,
        input: TaskInput,
        expected_updated_at: Option<i64>,
    },
    Complete {
        id: String,
        completed: bool,
        expected_updated_at: i64,
    },
    Delete {
        id: String,
        expected_updated_at: i64,
    },
}

pub(crate) fn validate_task_action(action: &Value) -> Result<()> {
    let parsed: TaskMutation = serde_json::from_value(action.clone())
        .map_err(|_| error("Invalid task change. Refresh your tasks and try again."))?;
    let (id, timestamp) = match parsed {
        TaskMutation::Save {
            id,
            expected_updated_at,
            ..
        } => (id, expected_updated_at),
        TaskMutation::Complete {
            id,
            expected_updated_at,
            ..
        }
        | TaskMutation::Delete {
            id,
            expected_updated_at,
        } => (id, Some(expected_updated_at)),
    };
    let uuid = uuid::Uuid::parse_str(&id)
        .map_err(|_| error("Invalid task identifier. Refresh your tasks and try again."))?;
    if uuid.to_string() != id
        || timestamp.is_some_and(|value| !(0..=253_402_300_799_999).contains(&value))
    {
        return Err(error(
            "Invalid task change. Refresh your tasks and try again.",
        ));
    }
    Ok(())
}

fn task_result(db: &Connection, id: &str) -> Result<Value> {
    let tasks = serde_json::to_value(storage::list_tasks(db)?)
        .map_err(|_| error("Could not read shared task records."))?;
    let task = tasks
        .as_array()
        .into_iter()
        .flatten()
        .find(|task| task["id"].as_str() == Some(id))
        .cloned();
    let deleted = task.is_none();
    let snapshot = tasks_data(db)?;
    Ok(json!({
        "task": task,
        "deleted": deleted,
        "tasks": snapshot["tasks"],
        "revision": snapshot["revision"]
    }))
}

pub(crate) fn update_task(
    db: &Connection,
    action: Value,
    expected_revision: String,
    request_id: String,
) -> Result<Value> {
    validate_task_action(&action)?;
    let parsed: TaskMutation = serde_json::from_value(action.clone())
        .map_err(|_| error("Invalid task change. Refresh your tasks and try again."))?;
    let id = match &parsed {
        TaskMutation::Save { id, .. }
        | TaskMutation::Complete { id, .. }
        | TaskMutation::Delete { id, .. } => id.clone(),
    };
    let fingerprint = json!(["task-mutation-v1", action, expected_revision]);
    academic::checked(
        db,
        fingerprint,
        &expected_revision,
        &request_id,
        |db| task_result(db, &id),
        |tx| {
            match parsed {
                TaskMutation::Save {
                    id,
                    input,
                    expected_updated_at,
                } => {
                    storage::save_task_with_id(tx, &id, input, expected_updated_at)?;
                }
                TaskMutation::Complete {
                    id,
                    completed,
                    expected_updated_at,
                } => {
                    storage::complete_task_with_revision(tx, &id, completed, expected_updated_at)?;
                }
                TaskMutation::Delete {
                    id,
                    expected_updated_at,
                } => storage::delete_task_with_revision(tx, &id, expected_updated_at)?,
            }
            task_result(tx, &id)
        },
    )
}

fn planner_basis(db: &Connection) -> Result<Value> {
    let now = storage::now()?;
    let overview = planner::update(db, None, None, &chrono::Local, now)?;
    let mut plans = Vec::new();
    for id in overview["plans"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|row| row["id"].as_str().map(str::to_owned))
    {
        plans.push(planner::update(db, Some(id), None, &chrono::Local, now)?);
    }
    Ok(json!([overview["today"], plans]))
}

fn daily_data(db: &Connection, domain: &str, selected: Option<&str>) -> Result<Value> {
    match domain {
        "rituals" => {
            let data =
                serde_json::to_value(rituals::update(db, None, &chrono::Local, storage::now()?)?)
                    .map_err(|_| error("Could not read daily-life records."))?;
            let mut basis = data.clone();
            if let Some(object) = basis.as_object_mut() {
                object.remove("selected");
            }
            versioned(data, basis)
        }
        "planner" => {
            let data = planner::update(
                db,
                selected.map(str::to_owned),
                None,
                &chrono::Local,
                storage::now()?,
            )?;
            versioned(data, planner_basis(db)?)
        }
        _ => Err(error("This shared workspace area is unavailable.")),
    }
}

pub(crate) fn read_daily(db: &Connection, domain: &str, selected: Option<String>) -> Result<Value> {
    if domain == "rituals" {
        reminders::reconcile_in_app(db, &chrono::Local, storage::now()?)?;
    }
    daily_data(db, domain, selected.as_deref())
}

pub(crate) fn update_daily(
    db: &Connection,
    domain: String,
    selected: Option<String>,
    action: Value,
    expected_revision: String,
    request_id: String,
) -> Result<Value> {
    if domain == "rituals" {
        reminders::reconcile_in_app(db, &chrono::Local, storage::now()?)?;
    }
    let fingerprint = json!([
        "legacy-daily-v1",
        domain,
        selected,
        action,
        expected_revision
    ]);
    academic::checked(
        db,
        fingerprint,
        &expected_revision,
        &request_id,
        |db| daily_data(db, &domain, selected.as_deref()),
        |tx| {
            let now = storage::now()?;
            match domain.as_str() {
                "rituals" => {
                    let action: rituals::Action = serde_json::from_value(action)
                        .map_err(|_| error("Invalid daily-life change."))?;
                    let data = serde_json::to_value(rituals::apply_in_transaction(
                        tx,
                        action,
                        &chrono::Local,
                        now,
                    )?)
                    .map_err(|_| error("Could not read daily-life records."))?;
                    let mut basis = data.clone();
                    if let Some(object) = basis.as_object_mut() {
                        object.remove("selected");
                    }
                    versioned(data, basis)
                }
                "planner" => {
                    let action: planner::Action = serde_json::from_value(action)
                        .map_err(|_| error("Invalid planning change."))?;
                    let data = planner::apply_in_transaction(
                        tx,
                        selected.clone(),
                        action,
                        &chrono::Local,
                        now,
                    )?;
                    versioned(data, planner_basis(tx)?)
                }
                _ => Err(error("This shared workspace area is unavailable.")),
            }
        },
    )
}

pub(crate) fn dreamscape_data(db: &Connection) -> Result<Value> {
    let data = serde_json::to_value(dreamscape::snapshot(db)?)
        .map_err(|_| error("Could not read shared Dreamscape records."))?;
    versioned(data.clone(), data)
}

pub(crate) fn update_dream_letter(
    db: &Connection,
    action: Value,
    expected_revision: String,
    request_id: String,
) -> Result<Value> {
    let parsed: dreamscape::Action = serde_json::from_value(action.clone())
        .map_err(|_| error("Invalid Future Self letter change."))?;
    if !matches!(
        &parsed,
        dreamscape::Action::SaveLetter { .. } | dreamscape::Action::DeleteLetter { .. }
    ) {
        return Err(error(
            "Only Future Self letters use this private Dreamscape operation.",
        ));
    }
    academic::checked(
        db,
        json!(["legacy-dream-letter-v1", action, expected_revision]),
        &expected_revision,
        &request_id,
        |db| {
            let data = dreamscape_data(db)?;
            Ok(json!({
                "data": data,
                "selected": Value::Null,
                "revision": data["revision"]
            }))
        },
        |tx| {
            let selected = dreamscape::mutate(&tx, parsed, &chrono::Local, storage::now()?)?;
            let data = dreamscape_data(tx)?;
            Ok(json!({
                "data": data,
                "selected": selected,
                "revision": data["revision"]
            }))
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage;
    use serde_json::json;
    use std::path::Path;
    use uuid::Uuid;

    fn db() -> Connection {
        storage::open(Path::new(":memory:")).unwrap()
    }

    fn task_input(title: &str) -> Value {
        json!({"title":title,"description":"synthetic","category":"test","priority":"normal","dueAt":null})
    }

    fn write_task(db: &Connection, revision: &str, request: &str, action: Value) -> Value {
        update_task(db, action, revision.to_owned(), request.to_owned()).unwrap()
    }

    #[test]
    fn tasks_reject_stale_clients_and_replay_a_lost_response_once() {
        let db = db();
        let initial = tasks_data(&db).unwrap();
        let request = Uuid::new_v4().to_string();
        let action = json!({"type":"save","id":request,"input":task_input("Synthetic task"),"expectedUpdatedAt":null});
        let created = write_task(
            &db,
            initial["revision"].as_str().unwrap(),
            &request,
            action.clone(),
        );
        let replay = write_task(&db, initial["revision"].as_str().unwrap(), &request, action);
        assert_eq!(created, replay);
        assert_eq!(created["tasks"].as_array().unwrap().len(), 1);

        let stale = update_task(
            &db,
            json!({"type":"save","id":Uuid::new_v4().to_string(),"input":task_input("Stale"),"expectedUpdatedAt":null}),
            initial["revision"].as_str().unwrap().to_owned(),
            Uuid::new_v4().to_string(),
        );
        assert!(stale.is_err());
        assert_eq!(storage::list_tasks(&db).unwrap().len(), 1);
    }

    #[test]
    fn task_edits_require_the_record_version_and_delete_receipts_are_safe() {
        let db = db();
        let first = serde_json::to_value(
            storage::save_task(
                &db,
                None,
                serde_json::from_value(task_input("Original")).unwrap(),
            )
            .unwrap(),
        )
        .unwrap();
        let initial = tasks_data(&db).unwrap();
        let task_id = first["id"].as_str().unwrap();
        let updated_at = first["updatedAt"].as_i64().unwrap();
        let stale = updated_at.saturating_sub(1);
        let error = update_task(
            &db,
            json!({"type":"complete","id":task_id,"completed":true,"expectedUpdatedAt":stale}),
            initial["revision"].as_str().unwrap().to_owned(),
            Uuid::new_v4().to_string(),
        );
        assert!(error.is_err());
        let latest = tasks_data(&db).unwrap();
        let completion =
            json!({"type":"complete","id":task_id,"completed":true,"expectedUpdatedAt":updated_at});
        let request = Uuid::new_v4().to_string();
        let completed = update_task(
            &db,
            completion.clone(),
            latest["revision"].as_str().unwrap().to_owned(),
            request.clone(),
        )
        .unwrap();
        let replay = update_task(
            &db,
            completion,
            latest["revision"].as_str().unwrap().to_owned(),
            request,
        )
        .unwrap();
        assert_eq!(completed, replay);
        assert!(completed["task"]["completedAt"].as_i64().is_some());
    }

    #[test]
    fn legacy_daily_writes_use_global_revision_and_receipts() {
        let db = db();
        let today = chrono::Local::now().date_naive().to_string();
        let initial = read_daily(&db, "rituals", None).unwrap();
        let request = Uuid::new_v4().to_string();
        let action = json!({"type":"saveHabit","id":null,"input":{"name":"Synthetic","description":"","category":"test","color":"lavender","icon":"star","startsOn":today,"endsOn":null,"weekdays":127,"restDays":0,"target":null,"unit":""}});
        let first = update_daily(
            &db,
            "rituals".into(),
            None,
            action.clone(),
            initial["revision"].as_str().unwrap().to_owned(),
            request.clone(),
        )
        .unwrap();
        let replay = update_daily(
            &db,
            "rituals".into(),
            None,
            action,
            initial["revision"].as_str().unwrap().to_owned(),
            request,
        )
        .unwrap();
        assert_eq!(first["revision"], replay["revision"]);
        assert_eq!(first["habits"], replay["habits"]);
        assert_eq!(first["habits"].as_array().unwrap().len(), 1);

        let stale = update_daily(
            &db,
            "rituals".into(),
            None,
            json!({"type":"logHabit","id":first["habits"][0]["id"],"day":today,"status":"complete","amount":null,"movedTo":null,"meditationId":null}),
            initial["revision"].as_str().unwrap().to_owned(),
            Uuid::new_v4().to_string(),
        );
        assert!(stale.is_err());
    }

    #[test]
    fn pwa_future_self_letter_writes_use_revisioned_receipts() {
        let db = db();
        let initial = dreamscape_data(&db).unwrap();
        let action = json!({
            "type":"saveLetter",
            "id":null,
            "title":"Synthetic letter",
            "body":"Synthetic private text",
            "writtenOn":chrono::Local::now().date_naive().to_string(),
            "readOn":null,
            "reminderMinute":null
        });
        let request = Uuid::new_v4().to_string();
        let first = update_dream_letter(
            &db,
            action.clone(),
            initial["revision"].as_str().unwrap().to_owned(),
            request.clone(),
        )
        .unwrap();
        let replay = update_dream_letter(
            &db,
            action,
            initial["revision"].as_str().unwrap().to_owned(),
            request,
        )
        .unwrap();
        assert_eq!(first, replay);
        assert_eq!(first["data"]["letters"].as_array().unwrap().len(), 1);
        assert_eq!(
            first["data"]["letters"][0]["body"],
            "Synthetic private text"
        );
        let id = first["data"]["letters"][0]["id"].as_str().unwrap();

        let stale = update_dream_letter(
            &db,
            json!({"type":"deleteLetter","id":id}),
            initial["revision"].as_str().unwrap().to_owned(),
            Uuid::new_v4().to_string(),
        );
        assert!(stale.is_err());
    }
}
