use super::{Kind, date, error, rows, uuid};
use crate::{
    reminders::{self, RitualSchedule},
    storage::Result,
};
use chrono::{NaiveDate, TimeZone};
use rusqlite::{Connection, OptionalExtension, params};
use serde::Deserialize;
use serde_json::{Value, json};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Input {
    enabled: bool,
    weekdays: u8,
    start_minute: u32,
    end_minute: u32,
    interval_minutes: u32,
    #[serde(default)]
    log_completion: bool,
}

fn column(kind: Kind) -> &'static str {
    match kind {
        Kind::Habit => "habit_id",
        Kind::Book => "book_id",
        Kind::Hobby => "hobby_id",
        Kind::Water => "water",
    }
}

fn setting(db: &Connection, kind: Kind, owner: Option<&str>) -> Result<Option<String>> {
    let sql = format!(
        "SELECT id FROM ritual_reminder_settings WHERE {}=?1",
        column(kind)
    );
    Ok(db
        .query_row(&sql, [owner.unwrap_or("1")], |r| r.get(0))
        .optional()?)
}

pub fn save<T: TimeZone>(
    db: &Connection,
    kind: Kind,
    owner: Option<&str>,
    input: Input,
    tz: &T,
    now: i64,
) -> Result<()> {
    if kind == Kind::Water {
        if owner.is_some()
            || input.end_minute <= input.start_minute
            || input.end_minute > 1439
            || !(15..=720).contains(&input.interval_minutes)
        {
            return Err(error(
                "Choose daytime active hours and an interval from 15 to 720 minutes.",
            ));
        }
    } else {
        kind.find(
            db,
            owner.ok_or(error("Choose a habit, book, or hobby."))?,
            true,
        )?;
        if input.interval_minutes != 0
            || input.end_minute != input.start_minute
            || input.log_completion
        {
            return Err(error("Choose one reminder time for this entry."));
        }
    }
    if input.start_minute > 1439 || !(1..=127).contains(&input.weekdays) {
        return Err(error("Choose a time and at least one weekday."));
    }
    let id = setting(db, kind, owner)?.unwrap_or_else(uuid);
    db.execute("INSERT INTO ritual_reminder_settings VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)
        ON CONFLICT(id) DO UPDATE SET enabled=excluded.enabled,weekdays=excluded.weekdays,start_minute=excluded.start_minute,
        end_minute=excluded.end_minute,interval_minutes=excluded.interval_minutes,log_completion=excluded.log_completion",
        params![id,owner.filter(|_|kind==Kind::Habit),owner.filter(|_|kind==Kind::Book),owner.filter(|_|kind==Kind::Hobby),kind==Kind::Water,
        input.enabled,input.weekdays,input.start_minute,input.end_minute,input.interval_minutes,input.log_completion])?;
    sync(db, kind, owner, &id, tz, now)
}

pub fn sync_owner<T: TimeZone>(
    db: &Connection,
    kind: Kind,
    owner: &str,
    tz: &T,
    now: i64,
) -> Result<()> {
    if let Some(id) = setting(db, kind, Some(owner))? {
        sync(db, kind, Some(owner), &id, tz, now)?;
    }
    Ok(())
}

pub fn cancel_owner(db: &Connection, kind: Kind, owner: &str, now: i64) -> Result<()> {
    if let Some(id) = setting(db, kind, Some(owner))? {
        for (_, reminder) in slots(db, &id)? {
            reminders::cancel_schedule(db, &reminder, now)?;
        }
    }
    Ok(())
}

fn slots(db: &Connection, id: &str) -> Result<Vec<(u32, String)>> {
    let mut query =
        db.prepare("SELECT minute,reminder_id FROM ritual_reminder_slots WHERE setting_id=?1")?;
    Ok(query
        .query_map([id], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<_>>()?)
}

fn sync<T: TimeZone>(
    db: &Connection,
    kind: Kind,
    owner: Option<&str>,
    id: &str,
    tz: &T,
    now: i64,
) -> Result<()> {
    let (enabled, mut weekdays, start, end, interval): (bool,u8,u32,u32,u32) = db.query_row(
        "SELECT enabled,weekdays,start_minute,end_minute,interval_minutes FROM ritual_reminder_settings WHERE id=?1",[id],
        |r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?)))?;
    let mut first = NaiveDate::from_ymd_opt(1970, 1, 1).unwrap();
    let mut last = None;
    let (title, notification_kind, active) = match kind {
        Kind::Water => ("Time for a water break".to_owned(), "water", true),
        Kind::Habit => {
            let (name,starts,ends,days,rest,archived): (String,String,Option<String>,u8,u8,Option<i64>)=db.query_row(
                "SELECT name,starts_on,ends_on,weekdays,rest_days,archived_at FROM ritual_habits WHERE id=?1",[owner],
                |r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?,r.get(5)?)))?;
            first = date(&starts)?;
            last = ends.as_deref().map(date).transpose()?;
            weekdays &= days & !rest;
            (name, "custom", archived.is_none())
        }
        Kind::Book | Kind::Hobby => {
            let (sql, label, kind) = if kind == Kind::Book {
                (
                    "SELECT title,archived_at FROM ritual_books WHERE id=?1",
                    "Reading",
                    "reading",
                )
            } else {
                (
                    "SELECT name,archived_at FROM ritual_hobbies WHERE id=?1",
                    "Practice",
                    "hobby",
                )
            };
            let (name, archived) = db.query_row(sql, [owner], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, Option<i64>>(1)?))
            })?;
            (format!("{label} · {name}"), kind, archived.is_none())
        }
    };
    let title: String = title.chars().take(120).collect();
    let desired: Vec<u32> = if !enabled || !active || weekdays == 0 {
        Vec::new()
    } else if interval == 0 {
        vec![start]
    } else {
        (start..end).step_by(interval as usize).collect()
    };
    let existing = slots(db, id)?;
    for (minute, reminder) in &existing {
        if !desired.contains(minute) {
            reminders::cancel_schedule(db, reminder, now)?;
        }
    }
    for minute in desired {
        let prior = existing
            .iter()
            .find(|(at, _)| *at == minute)
            .map(|(_, id)| id.clone());
        let reminder = reminders::save_ritual(
            db,
            prior,
            RitualSchedule {
                title: &title,
                kind: notification_kind,
                start: first,
                end: last,
                minute,
                weekdays,
            },
            tz,
            now,
        )?;
        db.execute("INSERT INTO ritual_reminder_slots VALUES(?1,?2,?3) ON CONFLICT(setting_id,minute) DO NOTHING",params![id,minute,reminder])?;
    }
    Ok(())
}

pub fn snapshot(db: &Connection) -> Result<Vec<Value>> {
    rows(db,"SELECT s.*,coalesce(h.name,b.title,p.name,'Water breaks'),
        (SELECT min(r.next_at) FROM ritual_reminder_slots l JOIN reminders r ON r.id=l.reminder_id WHERE l.setting_id=s.id) AS next_at
        FROM ritual_reminder_settings s LEFT JOIN ritual_habits h ON h.id=s.habit_id
        LEFT JOIN ritual_books b ON b.id=s.book_id LEFT JOIN ritual_hobbies p ON p.id=s.hobby_id ORDER BY next_at IS NULL,next_at,s.id",|r|Ok(json!({
            "id":r.get::<_,String>(0)?,"habitId":r.get::<_,Option<String>>(1)?,"bookId":r.get::<_,Option<String>>(2)?,"hobbyId":r.get::<_,Option<String>>(3)?,
            "water":r.get::<_,bool>(4)?,"enabled":r.get::<_,bool>(5)?,"weekdays":r.get::<_,u8>(6)?,"startMinute":r.get::<_,u32>(7)?,"endMinute":r.get::<_,u32>(8)?,
            "intervalMinutes":r.get::<_,u32>(9)?,"logCompletion":r.get::<_,bool>(10)?,"title":r.get::<_,String>(11)?,"nextAt":r.get::<_,Option<i64>>(12)?
    })))
}
