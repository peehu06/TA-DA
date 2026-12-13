mod calendar;
mod scheduler;
#[cfg(test)]
mod tests;

use crate::storage::{Result, StorageError};
use chrono::{NaiveDate, TimeZone};
use rusqlite::{Connection, OptionalExtension, Row, Transaction, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[cfg(feature = "desktop")]
pub use scheduler::Delivery;
#[cfg(feature = "sync-server")]
pub use scheduler::reconcile_in_app;
#[cfg(any(test, all(feature = "desktop", windows)))]
pub(crate) use scheduler::reconcile_with_settings;
#[cfg(any(feature = "desktop", test))]
pub use scheduler::{finish_delivery, reconcile};

const MINUTE: i64 = 60_000;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Settings {
    pub enabled: bool,
    pub quiet_enabled: bool,
    pub quiet_start: u32,
    pub quiet_end: u32,
    pub snooze_minutes: Option<u32>,
    pub recover_missed: Option<bool>,
    pub sound: Option<Sound>,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Sound {
    #[default]
    System,
    Chime,
    Silent,
}

impl Sound {
    fn value(self) -> &'static str {
        match self {
            Self::System => "system",
            Self::Chime => "chime",
            Self::Silent => "silent",
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Input {
    title: String,
    description: String,
    kind: String,
    repeat: String,
    weekdays: u8,
    local_date: String,
    local_minute: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reminder {
    id: String,
    title: String,
    description: String,
    kind: String,
    repeat: String,
    weekdays: u8,
    #[serde(serialize_with = "serialize_date")]
    local_date: NaiveDate,
    local_minute: u32,
    #[serde(skip)]
    next_day: Option<NaiveDate>,
    next_at: Option<i64>,
    completed_at: Option<i64>,
    #[serde(skip)]
    ends_on: Option<NaiveDate>,
    managed_by_rituals: bool,
    managed_by_planner: bool,
}

fn serialize_date<S: serde::Serializer>(
    date: &NaiveDate,
    serializer: S,
) -> std::result::Result<S::Ok, S::Error> {
    serializer.serialize_str(&date.to_string())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct History {
    id: String,
    reminder_id: String,
    title: String,
    scheduled_at: i64,
    deliver_at: i64,
    status: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    settings: Settings,
    reminders: Vec<Reminder>,
    history: Vec<History>,
}

#[derive(Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Action {
    Save { id: Option<String>, input: Input },
    Delete { id: String },
    Toggle { id: String, enabled: bool },
    CompleteNext { id: String },
    Respond { id: String, response: Response },
    Settings { input: Settings },
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Response {
    Snooze,
    Dismiss,
    Complete,
}

pub fn settings(db: &Connection) -> Result<Settings> {
    Ok(db.query_row("SELECT enabled,quiet_enabled,quiet_start,quiet_end,snooze_minutes,recover_missed,sound FROM reminder_settings WHERE singleton=1", [], |row| {
        let sound = match row.get::<_, String>(6)?.as_str() {
            "chime" => Sound::Chime,
            "silent" => Sound::Silent,
            _ => Sound::System,
        };
        Ok(Settings {
            enabled: row.get(0)?, quiet_enabled: row.get(1)?, quiet_start: row.get(2)?, quiet_end: row.get(3)?,
            snooze_minutes: Some(row.get(4)?), recover_missed: Some(row.get(5)?), sound: Some(sound),
        })
    })?)
}

fn read_date(row: &Row<'_>, index: usize) -> rusqlite::Result<Option<NaiveDate>> {
    row.get::<_, Option<String>>(index)?
        .map(|value| {
            value.parse::<NaiveDate>().map_err(|error| {
                rusqlite::Error::FromSqlConversionFailure(
                    index,
                    rusqlite::types::Type::Text,
                    Box::new(error),
                )
            })
        })
        .transpose()
}

fn read_reminder(row: &Row<'_>) -> rusqlite::Result<Reminder> {
    Ok(Reminder {
        id: row.get(0)?,
        title: row.get(1)?,
        description: row.get(2)?,
        kind: row.get(3)?,
        repeat: row.get(4)?,
        weekdays: row.get(5)?,
        local_date: read_date(row, 6)?.ok_or(rusqlite::Error::InvalidQuery)?,
        local_minute: row.get(7)?,
        next_day: read_date(row, 8)?,
        next_at: row.get(9)?,
        completed_at: row.get(10)?,
        ends_on: read_date(row, 11)?,
        managed_by_rituals: false,
        managed_by_planner: false,
    })
}

fn list(db: &Connection) -> Result<Vec<Reminder>> {
    let mut query =
        db.prepare("SELECT * FROM reminders ORDER BY next_at IS NULL, next_at, title, id")?;
    Ok(query
        .query_map([], read_reminder)?
        .collect::<rusqlite::Result<_>>()?)
}

fn history(db: &Connection) -> Result<Vec<History>> {
    let mut query = db.prepare(
        "SELECT h.id,h.reminder_id,r.title,h.scheduled_at,h.deliver_at,h.status
         FROM reminder_history h JOIN reminders r ON r.id=h.reminder_id
         ORDER BY h.scheduled_at DESC,h.id DESC LIMIT 100",
    )?;
    Ok(query
        .query_map([], |row| {
            Ok(History {
                id: row.get(0)?,
                reminder_id: row.get(1)?,
                title: row.get(2)?,
                scheduled_at: row.get(3)?,
                deliver_at: row.get(4)?,
                status: row.get(5)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?)
}

pub fn snapshot(db: &Connection) -> Result<Snapshot> {
    let mut reminders = list(db)?;
    let mut planner =
        db.prepare("SELECT reminder_id FROM plan_reminders WHERE reminder_id IS NOT NULL")?;
    let planner = planner
        .query_map([], |r| r.get::<_, String>(0))?
        .collect::<rusqlite::Result<std::collections::HashSet<_>>>()?;
    let mut links = db.prepare("SELECT reminder_id FROM ritual_reminder_slots")?;
    let links = links
        .query_map([], |row| row.get::<_, String>(0))?
        .collect::<rusqlite::Result<std::collections::HashSet<_>>>()?;
    for reminder in &mut reminders {
        reminder.managed_by_rituals = links.contains(&reminder.id);
        reminder.managed_by_planner = planner.contains(&reminder.id);
    }
    Ok(Snapshot {
        settings: settings(db)?,
        reminders,
        history: history(db)?,
    })
}

#[cfg(all(feature = "desktop", windows))]
pub(crate) fn append_screen_breaks(snapshot: &mut Snapshot, db: &Connection) -> Result<()> {
    snapshot.history.extend(history(db)?);
    snapshot.history.sort_by(|a, b| {
        b.scheduled_at
            .cmp(&a.scheduled_at)
            .then_with(|| b.id.cmp(&a.id))
    });
    snapshot.history.truncate(100);
    Ok(())
}

#[cfg(any(test, all(feature = "desktop", windows)))]
pub(crate) fn in_quiet_hours<T: TimeZone>(prefs: &Settings, tz: &T, now: i64) -> bool {
    calendar::quiet_until(tz, prefs, now).is_some()
}

#[cfg(any(test, all(feature = "desktop", windows)))]
pub(crate) fn queue_screen_break<T: TimeZone>(
    db: &Connection,
    description: &str,
    local: &chrono::DateTime<T>,
    now: i64,
) -> Result<()> {
    use chrono::Timelike;
    let tx = Transaction::new_unchecked(db, TransactionBehavior::Immediate)?;
    let reminder = Reminder {
        id: Uuid::new_v4().to_string(),
        title: "A little screen break".into(),
        description: description.into(),
        kind: "custom".into(),
        repeat: "once".into(),
        weekdays: 0,
        local_date: local.date_naive(),
        local_minute: local.hour() * 60 + local.minute(),
        next_day: None,
        next_at: None,
        completed_at: None,
        ends_on: None,
        managed_by_rituals: false,
        managed_by_planner: false,
    };
    tx.execute(
        "INSERT INTO reminders(id,title,description,kind,repeat,weekdays,local_date,local_minute)
         VALUES(?1,?2,?3,'custom','once',0,?4,?5)",
        params![
            reminder.id,
            reminder.title,
            reminder.description,
            reminder.local_date.to_string(),
            reminder.local_minute
        ],
    )?;
    tx.execute("INSERT INTO activity_breaks VALUES(?1)", [&reminder.id])?;
    record(&tx, &reminder, reminder.local_date, now, "queued")?;
    tx.commit()?;
    Ok(())
}

fn validated_id(id: &str) -> Result<()> {
    Uuid::parse_str(id).map_err(|_| StorageError::Message("Invalid reminder identifier."))?;
    Ok(())
}

fn save<T: TimeZone>(
    db: &Connection,
    id: Option<String>,
    input: Input,
    tz: &T,
    now: i64,
) -> Result<String> {
    let title = input.title.trim();
    let description = input.description.trim();
    if title.is_empty()
        || title.chars().count() > 120
        || description.chars().count() > 800
        || title.chars().chain(description.chars()).any(|c| {
            (c.is_control() && !matches!(c, '\n' | '\t' | '\r'))
                || matches!(c, '\u{fffe}' | '\u{ffff}')
        })
    {
        return Err(StorageError::Message(
            "Enter a title of 1–120 characters and notes up to 800 characters.",
        ));
    }
    let local_date = input
        .local_date
        .parse::<NaiveDate>()
        .ok()
        .filter(|date| {
            date.to_string() == input.local_date
                && (1970..=9998).contains(&chrono::Datelike::year(date))
        })
        .ok_or(StorageError::Message("Choose a valid date."))?;
    if input.local_minute >= 1440
        || !matches!(
            input.kind.as_str(),
            "custom" | "water" | "reading" | "meditation" | "hobby"
        )
        || !matches!(input.repeat.as_str(), "once" | "daily" | "weekly")
        || (input.repeat == "weekly" && !(1..=127).contains(&input.weekdays))
    {
        return Err(StorageError::Message(
            "Check the time and select at least one weekday for a weekly reminder.",
        ));
    }
    let prior = if let Some(id) = id.as_ref() {
        validated_id(id)?;
        Some(
            db.query_row("SELECT * FROM reminders WHERE id=?1", [id], read_reminder)
                .optional()?
                .ok_or(StorageError::Message("This reminder no longer exists."))?,
        )
    } else {
        None
    };
    let mut reminder = Reminder {
        id: id.unwrap_or_else(|| Uuid::new_v4().to_string()),
        title: title.to_owned(),
        description: description.to_owned(),
        kind: input.kind,
        weekdays: if input.repeat == "weekly" {
            input.weekdays
        } else {
            0
        },
        repeat: input.repeat,
        local_date,
        local_minute: input.local_minute,
        next_day: None,
        next_at: None,
        completed_at: None,
        ends_on: None,
        managed_by_rituals: false,
        managed_by_planner: false,
    };
    if let Some(old) = prior.as_ref().filter(|old| {
        old.repeat == reminder.repeat
            && old.weekdays == reminder.weekdays
            && old.local_date == local_date
            && old.local_minute == reminder.local_minute
    }) {
        reminder.next_day = old.next_day;
        reminder.next_at = old.next_at;
        reminder.completed_at = old.completed_at;
    } else {
        let (day, at) = calendar::first(tz, &reminder, now).ok_or(StorageError::Message(
            "Choose a future time for this reminder.",
        ))?;
        if prior.is_some() && reminder.repeat == "once" && recorded(db, &reminder.id, day)? {
            return Err(StorageError::Message(
                "This reminder already has a history entry for that date. Choose another date or create a new reminder.",
            ));
        }
        reminder.next_day = Some(day);
        reminder.next_at = Some(at);
        if prior.is_some() {
            db.execute(
                "UPDATE reminder_history SET status='dismissed'
                WHERE reminder_id=?1 AND status IN ('queued','snoozed','claimed','sent','failed')",
                [&reminder.id],
            )?;
        }
    }
    db.execute(
        "INSERT INTO reminders(id,title,description,kind,repeat,weekdays,local_date,local_minute,next_day,next_at,completed_at)
         VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)
         ON CONFLICT(id) DO UPDATE SET title=excluded.title, description=excluded.description, kind=excluded.kind,
         repeat=excluded.repeat, weekdays=excluded.weekdays, local_date=excluded.local_date, local_minute=excluded.local_minute,
         next_day=excluded.next_day, next_at=excluded.next_at, completed_at=excluded.completed_at",
        params![reminder.id,reminder.title,reminder.description,reminder.kind,reminder.repeat,reminder.weekdays,
            reminder.local_date.to_string(),reminder.local_minute,reminder.next_day.map(|date| date.to_string()),reminder.next_at,reminder.completed_at],
    )?;
    Ok(reminder.id)
}

pub fn future_one_time<T: TimeZone>(tz: &T, day: &str, minute: u32, now: i64) -> Result<bool> {
    let local_date = day
        .parse::<NaiveDate>()
        .map_err(|_| StorageError::Message("Choose a valid reminder date."))?;
    let item = Reminder {
        id: String::new(),
        title: String::new(),
        description: String::new(),
        kind: "custom".to_owned(),
        repeat: "once".to_owned(),
        weekdays: 0,
        local_date,
        local_minute: minute,
        next_day: None,
        next_at: None,
        completed_at: None,
        ends_on: None,
        managed_by_rituals: false,
        managed_by_planner: false,
    };
    Ok(calendar::first(tz, &item, now).is_some())
}

pub fn save_learning<T: TimeZone>(
    db: &Connection,
    id: Option<String>,
    title: String,
    repeat: String,
    local_date: String,
    local_minute: u32,
    weekdays: u8,
    tz: &T,
    now: i64,
) -> Result<String> {
    save(
        db,
        id,
        Input {
            title,
            description: String::new(),
            kind: "custom".to_owned(),
            repeat,
            weekdays,
            local_date,
            local_minute,
        },
        tz,
        now,
    )
}

pub(crate) fn save_daily_meditation<T: TimeZone>(
    db: &Connection,
    id: Option<String>,
    today: NaiveDate,
    minute: u32,
    tz: &T,
    now: i64,
) -> Result<String> {
    let local_date = match &id {
        Some(id) => db.query_row("SELECT local_date FROM reminders WHERE id=?1", [id], |r| {
            r.get(0)
        })?,
        None => today.to_string(),
    };
    save(
        db,
        id,
        Input {
            title: "Moonlight Meditation".to_owned(),
            description: String::new(),
            kind: "meditation".to_owned(),
            repeat: "daily".to_owned(),
            weekdays: 0,
            local_date,
            local_minute: minute,
        },
        tz,
        now,
    )
}

pub(crate) fn cancel_schedule(db: &Connection, id: &str, now: i64) -> Result<()> {
    db.execute(
        "UPDATE reminders SET next_at=NULL,next_day=NULL,completed_at=coalesce(completed_at,?2) WHERE id=?1",
        params![id, now],
    )?;
    db.execute(
        "UPDATE reminder_history SET status='dismissed' WHERE reminder_id=?1
        AND status IN ('queued','snoozed','claimed','sent','failed')",
        [id],
    )?;
    Ok(())
}

pub(crate) struct RitualSchedule<'a> {
    pub title: &'a str,
    pub kind: &'a str,
    pub start: NaiveDate,
    pub end: Option<NaiveDate>,
    pub minute: u32,
    pub weekdays: u8,
}

pub(crate) fn save_ritual<T: TimeZone>(
    db: &Connection,
    id: Option<String>,
    input: RitualSchedule<'_>,
    tz: &T,
    now: i64,
) -> Result<String> {
    let prior = match id.as_ref() {
        Some(id) => db
            .query_row("SELECT * FROM reminders WHERE id=?1", [id], read_reminder)
            .optional()?,
        None => None,
    };
    let reminder = Reminder {
        id: id.unwrap_or_else(|| Uuid::new_v4().to_string()),
        title: input.title.into(),
        description: "A little time for your ritual.".into(),
        kind: input.kind.into(),
        repeat: "weekly".into(),
        weekdays: input.weekdays,
        local_date: input.start,
        local_minute: input.minute,
        ends_on: input.end,
        next_day: None,
        next_at: None,
        completed_at: None,
        managed_by_rituals: true,
        managed_by_planner: false,
    };
    let unchanged = prior.as_ref().is_some_and(|old| {
        old.completed_at.is_none()
            && old.weekdays == input.weekdays
            && old.local_date == input.start
            && old.ends_on == input.end
            && old.local_minute == input.minute
    });
    if prior.is_some() && !unchanged {
        cancel_schedule(db, &reminder.id, now)?;
    }
    db.execute("INSERT INTO reminders(id,title,description,kind,repeat,weekdays,local_date,local_minute,ends_on)
        VALUES(?1,?2,?3,?4,'weekly',?5,?6,?7,?8)
        ON CONFLICT(id) DO UPDATE SET title=excluded.title,kind=excluded.kind,weekdays=excluded.weekdays,
        local_date=excluded.local_date,local_minute=excluded.local_minute,ends_on=excluded.ends_on,completed_at=NULL",
        params![reminder.id, reminder.title, reminder.description, reminder.kind, reminder.weekdays,
            reminder.local_date.to_string(), reminder.local_minute, reminder.ends_on.map(|d| d.to_string())])?;
    if !unchanged {
        let first = calendar::first(tz, &reminder, now);
        if let Some((day, _)) = first
            && recorded(db, &reminder.id, day)?
        {
            advance(db, &reminder, day, tz)?;
        } else {
            set_next(db, &reminder.id, first)?;
        }
    }
    Ok(reminder.id)
}

fn editable_reminder(db: &Connection, id: &str) -> Result<()> {
    if db.query_row(
        "SELECT EXISTS(SELECT 1 FROM plan_reminders WHERE reminder_id=?1)",
        [id],
        |r| r.get::<_, bool>(0),
    )? {
        return Err(StorageError::Message(
            "Manage this reminder in My 30-Day Plan.",
        ));
    }
    if db.query_row(
        "SELECT EXISTS(SELECT 1 FROM ritual_reminder_slots WHERE reminder_id=?1)",
        [id],
        |row| row.get::<_, bool>(0),
    )? {
        return Err(StorageError::Message(
            "Manage this reminder in Tiny Rituals.",
        ));
    }
    Ok(())
}

fn recorded(db: &Connection, id: &str, day: NaiveDate) -> Result<bool> {
    Ok(db.query_row(
        "SELECT EXISTS(SELECT 1 FROM reminder_history WHERE reminder_id=?1 AND local_date=?2)",
        params![id, day.to_string()],
        |row| row.get(0),
    )?)
}

fn record(
    db: &Connection,
    reminder: &Reminder,
    day: NaiveDate,
    at: i64,
    status: &str,
) -> Result<()> {
    db.execute(
        "INSERT INTO reminder_history(id,reminder_id,local_date,scheduled_at,deliver_at,status)
        VALUES(?1,?2,?3,?4,?4,?5) ON CONFLICT(reminder_id,local_date) DO NOTHING",
        params![
            Uuid::new_v4().to_string(),
            reminder.id,
            day.to_string(),
            at,
            status
        ],
    )?;
    Ok(())
}

fn set_next(db: &Connection, id: &str, next: Option<(NaiveDate, i64)>) -> Result<()> {
    db.execute(
        "UPDATE reminders SET next_day=?2,next_at=?3 WHERE id=?1",
        params![
            id,
            next.map(|(day, _)| day.to_string()),
            next.map(|(_, at)| at)
        ],
    )?;
    Ok(())
}

fn advance<T: TimeZone>(
    db: &Connection,
    reminder: &Reminder,
    day: NaiveDate,
    tz: &T,
) -> Result<()> {
    let mut next = day
        .succ_opt()
        .and_then(|date| calendar::candidate(reminder, date, true));
    while let Some(day) = next {
        if !recorded(db, &reminder.id, day)? {
            break;
        }
        next = day
            .succ_opt()
            .and_then(|date| calendar::candidate(reminder, date, true));
    }
    set_next(
        db,
        &reminder.id,
        next.and_then(|date| {
            calendar::resolve(tz, date, reminder.local_minute).map(|at| (date, at))
        }),
    )
}

fn log_water_completion(db: &Connection, reminder: &str, day: &str, now: i64) -> Result<()> {
    db.execute(
        "INSERT INTO ritual_water_logs(id,day,logged_at)
         SELECT h.id,h.local_date,?3 FROM reminder_history h
         JOIN ritual_reminder_slots l ON l.reminder_id=h.reminder_id
         JOIN ritual_reminder_settings s ON s.id=l.setting_id
         WHERE h.reminder_id=?1 AND h.local_date=?2 AND h.scheduled_at<=?3 AND s.water=1 AND s.log_completion=1
         ON CONFLICT(id) DO NOTHING",
        params![reminder, day, now],
    )?;
    Ok(())
}

fn complete_next<T: TimeZone>(db: &Connection, id: &str, tz: &T, now: i64) -> Result<()> {
    validated_id(id)?;
    let Some(reminder) = db
        .query_row("SELECT * FROM reminders WHERE id=?1", [id], read_reminder)
        .optional()?
    else {
        return Ok(());
    };
    if let Some(day) = reminder.next_day {
        let at = calendar::resolve(tz, day, reminder.local_minute).ok_or(StorageError::Message(
            "Could not resolve the reminder time.",
        ))?;
        record(db, &reminder, day, at, "completed")?;
        db.execute(
            "UPDATE reminder_history SET status='completed' WHERE reminder_id=?1 AND local_date=?2",
            params![id, day.to_string()],
        )?;
        log_water_completion(db, id, &day.to_string(), now)?;
        advance(db, &reminder, day, tz)?;
    } else if reminder.repeat == "once" && reminder.completed_at.is_none() {
        db.execute(
            "UPDATE reminder_history SET status='completed' WHERE reminder_id=?1 AND local_date=?2",
            params![id, reminder.local_date.to_string()],
        )?;
    }
    if reminder.repeat == "once" {
        db.execute(
            "UPDATE reminders SET completed_at=coalesce(completed_at,?2) WHERE id=?1",
            params![id, now],
        )?;
    }
    Ok(())
}

#[cfg(any(feature = "desktop", test))]
pub fn respond(
    db: &Connection,
    id: &str,
    response: Response,
    attempt: Option<i64>,
    now: i64,
) -> Result<()> {
    let minutes = settings(db)?.snooze_minutes.unwrap_or(10);
    respond_with_snooze(db, id, response, attempt, now, minutes)
}

#[cfg(any(feature = "desktop", test))]
pub(crate) fn respond_with_snooze(
    db: &Connection,
    id: &str,
    response: Response,
    attempt: Option<i64>,
    now: i64,
    minutes: u32,
) -> Result<()> {
    validated_id(id)?;
    let tx = Transaction::new_unchecked(db, TransactionBehavior::Immediate)?;
    respond_inner(&tx, id, response, attempt, now, minutes)?;
    tx.commit()?;
    Ok(())
}

fn respond_inner(
    db: &Connection,
    id: &str,
    response: Response,
    attempt: Option<i64>,
    now: i64,
    minutes: u32,
) -> Result<()> {
    let (status, delay) = match response {
        Response::Snooze => ("snoozed", Some(now + i64::from(minutes) * MINUTE)),
        Response::Dismiss => ("dismissed", None),
        Response::Complete => ("completed", None),
    };
    let reminder: Option<(String,String)> = db.query_row(
        "UPDATE reminder_history SET status=?2, deliver_at=coalesce(?3,deliver_at)
         WHERE id=?1 AND ((?4 IS NULL AND status <> 'completed' AND (status <> 'dismissed' OR ?2 = 'completed'))
           OR (attempt=?4 AND status IN ('claimed','sent')))
         RETURNING reminder_id,local_date",params![id,status,delay,attempt],
        |row| Ok((row.get(0)?,row.get(1)?)),
    ).optional()?;
    if let Some((reminder_id, local_date)) =
        reminder.filter(|_| matches!(response, Response::Complete))
    {
        log_water_completion(db, &reminder_id, &local_date, now)?;
        db.execute(
            "UPDATE reminders SET completed_at=coalesce(completed_at,?2)
            WHERE id=?1 AND repeat='once' AND next_at IS NULL AND local_date=?3",
            params![reminder_id, now, local_date],
        )?;
    }
    Ok(())
}

pub fn apply<T: TimeZone>(db: &Connection, action: Action, tz: &T, now: i64) -> Result<Snapshot> {
    let tx = Transaction::new_unchecked(db, TransactionBehavior::Immediate)?;
    let data = apply_in_transaction(&tx, action, tz, now)?;
    tx.commit()?;
    Ok(data)
}

pub(crate) fn apply_in_transaction<T: TimeZone>(
    tx: &Connection,
    action: Action,
    tz: &T,
    now: i64,
) -> Result<Snapshot> {
    match action {
        Action::Save { id, input } => {
            if let Some(id) = &id {
                editable_reminder(&tx, id)?;
            }
            save(&tx, id, input, tz, now)?;
        }
        Action::Toggle { id, enabled } => {
            validated_id(&id)?;
            editable_reminder(tx, &id)?;
            let reminder =
                tx.query_row("SELECT * FROM reminders WHERE id=?1", [&id], read_reminder)?;
            if enabled && reminder.next_at.is_none() {
                let first = calendar::first(tz, &reminder, now).ok_or(StorageError::Message(
                    "Choose a future time before enabling this reminder.",
                ))?;
                if recorded(tx, &id, first.0)? {
                    advance(tx, &reminder, first.0, tz)?;
                } else {
                    set_next(tx, &id, Some(first))?;
                }
                tx.execute("UPDATE reminders SET completed_at=NULL WHERE id=?1", [&id])?;
            } else if !enabled {
                cancel_schedule(tx, &id, now)?;
            }
        }
        Action::Delete { id } => {
            validated_id(&id)?;
            editable_reminder(&tx, &id)?;
            tx.execute("DELETE FROM reminders WHERE id=?1", [id])?;
        }
        Action::CompleteNext { id } => complete_next(&tx, &id, tz, now)?,
        Action::Respond { id, response } => {
            validated_id(&id)?;
            respond_inner(
                &tx,
                &id,
                response,
                None,
                now,
                settings(&tx)?.snooze_minutes.unwrap_or(10),
            )?;
        }
        Action::Settings { input } => {
            if input.quiet_start >= 1440
                || input.quiet_end >= 1440
                || (input.quiet_enabled && input.quiet_start == input.quiet_end)
            {
                return Err(StorageError::Message(
                    "Choose different start and end times for quiet hours.",
                ));
            }
            if input
                .snooze_minutes
                .is_some_and(|minutes| !(1..=60).contains(&minutes))
            {
                return Err(StorageError::Message(
                    "Choose a snooze duration between 1 and 60 minutes.",
                ));
            }
            tx.execute("UPDATE reminder_settings SET enabled=?1,quiet_enabled=?2,quiet_start=?3,quiet_end=?4,
                snooze_minutes=coalesce(?5,snooze_minutes),recover_missed=coalesce(?6,recover_missed),sound=coalesce(?7,sound) WHERE singleton=1",
                params![input.enabled,input.quiet_enabled,input.quiet_start,input.quiet_end,input.snooze_minutes,input.recover_missed,input.sound.map(Sound::value)])?;
        }
    }
    snapshot(tx)
}
