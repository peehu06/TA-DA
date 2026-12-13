//! Workspace schedules use CAS; notification permission and native delivery do not.
use crate::{
    academic, reminders,
    storage::{self, Result, StorageError},
};
use rusqlite::Connection;
use serde::Deserialize;
use serde_json::{Value, json};

enum ProtectedAction {
    Reminder(reminders::Action),
    MeditationReminder { enabled: bool, minute: u32 },
}

pub(crate) fn read(db: &Connection) -> Result<Value> {
    let mut data = serde_json::to_value(reminders::snapshot(db)?)
        .map_err(|_| StorageError::Message("Could not read reminders."))?;
    // Sound is device-specific. Do not expose or overwrite the server's native
    // delivery preference through a connected client's schedule editor.
    data["settings"]["sound"] = Value::Null;
    data["meditationReminder"] = crate::meditation::reminder_settings(db)?;
    data["revision"] = academic::hash(&data)?.into();
    data["scheduleTimezone"] = chrono::Local::now().offset().to_string().into();
    Ok(data)
}
fn parse_action(action: &Value) -> Result<ProtectedAction> {
    let parsed = if action["type"] == "meditationReminder" {
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase", deny_unknown_fields)]
        struct MeditationReminder {
            #[serde(rename = "type")]
            operation: String,
            enabled: bool,
            minute: u32,
        }
        let input = serde_json::from_value::<MeditationReminder>(action.clone())
            .map_err(|_| StorageError::Message("Invalid meditation reminder operation."))?;
        if input.operation != "meditationReminder" {
            return Err(StorageError::Message(
                "Invalid meditation reminder operation.",
            ));
        }
        ProtectedAction::MeditationReminder {
            enabled: input.enabled,
            minute: input.minute,
        }
    } else {
        ProtectedAction::Reminder(
            serde_json::from_value::<reminders::Action>(action.clone())
                .map_err(|_| StorageError::Message("Invalid reminder operation."))?,
        )
    };
    if matches!(&parsed,ProtectedAction::Reminder(reminders::Action::Settings{input}) if input.sound.is_some())
    {
        return Err(StorageError::Message(
            "Notification sound is a device preference. Shared changes may only update scheduling settings.",
        ));
    }
    Ok(parsed)
}
pub(crate) fn validate(action: &Value) -> Result<()> {
    parse_action(action).map(|_| ())
}
pub(crate) fn update(
    db: &Connection,
    action: Value,
    revision: String,
    id: String,
) -> Result<Value> {
    let parsed = parse_action(&action)?;
    academic::checked(
        db,
        json!(["shared-reminders", action, revision]),
        &revision,
        &id,
        read,
        |tx| {
            match parsed {
                ProtectedAction::Reminder(action) => {
                    reminders::apply_in_transaction(tx, action, &chrono::Local, storage::now()?)?;
                }
                ProtectedAction::MeditationReminder { enabled, minute } => {
                    crate::meditation::apply_shared_reminder(
                        tx,
                        enabled,
                        minute,
                        &chrono::Local,
                        storage::now()?,
                    )?
                }
            }
            read(tx)
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    fn mutate(db: &Connection, action: Value) -> Value {
        update(
            db,
            action,
            read(db).unwrap()["revision"].as_str().unwrap().into(),
            uuid::Uuid::new_v4().to_string(),
        )
        .unwrap()
    }
    #[test]
    fn two_clients_reject_stale_reminders_and_replay_completion_without_advancing_twice() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("synthetic.sqlite3");
        let key = crate::database_protection::KeySource::Server(std::sync::Arc::new(
            crate::protection::Secret::new("d".repeat(64)),
        ));
        let a = crate::database_protection::connect(&path, &key, false).unwrap();
        let b = crate::database_protection::connect(&path, &key, false).unwrap();
        for repeat in ["once", "daily", "weekly"] {
            let original = read(&b).unwrap()["revision"].as_str().unwrap().to_owned();
            let data = mutate(
                &a,
                json!({"type":"save","id":null,"input":{"title":"Synthetic reminder","description":"","kind":"water","repeat":repeat,"weekdays":5,"localDate":"2099-01-01","localMinute":600}}),
            );
            let id = data["reminders"]
                .as_array()
                .unwrap()
                .iter()
                .find(|r| r["repeat"] == repeat)
                .unwrap()["id"]
                .clone();
            assert!(
                update(
                    &b,
                    json!({"type":"delete","id":id}),
                    original,
                    uuid::Uuid::new_v4().to_string()
                )
                .is_err()
            );
            let revision = read(&b).unwrap()["revision"].as_str().unwrap().to_owned();
            let request = uuid::Uuid::new_v4().to_string();
            let action = json!({"type":"completeNext","id":id});
            let saved = update(&a, action.clone(), revision.clone(), request.clone()).unwrap();
            let replay = update(&b, action, revision, request).unwrap();
            assert_eq!(saved["history"], replay["history"]);
            assert_eq!(saved["reminders"], replay["reminders"]);
            if repeat != "once" {
                mutate(&a, json!({"type":"toggle","id":id,"enabled":false}));
                let data = mutate(&b, json!({"type":"toggle","id":id,"enabled":true}));
                assert!(
                    data["reminders"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .find(|r| r["id"] == id)
                        .unwrap()["nextAt"]
                        .is_number()
                );
            }
            mutate(&a, json!({"type":"delete","id":id}));
            assert!(
                read(&b).unwrap()["reminders"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .all(|r| r["id"] != id)
            );
        }
    }
    #[test]
    fn quiet_hours_use_revision_protection_and_shared_settings_never_change_device_sound() {
        let db = storage::open(std::path::Path::new(":memory:")).unwrap();
        let mut input = read(&db).unwrap()["settings"].clone();
        input["quietEnabled"] = true.into();
        input["quietStart"] = 1320.into();
        input["quietEnd"] = 420.into();
        let data = mutate(&db, json!({"type":"settings","input":input}));
        assert_eq!(data["settings"]["quietEnabled"], true);
        assert_eq!(
            db.query_row(
                "SELECT sound FROM reminder_settings WHERE singleton=1",
                [],
                |r| r.get::<_, String>(0)
            )
            .unwrap(),
            "system"
        );
        input["sound"] = "silent".into();
        assert!(validate(&json!({"type":"settings","input":input})).is_err());
    }

    #[test]
    fn meditation_schedule_is_a_protected_reminder_and_contains_no_private_checkin_fields() {
        let db = storage::open(std::path::Path::new(":memory:")).unwrap();
        let action = json!({"type":"meditationReminder","enabled":true,"minute":720});
        let revision = read(&db).unwrap()["revision"].as_str().unwrap().to_owned();
        let request = uuid::Uuid::new_v4().to_string();
        update(&db, action.clone(), revision.clone(), request.clone()).unwrap();
        let replay = update(&db, action, revision, request).unwrap();
        assert_eq!(replay["reminders"].as_array().unwrap().len(), 1);
        assert_eq!(
            replay["meditationReminder"]["id"],
            replay["reminders"][0]["id"]
        );
        assert_eq!(replay["meditationReminder"]["minute"], 720);
        assert!(replay.get("moodBefore").is_none());
        assert!(replay.get("moodAfter").is_none());
        let id = replay["meditationReminder"]["id"]
            .as_str()
            .unwrap()
            .to_owned();
        let next_revision = replay["revision"].as_str().unwrap().to_owned();
        let disabled = update(
            &db,
            json!({"type":"meditationReminder","enabled":false,"minute":720}),
            next_revision,
            uuid::Uuid::new_v4().to_string(),
        )
        .unwrap();
        assert_eq!(disabled["meditationReminder"]["id"], Value::Null);
        assert_eq!(
            db.query_row("SELECT next_at FROM reminders WHERE id=?1", [id], |r| {
                r.get::<_, Option<i64>>(0)
            })
            .unwrap(),
            None
        );
    }
}
