use crate::storage::{self, Result, StorageError};
use rusqlite::{Connection, Transaction, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[cfg(test)]
mod tests;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Preferences {
    scene: String,
    animation: String,
    reduced_motion: bool,
    ambience: String,
    volume: u32,
    breath_seconds: u32,
    breath_cues: bool,
    comfort_messages: bool,
    personal_message: String,
    retain_journal: bool,
    journal_previews: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct JournalEntry {
    id: String,
    title: String,
    body: String,
    mood: Option<String>,
    source: String,
    created_at: i64,
    updated_at: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ShelfEntry {
    id: String,
    kind: String,
    title: String,
    body: String,
    attribution: String,
    favorite: bool,
}

#[derive(Serialize)]
pub struct Snapshot {
    preferences: Preferences,
    journal: Vec<JournalEntry>,
    shelf: Vec<ShelfEntry>,
}

#[derive(Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Action {
    SaveThought {
        body: String,
    },
    SaveJournal {
        id: Option<String>,
        title: String,
        body: String,
        mood: Option<String>,
    },
    DeleteJournal {
        id: String,
    },
    SaveShelf {
        id: Option<String>,
        kind: String,
        title: String,
        body: String,
        attribution: String,
    },
    FavoriteShelf {
        id: String,
        favorite: bool,
    },
    DeleteShelf {
        id: String,
    },
    Preferences {
        input: Preferences,
    },
}

fn snapshot(db: &Connection) -> Result<Snapshot> {
    let preferences = db.query_row(
        "SELECT scene,animation,reduced_motion,ambience,volume,breath_seconds,breath_cues,comfort_messages,personal_message,retain_journal,journal_previews
         FROM comfort_settings WHERE singleton=1", [], |r| Ok(Preferences {
            scene:r.get(0)?, animation:r.get(1)?, reduced_motion:r.get(2)?, ambience:r.get(3)?,
            volume:r.get(4)?, breath_seconds:r.get(5)?, breath_cues:r.get(6)?, comfort_messages:r.get(7)?,
            personal_message:r.get(8)?, retain_journal:r.get(9)?, journal_previews:r.get(10)?,
        }))?;
    let journal = db.prepare("SELECT id,title,body,mood,source,created_at,updated_at FROM comfort_journal ORDER BY updated_at DESC,id")?
        .query_map([], |r| Ok(JournalEntry { id:r.get(0)?,title:r.get(1)?,body:r.get(2)?,mood:r.get(3)?,
            source:r.get(4)?,created_at:r.get(5)?,updated_at:r.get(6)? }))?
        .collect::<rusqlite::Result<_>>()?;
    let shelf = db.prepare("SELECT id,kind,title,body,attribution,favorite FROM comfort_shelf ORDER BY favorite DESC,updated_at DESC,id")?
        .query_map([], |r| Ok(ShelfEntry { id:r.get(0)?,kind:r.get(1)?,title:r.get(2)?,body:r.get(3)?,
            attribution:r.get(4)?,favorite:r.get(5)? }))?
        .collect::<rusqlite::Result<_>>()?;
    Ok(Snapshot {
        preferences,
        journal,
        shelf,
    })
}

fn valid_text(text: &str, limit: usize, required: bool, multiline: bool) -> bool {
    (!required || !text.is_empty())
        && text.chars().count() <= limit
        && !text
            .chars()
            .any(|c| c.is_control() && !(multiline && matches!(c, '\n' | '\r' | '\t')))
}

fn validate_id(id: &str) -> Result<()> {
    Uuid::parse_str(id)
        .map_err(|_| StorageError::Message("Invalid Little Star record identifier."))?;
    Ok(())
}

fn updated(changed: usize) -> Result<()> {
    if changed == 0 {
        return Err(StorageError::Message(
            "This Little Star item no longer exists.",
        ));
    }
    Ok(())
}

fn save_journal(
    db: &Connection,
    id: Option<String>,
    title: &str,
    body: &str,
    mood: Option<&str>,
    source: &'static str,
    now: i64,
) -> Result<()> {
    let title = title.trim();
    let body = body.trim();
    if !valid_text(title, 120, false, false) || !valid_text(body, 4000, true, true) {
        return Err(StorageError::Message(
            "Enter a reflection of 1 to 4,000 characters and a title up to 120 characters.",
        ));
    }
    if mood.is_some_and(|value| {
        !matches!(
            value,
            "calm" | "steady" | "restless" | "tired" | "low" | "bright"
        )
    }) {
        return Err(StorageError::Message(
            "Choose a listed mood or leave it blank.",
        ));
    }
    if let Some(id) = id {
        validate_id(&id)?;
        updated(db.execute(
            "UPDATE comfort_journal SET title=?2,body=?3,mood=?4,updated_at=?5 WHERE id=?1",
            params![id, title, body, mood, now],
        )?)?;
    } else {
        db.execute(
            "INSERT INTO comfort_journal (id,title,body,mood,source,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6,?6)",
            params![Uuid::new_v4().to_string(),title,body,mood,source,now],
        )?;
    }
    Ok(())
}

fn apply(db: &Connection, action: Action, now: i64) -> Result<()> {
    match action {
        Action::SaveThought { body } => {
            save_journal(db, None, "Released thought", &body, None, "thought", now)?
        }
        Action::SaveJournal {
            id,
            title,
            body,
            mood,
        } => save_journal(db, id, &title, &body, mood.as_deref(), "journal", now)?,
        Action::DeleteJournal { id } => {
            validate_id(&id)?;
            updated(db.execute("DELETE FROM comfort_journal WHERE id=?1", [id])?)?;
        }
        Action::SaveShelf {
            id,
            kind,
            title,
            body,
            attribution,
        } => {
            let title = title.trim();
            let body = body.trim();
            let attribution = attribution.trim();
            if !matches!(
                kind.as_str(),
                "affirmation" | "message" | "note" | "quote" | "activity"
            ) || !valid_text(title, 120, true, false)
                || !valid_text(body, 2000, true, true)
                || !valid_text(attribution, 120, false, false)
                || (kind != "quote" && !attribution.is_empty())
            {
                return Err(StorageError::Message(
                    "Choose a shelf type, a title up to 120 characters, and text up to 2,000 characters.",
                ));
            }
            if let Some(id) = id {
                validate_id(&id)?;
                updated(db.execute("UPDATE comfort_shelf SET kind=?2,title=?3,body=?4,attribution=?5,updated_at=?6 WHERE id=?1",
                    params![id,kind,title,body,attribution,now])?)?;
            } else {
                db.execute("INSERT INTO comfort_shelf (id,kind,title,body,attribution,favorite,created_at,updated_at)
                    VALUES (?1,?2,?3,?4,?5,0,?6,?6)",params![Uuid::new_v4().to_string(),kind,title,body,attribution,now])?;
            }
        }
        Action::FavoriteShelf { id, favorite } => {
            validate_id(&id)?;
            updated(db.execute(
                "UPDATE comfort_shelf SET favorite=?2 WHERE id=?1",
                params![id, favorite],
            )?)?;
        }
        Action::DeleteShelf { id } => {
            validate_id(&id)?;
            updated(db.execute("DELETE FROM comfort_shelf WHERE id=?1", [id])?)?;
        }
        Action::Preferences { input } => {
            if !matches!(input.scene.as_str(), "moonlit" | "dusk" | "midnight")
                || !matches!(input.animation.as_str(), "soft" | "subtle" | "still")
                || !matches!(
                    input.ambience.as_str(),
                    "none" | "rain" | "forest" | "ocean" | "wind" | "night"
                )
                || input.volume > 100
                || !(3..=10).contains(&input.breath_seconds)
                || !valid_text(input.personal_message.trim(), 240, false, false)
            {
                return Err(StorageError::Message(
                    "Check the animation, sound, breathing, and comfort message settings.",
                ));
            }
            db.execute("UPDATE comfort_settings SET scene=?1,animation=?2,reduced_motion=?3,ambience=?4,volume=?5,
                breath_seconds=?6,breath_cues=?7,comfort_messages=?8,personal_message=?9,retain_journal=?10,journal_previews=?11 WHERE singleton=1",
                params![input.scene,input.animation,input.reduced_motion,input.ambience,input.volume,input.breath_seconds,
                    input.breath_cues,input.comfort_messages,input.personal_message.trim(),input.retain_journal,input.journal_previews])?;
        }
    }
    Ok(())
}

pub fn update(db: &Connection, action: Option<Action>) -> Result<Snapshot> {
    let Some(action) = action else {
        return snapshot(db);
    };
    let tx = Transaction::new_unchecked(db, TransactionBehavior::Immediate)?;
    apply(&tx, action, storage::now()?)?;
    let data = snapshot(&tx)?;
    tx.commit()?;
    Ok(data)
}
