//! Immutable ordinary completion metadata. Active timers and private check-ins
//! are deliberately outside this transport.
use crate::{
    academic, focus, learning,
    storage::{self, Result, StorageError},
};
use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Completed {
    pub kind: String,
    pub id: String,
    pub duration_minutes: i64,
    pub started_at: i64,
    pub completed_at: i64,
    pub task_id: Option<String>,
    pub subject_id: Option<String>,
    pub topic_id: Option<String>,
    pub skill_id: Option<String>,
}

fn error() -> StorageError {
    StorageError::Message(
        "Invalid ordinary session completion. Private check-ins cannot be shared.",
    )
}

pub(crate) fn validate(record: &Completed, now: i64) -> Result<()> {
    for id in [
        Some(&record.id),
        record.task_id.as_ref(),
        record.subject_id.as_ref(),
        record.topic_id.as_ref(),
        record.skill_id.as_ref(),
    ]
    .into_iter()
    .flatten()
    {
        if uuid::Uuid::parse_str(id).map_err(|_| error())?.to_string() != *id {
            return Err(error());
        }
    }
    if !matches!(record.kind.as_str(), "focus" | "meditation")
        || !(1..=180).contains(&record.duration_minutes)
        || record.started_at < 0
        || record.completed_at > now
        || record
            .completed_at
            .checked_sub(record.started_at)
            .is_none_or(|elapsed| elapsed < record.duration_minutes * 60_000)
        || (record.kind == "meditation"
            && [
                record.task_id.as_ref(),
                record.subject_id.as_ref(),
                record.topic_id.as_ref(),
                record.skill_id.as_ref(),
            ]
            .iter()
            .any(|id| id.is_some()))
    {
        return Err(error());
    }
    Ok(())
}

pub(crate) fn read(db: &Connection, kind: &str, days: [i64; 8], page: i64) -> Result<Value> {
    match kind {
        "focus" => serde_json::to_value(focus::history(db, days, page)?).map_err(|_| error()),
        "meditation" => {
            // Explicit projection: never load mood fields into the transport.
            let mut query=db.prepare("SELECT id,duration_minutes,started_at,completed_at FROM meditation_sessions ORDER BY completed_at DESC,id")?;
            let rows=query.query_map([],|r|Ok(json!({"id":r.get::<_,String>(0)?,"durationMinutes":r.get::<_,i64>(1)?,"startedAt":r.get::<_,i64>(2)?,"completedAt":r.get::<_,i64>(3)?})))?.collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(json!({"sessions":rows}))
        }
        _ => Err(error()),
    }
}

pub(crate) fn complete(db: &Connection, record: Completed) -> Result<Value> {
    validate(&record, storage::now()?)?;
    let fingerprint = json!(["ordinary-session-v1", record]);
    let revision = academic::hash(&json!(["immutable-completion", record.kind, record.id]))?;
    // Immutable creation is independent of unrelated history changes. The stable
    // session UUID is also its receipt UUID; changed payloads cannot replay it.
    let result =
        || Ok(json!({"revision":revision,"id":record.id,"kind":record.kind,"confirmed":true}));
    academic::checked(
        db,
        fingerprint,
        &revision,
        &record.id,
        |_| result(),
        |tx| {
            if record.kind == "focus" {
                if let Some(id) = &record.task_id {
                    if !tx.query_row(
                        "SELECT EXISTS(SELECT 1 FROM tasks WHERE id=?1)",
                        [id],
                        |r| r.get::<_, bool>(0),
                    )? {
                        return Err(StorageError::Message(
                            "The linked task no longer exists. Keep this pending session until its association can be reviewed.",
                        ));
                    }
                }
                learning::validate_focus(
                    tx,
                    record.subject_id.as_deref(),
                    record.topic_id.as_deref(),
                    record.skill_id.as_deref(),
                )?;
                // No secondary study/practice row: academic summaries already derive
                // linked activity from focus_sessions. Stars derive from row count.
                tx.execute("INSERT INTO focus_sessions(id,task_id,duration_minutes,completed_at,subject_id,topic_id,skill_id,started_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)",params![record.id,record.task_id,record.duration_minutes,record.completed_at,record.subject_id,record.topic_id,record.skill_id,record.started_at])?;
            } else {
                tx.execute("INSERT INTO meditation_sessions(id,duration_minutes,started_at,completed_at) VALUES(?1,?2,?3,?4)",params![record.id,record.duration_minutes,record.started_at,record.completed_at])?;
            }
            result()
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn linked_focus_uses_one_academic_source_and_receipt_replays_after_association_deletion() {
        let db = storage::open(std::path::Path::new(":memory:")).unwrap();
        let skill = uuid::Uuid::new_v4().to_string();
        db.execute("INSERT INTO skills(id,title,category,description,goal,weekly_minutes,archived) VALUES(?1,'Synthetic','Learning','','',60,0)",[&skill]).unwrap();
        let mut record = sample("focus");
        record.skill_id = Some(skill.clone());
        complete(&db, record.clone()).unwrap();
        complete(&db, record.clone()).unwrap();
        let data = serde_json::to_value(learning::snapshot(&db).unwrap()).unwrap();
        assert_eq!(data["focusSessions"].as_array().unwrap().len(), 1);
        assert!(data["practiceSessions"].as_array().unwrap().is_empty());
        db.execute("DELETE FROM skills WHERE id=?1", [skill])
            .unwrap();
        complete(&db, record).unwrap();
        assert_eq!(
            db.query_row("SELECT count(*) FROM focus_sessions", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            1
        );
    }
    fn sample(kind: &str) -> Completed {
        let end = storage::now().unwrap() - 1000;
        Completed {
            kind: kind.into(),
            id: uuid::Uuid::new_v4().to_string(),
            duration_minutes: 1,
            started_at: end - 60_000,
            completed_at: end,
            task_id: None,
            subject_id: None,
            topic_id: None,
            skill_id: None,
        }
    }
    #[test]
    fn encrypted_two_client_replay_survives_restart_and_does_not_duplicate_rewards() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("synthetic.sqlite3");
        let key = crate::database_protection::KeySource::Server(std::sync::Arc::new(
            crate::protection::Secret::new("c".repeat(64)),
        ));
        let first = crate::database_protection::connect(&path, &key, false).unwrap();
        let second = crate::database_protection::connect(&path, &key, false).unwrap();
        for kind in ["focus", "meditation"] {
            let record = sample(kind);
            complete(&first, record.clone()).unwrap();
            complete(&second, record.clone()).unwrap();
            let mut changed = record.clone();
            changed.duration_minutes = 2;
            changed.started_at -= 60000;
            assert!(complete(&second, changed).is_err());
        }
        assert_eq!(
            first
                .query_row("SELECT count(*) FROM focus_sessions", [], |r| r
                    .get::<_, i64>(0))
                .unwrap(),
            1
        );
        assert_eq!(
            read(&second, "meditation", [0; 8], 0).unwrap()["sessions"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
        drop(first);
        drop(second);
        assert_ne!(&std::fs::read(&path).unwrap()[..16], b"SQLite format 3\0");
        let reopened = crate::database_protection::connect(&path, &key, false).unwrap();
        assert_eq!(
            reopened
                .query_row("SELECT count(*) FROM academic_requests", [], |r| r
                    .get::<_, i64>(0))
                .unwrap(),
            2
        );
    }
    #[test]
    fn rejects_private_fields_invalid_associations_and_rolls_back_receipt_failure() {
        let db = storage::open(std::path::Path::new(":memory:")).unwrap();
        let record = sample("meditation");
        let mut noncanonical = record.clone();
        noncanonical.id = "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA".into();
        assert!(validate(&noncanonical, storage::now().unwrap()).is_err());
        let mut private = serde_json::to_value(&record).unwrap();
        private["moodBefore"] = "low".into();
        assert!(serde_json::from_value::<Completed>(private).is_err());
        let mut linked = sample("focus");
        linked.task_id = Some(uuid::Uuid::new_v4().to_string());
        assert!(complete(&db, linked).is_err());
        db.execute_batch("CREATE TEMP TRIGGER interrupted BEFORE INSERT ON academic_requests BEGIN SELECT RAISE(ABORT,'synthetic interruption'); END;").unwrap();
        assert!(complete(&db, record.clone()).is_err());
        assert_eq!(
            read(&db, "meditation", [0; 8], 0).unwrap()["sessions"],
            json!([])
        );
        db.execute_batch("DROP TRIGGER interrupted;").unwrap();
        complete(&db, record.clone()).unwrap();
        complete(&db, record).unwrap();
        assert_eq!(
            read(&db, "meditation", [0; 8], 0).unwrap()["sessions"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
    }
}
