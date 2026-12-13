//! Shared academic writes: conservative snapshot CAS and atomic replay receipts.
use crate::{
    learning,
    storage::{self, Result, StorageError},
};
use rusqlite::{Connection, OptionalExtension, Transaction, TransactionBehavior, params};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

fn error(message: &'static str) -> StorageError {
    StorageError::Message(message)
}
pub(crate) fn hash(value: &Value) -> Result<String> {
    let bytes =
        serde_json::to_vec(value).map_err(|_| error("Could not prepare academic records."))?;
    Ok(Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect())
}

pub(crate) fn read(db: &Connection) -> Result<Value> {
    let mut data = serde_json::to_value(learning::snapshot(db)?)
        .map_err(|_| error("Could not read academic records."))?;
    let revision = hash(&data)?;
    data["revision"] = revision.into();
    Ok(data)
}

pub(crate) fn validate(action: &Value) -> Result<learning::Action> {
    let parsed: learning::Action =
        serde_json::from_value(action.clone()).map_err(|_| error("Invalid academic operation."))?;
    match &parsed {
        learning::Action::Save { attachment, .. } if attachment.is_some() => {
            return Err(error(
                "Upload certificate files through the protected attachment action.",
            ));
        }
        _ => {}
    }
    Ok(parsed)
}

pub(crate) fn upload_certificate_attachment(
    db: &Connection,
    action: Value,
    name: String,
    payload: String,
    expected_revision: String,
    request_id: String,
) -> Result<Value> {
    let attachment = learning::attachment_from_payload(name.clone(), &payload)?;
    let mut action = action;
    if action["id"].is_null() {
        action["id"] = request_id.clone().into();
    }
    let parsed = learning::action_with_attachment(action.clone(), attachment)?;
    checked(
        db,
        json!([action, name, payload, expected_revision]),
        &expected_revision,
        &request_id,
        read,
        |tx| {
            learning::apply_in_transaction(tx, parsed, &chrono::Local, storage::now()?)?;
            read(tx)
        },
    )
}

pub(crate) fn update(
    db: &Connection,
    action: Value,
    expected_revision: String,
    request_id: String,
) -> Result<Value> {
    let parsed = validate(&action)?;
    checked(
        db,
        serde_json::json!([action, expected_revision]),
        &expected_revision,
        &request_id,
        read,
        |tx| {
            learning::apply_in_transaction(tx, parsed, &chrono::Local, storage::now()?)?;
            read(tx)
        },
    )
}

pub(crate) fn checked(
    db: &Connection,
    fingerprint_input: Value,
    expected_revision: &str,
    request_id: &str,
    read: impl Fn(&Connection) -> Result<Value>,
    apply: impl FnOnce(&Connection) -> Result<Value>,
) -> Result<Value> {
    uuid::Uuid::parse_str(&request_id)
        .map_err(|_| error("Invalid academic request identifier."))?;
    if expected_revision.len() != 64 {
        return Err(error("Refresh academic records before saving."));
    }
    let fingerprint = hash(&fingerprint_input)?;
    let tx = Transaction::new_unchecked(db, TransactionBehavior::Immediate)?;
    let prior: Option<String> = tx
        .query_row(
            "SELECT fingerprint FROM academic_requests WHERE id=?1",
            [request_id],
            |row| row.get(0),
        )
        .optional()?;
    if let Some(prior) = prior {
        if prior != fingerprint {
            return Err(error(
                "This request identifier was already used for a different academic action. Close the editor and review the latest records.",
            ));
        }
        let result = read(&tx)?;
        tx.commit()?;
        return Ok(result);
    }
    let current_revision = read(&tx)?["revision"].as_str().map(str::to_owned);
    if current_revision.as_deref() != Some(expected_revision) {
        return Err(error(
            "Shared records changed on the server. Your draft is preserved. Refresh the latest records, then close and reopen this editor to resolve the conflict.",
        ));
    }
    let count: i64 = tx.query_row("SELECT count(*) FROM academic_requests", [], |row| {
        row.get(0)
    })?;
    if count >= 100_000 {
        return Err(error(
            "The workspace request receipt limit was reached. Existing requests can still be checked; new writes are paused to preserve retry safety.",
        ));
    }
    let result = apply(&tx)?;
    tx.execute(
        "INSERT INTO academic_requests(id,fingerprint,committed_at) VALUES(?1,?2,?3)",
        params![request_id, fingerprint, storage::now()?],
    )?;
    tx.commit()?;
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn key() -> crate::database_protection::KeySource {
        crate::database_protection::KeySource::Server(std::sync::Arc::new(
            crate::protection::Secret::new("b".repeat(64)),
        ))
    }
    fn apply(db: &Connection, action: Value) -> Value {
        update(
            db,
            action,
            read(db).unwrap()["revision"].as_str().unwrap().into(),
            uuid::Uuid::new_v4().to_string(),
        )
        .unwrap()
    }
    fn save(db: &Connection, entity: &str, input: Value) -> Value {
        apply(
            db,
            json!({"type":"save","id":null,"record":{"entity":entity,"input":input}}),
        )
    }
    fn course(title: &str) -> Value {
        json!({"title":title,"description":"","period":"2026","archived":false,"accent":"sage","icon":"lucide:book","emblem":"none"})
    }
    #[test]
    fn connected_certificate_attachment_is_atomic_validated_and_replay_safe() {
        use base64::Engine;
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("synthetic.sqlite3");
        let db = crate::database_protection::connect(&path, &key(), false).unwrap();
        let skill = save(
            &db,
            "skill",
            json!({"title":"Synthetic skill","category":"learning","description":"","goal":"","deadline":null,"weeklyMinutes":60,"archived":false}),
        )["skills"][0]["id"]
            .as_str()
            .unwrap()
            .to_owned();
        let certificate = save(
            &db,
            "certificate",
            json!({"skillId":skill,"title":"Synthetic certificate","issuer":"Synthetic","completedOn":"2026-01-01","verification":""}),
        );
        let certificate_id = certificate["certificates"][0]["id"]
            .as_str()
            .unwrap()
            .to_owned();
        let action = json!({
            "type":"save",
            "id":certificate_id,
            "record":{"entity":"certificate","input":{"skillId":skill,"title":"Synthetic certificate","issuer":"Synthetic","completedOn":"2026-01-01","verification":""}}
        });
        let payload =
            base64::engine::general_purpose::STANDARD.encode(b"%PDF-1.7\nSynthetic certificate");
        let revision = read(&db).unwrap()["revision"].as_str().unwrap().to_owned();
        let request_id = uuid::Uuid::new_v4().to_string();
        let first = upload_certificate_attachment(
            &db,
            action.clone(),
            "certificate.pdf".into(),
            payload.clone(),
            revision.clone(),
            request_id.clone(),
        )
        .unwrap();
        let replay = upload_certificate_attachment(
            &db,
            action.clone(),
            "certificate.pdf".into(),
            payload,
            revision,
            request_id.clone(),
        )
        .unwrap();
        assert_eq!(first["attachments"][0]["name"], "certificate.pdf");
        assert_eq!(replay["attachments"][0]["name"], "certificate.pdf");
        assert_eq!(
            db.query_row("SELECT count(*) FROM certificate_attachments", [], |row| {
                row.get::<_, i64>(0)
            })
            .unwrap(),
            1
        );

        let changed = base64::engine::general_purpose::STANDARD.encode(b"%PDF-1.7\nTampered");
        assert!(
            upload_certificate_attachment(
                &db,
                action,
                "certificate.pdf".into(),
                changed,
                read(&db).unwrap()["revision"].as_str().unwrap().into(),
                request_id,
            )
            .is_err()
        );
        assert_eq!(
            read(&db).unwrap()["attachments"][0]["name"],
            "certificate.pdf"
        );
    }

    #[test]
    fn encrypted_academic_crud_sessions_completion_and_metadata() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("synthetic.sqlite3");
        let db = crate::database_protection::connect(&path, &key(), false).unwrap();
        let data = save(&db, "course", course("Synthetic course"));
        let cid = data["courses"][0]["id"].clone();
        let data = save(
            &db,
            "subject",
            json!({"courseId":cid,"semesterId":null,"title":"Math","color":"lavender","icon":"book","examOn":null,"weeklyMinutes":60,"difficulty":"moderate","notes":"","resource":""}),
        );
        let subject = data["subjects"][0]["id"].clone();
        let data = save(&db, "unit", json!({"subjectId":subject,"title":"Algebra"}));
        let data = save(
            &db,
            "chapter",
            json!({"unitId":data["units"][0]["id"],"title":"Equations"}),
        );
        let input = json!({"chapterId":data["chapters"][0]["id"],"title":"Linear","difficulty":"easy","notes":"","estimatedMinutes":30,"revisionInterval":3,"reminderMinute":null,"completed":false});
        let data = save(&db, "topic", input.clone());
        let topic = data["topics"][0]["id"].clone();
        let mut completed = input;
        completed["completed"] = true.into();
        let data = apply(
            &db,
            json!({"type":"save","id":topic,"record":{"entity":"topic","input":completed}}),
        );
        assert_eq!(data["topics"][0]["completed"], true);
        assert!(data["topicSchedules"][0]["dueOn"].is_string());
        apply(
            &db,
            json!({"type":"revise","id":topic,"notes":"Synthetic review"}),
        );
        save(
            &db,
            "exam",
            json!({"subjectId":subject,"title":"Test","examOn":"2026-12-20","scope":"","status":"planned"}),
        );
        let now = storage::now().unwrap() - 60000;
        save(
            &db,
            "studySession",
            json!({"subjectId":subject,"topicId":topic,"startedAt":now-120000,"endedAt":now,"notes":""}),
        );
        let data = save(
            &db,
            "skill",
            json!({"title":"Rust","category":"Code","description":"","goal":"Learn","deadline":null,"weeklyMinutes":60,"archived":false}),
        );
        let skill = data["skills"][0]["id"].clone();
        let data = save(
            &db,
            "milestone",
            json!({"skillId":skill,"title":"Ownership","targetOn":null,"completed":true,"resource":"","notes":""}),
        );
        assert_eq!(data["milestones"][0]["completed"], true);
        save(
            &db,
            "practiceSession",
            json!({"skillId":skill,"startedAt":now-120000,"endedAt":now,"notes":""}),
        );
        save(
            &db,
            "certificate",
            json!({"skillId":skill,"title":"Course certificate","issuer":"Synthetic","completedOn":"2026-01-01","verification":""}),
        );
        drop(db);
        assert_ne!(&std::fs::read(&path).unwrap()[..16], b"SQLite format 3\0");
        let db = crate::database_protection::connect(&path, &key(), false).unwrap();
        let data = read(&db).unwrap();
        assert_eq!(data["studySessions"].as_array().unwrap().len(), 1);
        assert_eq!(data["practiceSessions"].as_array().unwrap().len(), 1);
        assert_eq!(data["certificates"].as_array().unwrap().len(), 1);
        apply(&db, json!({"type":"delete","entity":"course","id":cid}));
        assert!(read(&db).unwrap()["topics"].as_array().unwrap().is_empty());
    }

    #[test]
    fn two_connections_reject_stale_writes_and_replay_receipts_survive_reopen() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("synthetic.sqlite3");
        let first = crate::database_protection::connect(&path, &key(), false).unwrap();
        let second = crate::database_protection::connect(&path, &key(), false).unwrap();
        let revision = read(&second).unwrap()["revision"]
            .as_str()
            .unwrap()
            .to_owned();
        let id = uuid::Uuid::new_v4().to_string();
        let action =
            json!({"type":"save","id":null,"record":{"entity":"course","input":course("Shared")}});
        update(&first, action.clone(), revision.clone(), id.clone()).unwrap();
        assert!(
            update(
                &second,
                action.clone(),
                revision.clone(),
                uuid::Uuid::new_v4().to_string()
            )
            .is_err()
        );
        update(&second, action.clone(), revision.clone(), id.clone()).unwrap();
        assert_eq!(
            read(&first).unwrap()["courses"].as_array().unwrap().len(),
            1
        );
        drop(first);
        drop(second);
        let db = crate::database_protection::connect(&path, &key(), false).unwrap();
        update(&db, action, revision, id).unwrap();
        assert_eq!(read(&db).unwrap()["courses"].as_array().unwrap().len(), 1);
        // Abort receipt insertion after the domain write: both must roll back.
        db.execute_batch("CREATE TEMP TRIGGER abort_receipt BEFORE INSERT ON academic_requests BEGIN SELECT RAISE(ABORT,'synthetic interruption'); END;").unwrap();
        let revision = read(&db).unwrap()["revision"].as_str().unwrap().to_owned();
        assert!(update(&db,json!({"type":"save","id":null,"record":{"entity":"course","input":course("Rolled back")}}),revision,uuid::Uuid::new_v4().to_string()).is_err());
        assert_eq!(read(&db).unwrap()["courses"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn connected_media_and_unrelated_operations_are_rejected() {
        let action = json!({"type":"save","id":null,"record":{"entity":"course","input":course("Blocked")},"attachment":{"name":"private.pdf","data":[1]}});
        assert!(validate(&action).is_err());
        assert!(validate(&json!({"type":"saveReflection","body":"private"})).is_err());
        assert!(
            validate(
                &json!({"type":"clearPracticeReminder","id":uuid::Uuid::new_v4().to_string()})
            )
            .is_ok()
        );
    }
}
