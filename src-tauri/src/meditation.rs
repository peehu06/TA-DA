use crate::{
    reminders,
    storage::{Result, StorageError},
};
use chrono::{DateTime, TimeZone, Utc};
use rusqlite::{Connection, OptionalExtension, Transaction, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[cfg(test)]
mod tests;

const MINUTE: i64 = 60_000;
const SOUNDS: [&str; 5] = ["rain", "forest", "ocean", "wind", "night"];
const MOODS: [&str; 6] = ["calm", "steady", "restless", "tired", "low", "bright"];

#[derive(Deserialize, Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Active {
    pub(crate) id: String,
    pub(crate) duration_minutes: i64,
    pub(crate) started_at: i64,
    pub(crate) ends_at: Option<i64>,
    pub(crate) paused_ms: Option<i64>,
    pub(crate) mood_before: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Session {
    id: String,
    duration_minutes: i64,
    started_at: i64,
    completed_at: i64,
    mood_before: Option<String>,
    mood_after: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Preferences {
    pub(crate) default_minutes: i64,
    pub(crate) breath_seconds: i64,
    pub(crate) animate: bool,
    pub(crate) celebrate: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Track {
    pub(crate) sound: String,
    pub(crate) enabled: bool,
    pub(crate) volume: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Reminder {
    id: Option<String>,
    minute: u32,
    next_at: Option<i64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    active: Option<Active>,
    sessions: Vec<Session>,
    preferences: Preferences,
    tracks: Vec<Track>,
    muted: bool,
    reminder: Reminder,
}

#[derive(Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Action {
    Start {
        duration_minutes: i64,
        mood_before: Option<String>,
    },
    Pause {
        id: String,
    },
    Resume {
        id: String,
    },
    Stop {
        id: String,
    },
    MoodAfter {
        id: String,
        mood: Option<String>,
    },
    Preferences {
        input: Preferences,
    },
    Sound {
        tracks: [Track; 5],
        muted: bool,
    },
    Reminder {
        enabled: bool,
        minute: u32,
    },
}

fn active(db: &Connection) -> Result<Option<Active>> {
    Ok(db.query_row(
        "SELECT id,duration_minutes,started_at,ends_at,paused_ms,mood_before FROM meditation_timer WHERE singleton=1",
        [],
        |r| Ok(Active { id:r.get(0)?,duration_minutes:r.get(1)?,started_at:r.get(2)?,
            ends_at:r.get(3)?,paused_ms:r.get(4)?,mood_before:r.get(5)? }),
    ).optional()?)
}

fn snapshot(db: &Connection) -> Result<Snapshot> {
    let (preferences, muted, reminder) = db.query_row(
        "SELECT m.default_minutes,m.breath_seconds,m.animate,m.celebrate,m.muted,
         r.id,coalesce(r.local_minute,m.reminder_minute),r.next_at
         FROM meditation_settings m LEFT JOIN reminders r ON r.id=m.reminder_id WHERE m.singleton=1",
        [],
        |r| Ok((Preferences { default_minutes:r.get(0)?,breath_seconds:r.get(1)?,animate:r.get(2)?,celebrate:r.get(3)? },
            r.get(4)?,Reminder { id:r.get(5)?,minute:r.get(6)?,next_at:r.get(7)? })),
    )?;
    let tracks = db
        .prepare("SELECT sound,enabled,volume FROM meditation_sounds ORDER BY rowid")?
        .query_map([], |r| {
            Ok(Track {
                sound: r.get(0)?,
                enabled: r.get(1)?,
                volume: r.get(2)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    let sessions = db
        .prepare(
            "SELECT id,duration_minutes,started_at,completed_at,mood_before,mood_after
        FROM meditation_sessions ORDER BY completed_at DESC,id",
        )?
        .query_map([], |r| {
            Ok(Session {
                id: r.get(0)?,
                duration_minutes: r.get(1)?,
                started_at: r.get(2)?,
                completed_at: r.get(3)?,
                mood_before: r.get(4)?,
                mood_after: r.get(5)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(Snapshot {
        active: active(db)?,
        sessions,
        preferences,
        tracks,
        muted,
        reminder,
    })
}

pub(crate) fn reminder_settings(db: &Connection) -> Result<serde_json::Value> {
    let (id,minute,next_at):(Option<String>,u32,Option<i64>)=db.query_row(
        "SELECT r.id,coalesce(r.local_minute,m.reminder_minute),r.next_at FROM meditation_settings m LEFT JOIN reminders r ON r.id=m.reminder_id WHERE m.singleton=1",[],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))
    )?;
    Ok(serde_json::json!({"id":id,"minute":minute,"nextAt":next_at}))
}

fn validate_duration(value: i64) -> Result<()> {
    if !(1..=180).contains(&value) {
        return Err(StorageError::Message(
            "Choose a duration from 1 to 180 minutes.",
        ));
    }
    Ok(())
}

fn validate_mood(value: Option<&str>) -> Result<()> {
    if value.is_some_and(|mood| !MOODS.contains(&mood)) {
        return Err(StorageError::Message(
            "Choose a listed mood or skip the check-in.",
        ));
    }
    Ok(())
}

fn validate_id(id: &str) -> Result<()> {
    Uuid::parse_str(id)
        .map_err(|_| StorageError::Message("Invalid meditation session identifier."))?;
    Ok(())
}

pub(crate) fn apply_active(state: &mut Option<Active>, action: Action, now: i64) -> Result<()> {
    match action {
        Action::Start {
            duration_minutes,
            mood_before,
        } => {
            validate_duration(duration_minutes)?;
            validate_mood(mood_before.as_deref())?;
            if state.is_none() {
                *state = Some(Active {
                    id: Uuid::new_v4().to_string(),
                    duration_minutes,
                    started_at: now,
                    ends_at: Some(now + duration_minutes * 60_000),
                    paused_ms: None,
                    mood_before,
                });
            }
        }
        Action::Pause { id } => {
            validate_id(&id)?;
            if let Some(t) = state.as_mut().filter(|t| t.id == id) {
                if let Some(end) = t.ends_at.filter(|end| *end > now) {
                    t.paused_ms = Some((end - now).min(t.duration_minutes * 60_000));
                    t.ends_at = None;
                }
            }
        }
        Action::Resume { id } => {
            validate_id(&id)?;
            if let Some(t) = state.as_mut().filter(|t| t.id == id) {
                if let Some(ms) = t.paused_ms.take() {
                    t.ends_at = Some(now + ms);
                }
            }
        }
        Action::Stop { id } => {
            validate_id(&id)?;
            if state.as_ref().is_some_and(|t| t.id == id) {
                *state = None;
            }
        }
        _ => return Err(StorageError::Message("Unsupported timer action.")),
    }
    Ok(())
}
pub(crate) fn take_finished(state: &mut Option<Active>, now: i64) -> Option<(Active, i64)> {
    let deadline = state.as_ref()?.ends_at?;
    if deadline > now {
        return None;
    }
    Some((state.take()?, deadline))
}

fn reconcile(db: &Connection, now: i64) -> Result<()> {
    let mut state = active(db)?;
    let Some((timer, deadline)) = take_finished(&mut state, now) else {
        return Ok(());
    };
    db.execute(
        "INSERT INTO meditation_sessions (id,duration_minutes,started_at,completed_at,mood_before)
        VALUES (?1,?2,?3,?4,?5) ON CONFLICT(id) DO NOTHING",
        params![
            timer.id,
            timer.duration_minutes,
            timer.started_at,
            deadline,
            timer.mood_before
        ],
    )?;
    db.execute("DELETE FROM meditation_timer WHERE singleton=1", [])?;
    Ok(())
}

fn update_reminder<T: TimeZone>(
    db: &Connection,
    enabled: bool,
    minute: u32,
    tz: &T,
    now: i64,
) -> Result<()> {
    if minute >= 1440 {
        return Err(StorageError::Message("Choose a valid local reminder time."));
    }
    let current: Option<String> = db.query_row(
        "SELECT reminder_id FROM meditation_settings WHERE singleton=1",
        [],
        |r| r.get(0),
    )?;
    let active_id = if enabled {
        let today = DateTime::<Utc>::from_timestamp_millis(now)
            .ok_or(StorageError::Message(
                "The local calendar date is unavailable.",
            ))?
            .with_timezone(tz)
            .date_naive();
        Some(reminders::save_daily_meditation(
            db, current, today, minute, tz, now,
        )?)
    } else {
        if let Some(id) = current {
            reminders::cancel_schedule(db, &id, now)?;
        }
        None
    };
    db.execute(
        "UPDATE meditation_settings SET reminder_minute=?1,reminder_id=?2 WHERE singleton=1",
        params![minute, active_id],
    )?;
    Ok(())
}

pub(crate) fn apply_shared_reminder<T: TimeZone>(
    db: &Connection,
    enabled: bool,
    minute: u32,
    tz: &T,
    now: i64,
) -> Result<()> {
    update_reminder(db, enabled, minute, tz, now)
}

fn apply<T: TimeZone>(db: &Connection, action: Action, tz: &T, now: i64) -> Result<()> {
    match action {
        action @ (Action::Start { .. }
        | Action::Pause { .. }
        | Action::Resume { .. }
        | Action::Stop { .. }) => {
            let mut state = active(db)?;
            apply_active(&mut state, action, now)?;
            db.execute("DELETE FROM meditation_timer WHERE singleton=1", [])?;
            if let Some(timer) = state {
                db.execute("INSERT INTO meditation_timer(singleton,id,duration_minutes,started_at,ends_at,paused_ms,mood_before) VALUES(1,?1,?2,?3,?4,?5,?6)",params![timer.id,timer.duration_minutes,timer.started_at,timer.ends_at,timer.paused_ms,timer.mood_before])?;
            }
        }
        Action::MoodAfter { id, mood } => {
            validate_id(&id)?;
            validate_mood(mood.as_deref())?;
            if db.execute(
                "UPDATE meditation_sessions SET mood_after=?2 WHERE id=?1",
                params![id, mood],
            )? == 0
            {
                return Err(StorageError::Message(
                    "This meditation session could not be found.",
                ));
            }
        }
        Action::Preferences { input } => {
            validate_duration(input.default_minutes)?;
            if !(3..=10).contains(&input.breath_seconds) {
                return Err(StorageError::Message(
                    "Choose 3 to 10 seconds for each breath phase.",
                ));
            }
            db.execute("UPDATE meditation_settings SET default_minutes=?1,breath_seconds=?2,animate=?3,celebrate=?4 WHERE singleton=1",
                params![input.default_minutes,input.breath_seconds,input.animate,input.celebrate])?;
        }
        Action::Sound { tracks, muted } => {
            if !SOUNDS
                .iter()
                .all(|name| tracks.iter().any(|track| track.sound == *name))
                || tracks
                    .iter()
                    .any(|track| !(0..=100).contains(&track.volume))
            {
                return Err(StorageError::Message(
                    "Choose a volume from 0 to 100 for each ambient sound.",
                ));
            }
            for track in tracks {
                db.execute(
                    "UPDATE meditation_sounds SET enabled=?2,volume=?3 WHERE sound=?1",
                    params![track.sound, track.enabled, track.volume],
                )?;
            }
            db.execute(
                "UPDATE meditation_settings SET muted=?1 WHERE singleton=1",
                [muted],
            )?;
        }
        Action::Reminder { enabled, minute } => update_reminder(db, enabled, minute, tz, now)?,
    }
    Ok(())
}

pub fn update<T: TimeZone>(
    db: &Connection,
    action: Option<Action>,
    tz: &T,
    now: i64,
) -> Result<Snapshot> {
    let tx = Transaction::new_unchecked(db, TransactionBehavior::Immediate)?;
    reconcile(&tx, now)?;
    if let Some(action) = action {
        apply(&tx, action, tz, now)?;
    }
    let data = snapshot(&tx)?;
    tx.commit()?;
    Ok(data)
}
