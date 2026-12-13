//! Ordinary daily-life transport. Private content and media remain server-side.
use crate::{
    academic, planner, rituals,
    storage::{self, Result, StorageError},
};
use rusqlite::{Connection, OptionalExtension};
use serde_json::Value;

#[cfg(test)]
mod tests;

fn error(message: &'static str) -> StorageError {
    StorageError::Message(message)
}

pub(crate) fn validate(domain: &str, action: &Value) -> Result<()> {
    if contains_private_text(action) {
        return Err(error(
            "Private notes and reflections are unavailable in Connected Workspace. No private text was saved.",
        ));
    }
    match domain {
        "rituals" => {
            let parsed: rituals::Action = serde_json::from_value(action.clone())
                .map_err(|_| error("Invalid ritual operation."))?;
            match parsed {
                rituals::Action::SaveImage { kind, .. }
                | rituals::Action::RemoveImage { kind, .. }
                    if kind != rituals::Kind::Book =>
                {
                    return Err(error(
                        "Only Reading Shelf book covers can be shared in Connected Workspace.",
                    ));
                }
                _ => {}
            }
        }
        "planner" => {
            let parsed: planner::Action = serde_json::from_value(action.clone())
                .map_err(|_| error("Invalid planner operation."))?;
            if matches!(parsed, planner::Action::SaveReflection { .. }) {
                return Err(error(
                    "Private reflections are unavailable in Connected Workspace.",
                ));
            }
        }
        _ => return Err(error("This daily-life area is unavailable.")),
    }
    Ok(())
}

fn contains_private_text(value: &Value) -> bool {
    match value {
        Value::Object(map) => map.iter().any(|(key, value)| {
            (matches!(key.as_str(), "notes" | "body")
                && value.as_str().is_none_or(|text| !text.is_empty()))
                || contains_private_text(value)
        }),
        Value::Array(rows) => rows.iter().any(contains_private_text),
        _ => false,
    }
}

fn redact(value: &mut Value) {
    redact_with_book_covers(value, false);
}

fn redact_with_book_covers(value: &mut Value, book_covers: bool) {
    match value {
        Value::Object(map) => {
            for (key, value) in map.iter_mut() {
                match key.as_str() {
                    "notes" | "body" => *value = "".into(),
                    "reflections" | "meditationSources" => *value = serde_json::json!([]),
                    "imageId" if !book_covers => *value = Value::Null,
                    "books" => redact_with_book_covers(value, true),
                    _ => redact_with_book_covers(value, book_covers),
                }
            }
        }
        Value::Array(rows) => {
            for row in rows {
                redact_with_book_covers(row, book_covers);
            }
        }
        _ => {}
    }
}

fn finish(db: &Connection, domain: &str, mut data: Value) -> Result<Value> {
    redact(&mut data);
    let mut basis = data.clone();
    if let Some(map) = basis.as_object_mut() {
        map.remove("selected");
    }
    if domain == "planner" {
        // A caller may reference a child from any plan. Protect all ordinary
        // plan records, independently of the currently selected view.
        let now = storage::now()?;
        let overview = planner::update(db, None, None, &chrono::Local, now)?;
        let mut plans = Vec::new();
        for row in overview["plans"].as_array().into_iter().flatten() {
            if let Some(id) = row["id"].as_str() {
                let mut plan = planner::update(db, Some(id.to_owned()), None, &chrono::Local, now)?;
                redact(&mut plan);
                plans.push(plan);
            }
        }
        basis = serde_json::json!([overview["today"], plans]);
    }
    data["revision"] = academic::hash(&basis)?.into();
    Ok(data)
}

pub(crate) fn read(db: &Connection, domain: &str, selected: Option<String>) -> Result<Value> {
    let now = storage::now()?;
    match domain {
        "rituals" => finish(
            db,
            domain,
            serde_json::to_value(rituals::update(db, None, &chrono::Local, now)?)
                .map_err(|_| error("Could not read rituals."))?,
        ),
        "planner" => finish(
            db,
            domain,
            planner::update(db, selected, None, &chrono::Local, now)?,
        ),
        _ => Err(error("This daily-life area is unavailable.")),
    }
}

// An ordinary metadata edit must never blank a private field omitted by the client.
fn preserve_notes(db: &Connection, domain: &str, action: &mut Value) -> Result<()> {
    let kind = action["type"].as_str().unwrap_or_default().to_owned();
    if domain == "rituals" && kind == "saveMilestone" {
        if let Some(id) = action["id"].as_str() {
            let owner = db
                .query_row(
                    "SELECT hobby_id FROM ritual_milestones WHERE id=?1",
                    [id],
                    |r| r.get::<_, String>(0),
                )
                .optional()?;
            if owner.as_deref() != action["hobbyId"].as_str() {
                return Err(error(
                    "This milestone no longer belongs to the selected hobby.",
                ));
            }
        }
    }
    if domain == "planner" && kind == "saveProgress" {
        if let Some(id) = action["id"].as_str() {
            let owner = db
                .query_row("SELECT goal_id FROM plan_progress WHERE id=?1", [id], |r| {
                    r.get::<_, String>(0)
                })
                .optional()?;
            if owner.is_some() && owner.as_deref() != action["goalId"].as_str() {
                return Err(error("This progress identifier belongs to another goal."));
            }
        }
    }
    if domain == "rituals" && kind == "logSession" {
        if let Some(id) = action["id"].as_str() {
            let prior: Option<(Option<String>, Option<String>, String, u32, u32)> = db
                .query_row(
                    "SELECT book_id,hobby_id,day,minutes,pages FROM ritual_sessions WHERE id=?1",
                    [id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
                )
                .optional()?;
            if let Some((book, hobby, day, minutes, pages)) = prior {
                let owner = if action["kind"] == "book" {
                    book
                } else {
                    hobby
                };
                if owner.as_deref() != action["ownerId"].as_str()
                    || Some(day.as_str()) != action["day"].as_str()
                    || (action["focusId"].is_null()
                        && Some(minutes as u64) != action["minutes"].as_u64())
                    || Some(pages as u64) != action["pages"].as_u64()
                {
                    return Err(error(
                        "This session identifier is already in use. Review the saved session before retrying.",
                    ));
                }
            }
        }
    }
    let table = match (domain, kind.as_str()) {
        ("rituals", "saveBook") => Some(("ritual_books", true)),
        ("rituals", "saveHobby") => Some(("ritual_hobbies", true)),
        ("rituals", "logSession") => Some(("ritual_sessions", false)),
        ("rituals", "saveMilestone") => Some(("ritual_milestones", false)),
        ("planner", "saveProgress") => Some(("plan_progress", false)),
        ("planner", "saveActivity") => Some(("plan_activities", true)),
        ("planner", "saveMilestone") => Some(("plan_milestones", true)),
        _ => None,
    };
    if let Some((table, nested)) = table {
        let notes = match action["id"].as_str() {
            Some(id) => db
                .query_row(
                    &format!("SELECT notes FROM {table} WHERE id=?1"),
                    [id],
                    |row| row.get::<_, String>(0),
                )
                .optional()?
                .unwrap_or_default(),
            None => String::new(),
        };
        if nested {
            action["input"]["notes"] = notes.into();
        } else {
            action["notes"] = notes.into();
        }
    }
    if domain == "planner" && kind == "saveDay" {
        let notes = db
            .query_row(
                "SELECT notes FROM plan_days WHERE plan_id=?1 AND day=?2",
                rusqlite::params![action["planId"].as_str(), action["day"].as_str()],
                |row| row.get::<_, String>(0),
            )
            .optional()?
            .unwrap_or_default();
        action["notes"] = notes.into();
    }
    Ok(())
}

pub(crate) fn update(
    db: &Connection,
    domain: &str,
    selected: Option<String>,
    action: Value,
    expected_revision: String,
    request_id: String,
) -> Result<Value> {
    validate(domain, &action)?;
    let fingerprint = serde_json::json!([domain, selected, action, expected_revision]);
    academic::checked(
        db,
        fingerprint,
        &expected_revision,
        &request_id,
        |db| read(db, domain, selected.clone()),
        |db| {
            let mut action = action;
            preserve_notes(db, domain, &mut action)?;
            let now = storage::now()?;
            match domain {
                "rituals" => finish(
                    db,
                    domain,
                    serde_json::to_value(rituals::apply_in_transaction(
                        db,
                        serde_json::from_value(action)
                            .map_err(|_| error("Invalid ritual operation."))?,
                        &chrono::Local,
                        now,
                    )?)
                    .map_err(|_| error("Could not read rituals."))?,
                ),
                "planner" => finish(
                    db,
                    domain,
                    planner::apply_in_transaction(
                        db,
                        selected.clone(),
                        serde_json::from_value(action)
                            .map_err(|_| error("Invalid planner operation."))?,
                        &chrono::Local,
                        now,
                    )?,
                ),
                _ => Err(error("This daily-life area is unavailable.")),
            }
        },
    )
}
