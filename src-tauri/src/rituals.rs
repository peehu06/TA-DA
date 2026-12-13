mod schedules;
#[cfg(test)]
mod tests;

use crate::storage::{Result, StorageError};
use chrono::{Datelike, NaiveDate, TimeZone, Utc};
use rusqlite::{Connection, OptionalExtension, Row, Transaction, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use uuid::Uuid;

fn error(message: &'static str) -> StorageError {
    StorageError::Message(message)
}
fn uuid() -> String {
    Uuid::new_v4().to_string()
}
fn validate_id(id: &str) -> Result<()> {
    if Uuid::parse_str(id).is_err() {
        return Err(error("Invalid ritual identifier."));
    }
    Ok(())
}
fn date(value: &str) -> Result<NaiveDate> {
    value
        .parse::<NaiveDate>()
        .ok()
        .filter(|d| (1970..=9998).contains(&d.year()) && d.to_string() == value)
        .ok_or(error("Choose a valid calendar date."))
}
fn fields(values: &[(&str, usize)], name: &str) -> Result<()> {
    if name.trim().is_empty()
        || values.iter().any(|(value, limit)| {
            value.chars().count() > *limit
                || value
                    .chars()
                    .any(|c| c.is_control() && c != '\n' && c != '\t' && c != '\r')
        })
    {
        return Err(error(
            "Enter a name and keep the text within the displayed limits.",
        ));
    }
    Ok(())
}
fn today<T: TimeZone>(tz: &T, now: i64) -> NaiveDate {
    Utc.timestamp_millis_opt(now)
        .single()
        .expect("valid system timestamp")
        .with_timezone(tz)
        .date_naive()
}

#[derive(Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Habit,
    Book,
    Hobby,
    Water,
}

impl Kind {
    fn table(self) -> Result<&'static str> {
        match self {
            Self::Habit => Ok("ritual_habits"),
            Self::Book => Ok("ritual_books"),
            Self::Hobby => Ok("ritual_hobbies"),
            Self::Water => Err(error("Choose a habit, book, or hobby.")),
        }
    }
    fn media_column(self) -> Result<&'static str> {
        match self {
            Self::Book => Ok("book_id"),
            Self::Hobby => Ok("hobby_id"),
            _ => Err(error("Choose a book or hobby for this entry.")),
        }
    }
    fn find(self, db: &Connection, id: &str, editable: bool) -> Result<()> {
        validate_id(id)?;
        let sql = format!("SELECT archived_at FROM {} WHERE id=?1", self.table()?);
        let archived = db
            .query_row(&sql, [id], |row| row.get::<_, Option<i64>>(0))
            .optional()?;
        match archived {
            None => Err(error("This entry no longer exists.")),
            Some(Some(_)) if editable => Err(error("Restore this entry before making changes.")),
            _ => Ok(()),
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HabitInput {
    name: String,
    description: String,
    category: String,
    icon: String,
    color: String,
    starts_on: String,
    ends_on: Option<String>,
    weekdays: u8,
    rest_days: u8,
    target: Option<f64>,
    unit: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BookInput {
    title: String,
    author: String,
    genre: String,
    total_pages: Option<u32>,
    current_page: u32,
    status: String,
    starts_on: Option<String>,
    finished_on: Option<String>,
    notes: String,
    favorite: bool,
    goal_pages: Option<u32>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HobbyInput {
    name: String,
    description: String,
    icon: String,
    goals: String,
    notes: String,
    weekdays: u8,
}

#[derive(Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Action {
    SaveHabit {
        id: Option<String>,
        input: HabitInput,
    },
    SaveBook {
        id: Option<String>,
        input: BookInput,
    },
    SaveHobby {
        id: Option<String>,
        input: HobbyInput,
    },
    Archive {
        kind: Kind,
        id: String,
        archived: bool,
    },
    Delete {
        kind: Kind,
        id: String,
    },
    MoveHabit {
        id: String,
        earlier: bool,
    },
    LogHabit {
        id: String,
        day: String,
        status: Option<String>,
        amount: Option<f64>,
        moved_to: Option<String>,
        meditation_id: Option<String>,
    },
    SaveReminder {
        kind: Kind,
        id: Option<String>,
        input: schedules::Input,
    },
    LogWater {
        id: String,
        undo: bool,
    },
    LogSession {
        kind: Kind,
        owner_id: String,
        id: String,
        day: String,
        minutes: u32,
        pages: u32,
        notes: String,
        focus_id: Option<String>,
    },
    DeleteSession {
        id: String,
    },
    SaveMilestone {
        id: Option<String>,
        hobby_id: String,
        title: String,
        day: String,
        notes: String,
    },
    DeleteMilestone {
        id: String,
    },
    SaveImage {
        kind: Kind,
        id: String,
        name: String,
        payload: String,
    },
    RemoveImage {
        kind: Kind,
        id: String,
    },
}

fn save_habit(db: &Connection, id: Option<String>, input: HabitInput, now: i64) -> Result<String> {
    fields(
        &[
            (&input.name, 100),
            (&input.description, 1200),
            (&input.category, 60),
            (&input.icon, 24),
            (&input.unit, 32),
        ],
        &input.name,
    )?;
    let start = date(&input.starts_on)?;
    let end = input.ends_on.as_deref().map(date).transpose()?;
    if end.is_some_and(|end| end < start)
        || !(1..=127).contains(&input.weekdays)
        || input.rest_days > 127
        || !matches!(
            input.color.as_str(),
            "lavender" | "blush" | "mint" | "gold" | "blue"
        )
        || input
            .target
            .is_some_and(|n| !n.is_finite() || n <= 0.0 || n > 1_000_000.0)
    {
        return Err(error(
            "Check the dates, weekdays, color, and completion target.",
        ));
    }
    if let Some(id) = &id {
        Kind::Habit.find(db, id, true)?;
    }
    let id = id.unwrap_or_else(uuid);
    db.execute("INSERT INTO ritual_habits VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,
        (SELECT coalesce(max(rank),0)+1 FROM ritual_habits),NULL,?13)
        ON CONFLICT(id) DO UPDATE SET name=excluded.name,description=excluded.description,category=excluded.category,
        icon=excluded.icon,color=excluded.color,starts_on=excluded.starts_on,ends_on=excluded.ends_on,
        weekdays=excluded.weekdays,rest_days=excluded.rest_days,target=excluded.target,unit=excluded.unit,updated_at=excluded.updated_at",
        params![id,input.name.trim(),input.description.trim(),input.category.trim(),input.icon.trim(),input.color,
          input.starts_on,input.ends_on,input.weekdays,input.rest_days,input.target,input.unit.trim(),now])?;
    Ok(id)
}

fn save_book(
    db: &Connection,
    id: Option<String>,
    input: BookInput,
    day: NaiveDate,
    now: i64,
) -> Result<String> {
    fields(
        &[
            (&input.title, 160),
            (&input.author, 120),
            (&input.genre, 60),
            (&input.notes, 6000),
        ],
        &input.title,
    )?;
    let start = input.starts_on.as_deref().map(date).transpose()?;
    let mut finish = input.finished_on.as_deref().map(date).transpose()?;
    if input.status == "finished" && finish.is_none() {
        finish = Some(day);
    }
    if input.status != "finished" {
        finish = None;
    }
    if !matches!(
        input.status.as_str(),
        "want" | "reading" | "finished" | "paused"
    ) || input.current_page > 1_000_000
        || input
            .total_pages
            .is_some_and(|n| n == 0 || n > 1_000_000 || n < input.current_page)
        || input.goal_pages.is_some_and(|n| n == 0 || n > 1_000_000)
        || finish.is_some_and(|end| end > day || start.is_some_and(|start| start > end))
    {
        return Err(error("Check the book status, dates, and page counts."));
    }
    if let Some(id) = &id {
        Kind::Book.find(db, id, true)?;
    }
    let id = id.unwrap_or_else(uuid);
    db.execute("INSERT INTO ritual_books VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,NULL,?13)
        ON CONFLICT(id) DO UPDATE SET title=excluded.title,author=excluded.author,genre=excluded.genre,
        total_pages=excluded.total_pages,current_page=excluded.current_page,status=excluded.status,starts_on=excluded.starts_on,
        finished_on=excluded.finished_on,notes=excluded.notes,favorite=excluded.favorite,goal_pages=excluded.goal_pages,updated_at=excluded.updated_at",
        params![id,input.title.trim(),input.author.trim(),input.genre.trim(),input.total_pages,input.current_page,input.status,
        input.starts_on,finish.map(|d| d.to_string()),input.notes.trim(),input.favorite,input.goal_pages,now])?;
    Ok(id)
}

fn save_hobby(db: &Connection, id: Option<String>, input: HobbyInput, now: i64) -> Result<String> {
    fields(
        &[
            (&input.name, 100),
            (&input.description, 1200),
            (&input.icon, 24),
            (&input.goals, 2400),
            (&input.notes, 6000),
        ],
        &input.name,
    )?;
    if input.weekdays > 127 {
        return Err(error("Choose valid practice days."));
    }
    if let Some(id) = &id {
        Kind::Hobby.find(db, id, true)?;
    }
    let id = id.unwrap_or_else(uuid);
    db.execute("INSERT INTO ritual_hobbies VALUES(?1,?2,?3,?4,?5,?6,?7,NULL,?8)
        ON CONFLICT(id) DO UPDATE SET name=excluded.name,description=excluded.description,icon=excluded.icon,
        goals=excluded.goals,notes=excluded.notes,weekdays=excluded.weekdays,updated_at=excluded.updated_at",
        params![id,input.name.trim(),input.description.trim(),input.icon.trim(),input.goals.trim(),input.notes.trim(),input.weekdays,now])?;
    Ok(id)
}

fn move_habit(db: &Connection, id: &str, earlier: bool) -> Result<()> {
    Kind::Habit.find(db, id, true)?;
    let rank = db.query_row("SELECT rank FROM ritual_habits WHERE id=?1", [id], |r| {
        r.get::<_, i64>(0)
    })?;
    let sql = if earlier {
        "SELECT id,rank FROM ritual_habits WHERE archived_at IS NULL AND rank<?1 ORDER BY rank DESC LIMIT 1"
    } else {
        "SELECT id,rank FROM ritual_habits WHERE archived_at IS NULL AND rank>?1 ORDER BY rank LIMIT 1"
    };
    if let Some((other, other_rank)) = db
        .query_row(sql, [rank], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
        })
        .optional()?
    {
        db.execute(
            "UPDATE ritual_habits SET rank=CASE WHEN id=?1 THEN ?2 ELSE ?3 END WHERE id IN (?1,?4)",
            params![id, other_rank, rank, other],
        )?;
    }
    Ok(())
}

fn log_habit<T: TimeZone>(
    db: &Connection,
    id: &str,
    day: &str,
    status: Option<&str>,
    amount: Option<f64>,
    moved: Option<&str>,
    meditation: Option<&str>,
    tz: &T,
    now: i64,
) -> Result<()> {
    Kind::Habit.find(db, id, true)?;
    let target_day = date(day)?;
    let current_day = today(tz, now);
    if target_day > current_day && !matches!(status, Some("rest" | "rescheduled") | None) {
        return Err(error("Choose today or an earlier day to record progress."));
    }
    let Some(status) = status else {
        db.execute(
            "DELETE FROM ritual_habit_logs WHERE habit_id=?1 AND day=?2",
            params![id, day],
        )?;
        return Ok(());
    };
    let (start, end, mask, rest_days, target): (String, Option<String>, u8, u8, Option<f64>) = db
        .query_row(
        "SELECT starts_on,ends_on,weekdays,rest_days,target FROM ritual_habits WHERE id=?1",
        [id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
    )?;
    let previous_move = db
        .query_row(
            "SELECT moved_to FROM ritual_habit_logs WHERE habit_id=?1 AND day=?2",
            params![id, day],
            |r| r.get::<_, Option<String>>(0),
        )
        .optional()?;
    let in_range = day >= start.as_str() && end.as_deref().is_none_or(|d| day <= d);
    if previous_move.is_none() && !in_range {
        return Err(error("Choose a day within this habit’s date range."));
    }
    let incoming = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM ritual_habit_logs WHERE habit_id=?1 AND moved_to=?2)",
        params![id, day],
        |r| r.get::<_, bool>(0),
    )?;
    let bit = 1 << target_day.weekday().num_days_from_monday();
    if previous_move.is_none()
        && !incoming
        && (mask & bit == 0 || rest_days & bit != 0)
        && status != "rest"
    {
        return Err(error("This habit is scheduled for other days."));
    }
    if !matches!(
        status,
        "complete" | "partial" | "skipped" | "rest" | "rescheduled"
    ) || amount.is_some_and(|a| !a.is_finite() || !(0.0..=1_000_000.0).contains(&a))
        || (moved.is_some() != (status == "rescheduled"))
        || (meditation.is_some() && status != "complete")
    {
        return Err(error("Check the status and progress amount."));
    }
    if let Some(moved) =
        moved.filter(|moved| previous_move.as_ref().and_then(Option::as_deref) != Some(*moved))
    {
        let destination = date(moved)?;
        if !in_range
            || destination <= target_day
            || destination < current_day
            || end.as_deref().is_some_and(|end| moved > end)
        {
            return Err(error("Choose a later day within this habit’s schedule."));
        }
    }
    if let Some(source) = meditation {
        validate_id(source)?;
        let completed = db
            .query_row(
                "SELECT completed_at FROM meditation_sessions WHERE id=?1",
                [source],
                |r| r.get::<_, i64>(0),
            )
            .optional()?;
        if completed.is_none_or(|at| today(tz, at) != target_day) {
            return Err(error("Choose a completed meditation on the selected day."));
        }
        if db.query_row("SELECT EXISTS(SELECT 1 FROM ritual_habit_logs WHERE meditation_id=?1 AND (habit_id<>?2 OR day<>?3))", params![source,id,day], |r|r.get::<_,bool>(0))? {
            return Err(error("This meditation is already linked to a habit entry."));
        }
    }
    let amount = match status {
        "complete" => amount.or(target),
        "partial" => amount,
        _ => None,
    };
    db.execute("INSERT INTO ritual_habit_logs VALUES(?1,?2,?3,?4,?5,?6,?7)
        ON CONFLICT(habit_id,day) DO UPDATE SET status=excluded.status,amount=excluded.amount,moved_to=excluded.moved_to,
        meditation_id=excluded.meditation_id,updated_at=excluded.updated_at", params![id, day,status,amount,moved,meditation,now])?;
    Ok(())
}

fn log_session<T: TimeZone>(
    db: &Connection,
    kind: Kind,
    owner: &str,
    id: &str,
    day: &str,
    mut minutes: u32,
    pages: u32,
    notes: &str,
    focus: Option<&str>,
    tz: &T,
    now: i64,
) -> Result<()> {
    let column = kind.media_column()?;
    kind.find(db, owner, true)?;
    validate_id(id)?;
    let day_date = date(day)?;
    if day_date > today(tz, now)
        || minutes > 1440
        || pages > 1_000_000
        || (kind == Kind::Hobby && pages != 0)
        || notes.chars().count() > 2400
    {
        return Err(error("Check the session date, duration, pages, and notes."));
    }
    if let Some(focus) = focus {
        validate_id(focus)?;
        let session = db
            .query_row(
                "SELECT duration_minutes,completed_at FROM focus_sessions WHERE id=?1",
                [focus],
                |r| Ok((r.get(0)?, r.get::<_, i64>(1)?)),
            )
            .optional()?;
        let (duration, _) = session
            .filter(|(_, at)| today(tz, *at) == day_date)
            .ok_or(error(
                "Choose a completed focus session on the selected day.",
            ))?;
        minutes = duration;
        if db.query_row(
            "SELECT EXISTS(SELECT 1 FROM ritual_sessions WHERE focus_id=?1 AND id<>?2)",
            params![focus, id],
            |r| r.get::<_, bool>(0),
        )? {
            return Err(error(
                "This focus session is already logged in Tiny Rituals.",
            ));
        }
    }
    if minutes == 0 && pages == 0 {
        return Err(error(
            "Enter pages read, time spent, or choose a completed focus session.",
        ));
    }
    let sql = format!(
        "INSERT INTO ritual_sessions(id,{column},day,minutes,pages,notes,focus_id,created_at)
         VALUES(?1,?2,?3,?4,?5,?6,?7,?8) ON CONFLICT(id) DO NOTHING"
    );
    if db.execute(
        &sql,
        params![id, owner, day, minutes, pages, notes.trim(), focus, now],
    )? != 0
        && kind == Kind::Book
    {
        db.execute("UPDATE ritual_books SET current_page=min(current_page+?2,coalesce(total_pages,1000000)),
            starts_on=coalesce(starts_on,?3), status=CASE WHEN status='want' THEN 'reading' ELSE status END,
            updated_at=?4 WHERE id=?1",params![owner,pages,day,now])?;
    }
    Ok(())
}

pub fn image(db: &Connection, id: &str) -> Result<Vec<u8>> {
    validate_id(id)?;
    db.query_row("SELECT png FROM ritual_images WHERE id=?1", [id], |r| {
        r.get(0)
    })
    .optional()?
    .ok_or(error("This image is no longer available."))
}

pub(crate) fn connected_book_image(db: &Connection, id: &str) -> Result<Vec<u8>> {
    validate_id(id)?;
    let is_book_cover = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM ritual_images i JOIN ritual_books b ON b.id=i.book_id WHERE i.id=?1)",
        [id],
        |row| row.get::<_, bool>(0),
    )?;
    if !is_book_cover {
        return Err(error("This Reading Shelf cover is no longer available."));
    }
    let bytes = image(db, id)?;
    if bytes.len() > 12 * 1024 * 1024
        || image::guess_format(&bytes).ok() != Some(image::ImageFormat::Png)
    {
        return Err(error("This Reading Shelf cover is invalid or too large."));
    }
    Ok(bytes)
}

fn rows<T>(
    db: &Connection,
    sql: &str,
    map: impl FnMut(&Row<'_>) -> rusqlite::Result<T>,
) -> Result<Vec<T>> {
    let mut query = db.prepare(sql)?;
    Ok(query.query_map([], map)?.collect::<rusqlite::Result<_>>()?)
}

fn string(r: &Row<'_>, i: usize) -> rusqlite::Result<String> {
    r.get(i)
}
fn optional_string(r: &Row<'_>, i: usize) -> rusqlite::Result<Option<String>> {
    r.get(i)
}
fn number(r: &Row<'_>, i: usize) -> rusqlite::Result<i64> {
    r.get(i)
}
fn optional_number(r: &Row<'_>, i: usize) -> rusqlite::Result<Option<i64>> {
    r.get(i)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    today: String,
    habits: Vec<Value>,
    logs: Vec<Value>,
    books: Vec<Value>,
    hobbies: Vec<Value>,
    sessions: Vec<Value>,
    milestones: Vec<Value>,
    reminders: Vec<Value>,
    water_logs: Vec<Value>,
    focus_sources: Vec<Value>,
    meditation_sources: Vec<Value>,
    selected: Option<String>,
}

fn snapshot<T: TimeZone>(
    db: &Connection,
    tz: &T,
    now: i64,
    selected: Option<String>,
) -> Result<Snapshot> {
    let day = today(tz, now);
    let habits = rows(db, "SELECT * FROM ritual_habits ORDER BY rank,id", |r| {
        Ok(json!({
            "id":string(r,0)?,"name":string(r,1)?,"description":string(r,2)?,"category":string(r,3)?,"icon":string(r,4)?,"color":string(r,5)?,
            "startsOn":string(r,6)?,"endsOn":optional_string(r,7)?,"weekdays":number(r,8)?,"restDays":number(r,9)?,
            "target":r.get::<_,Option<f64>>(10)?,"unit":string(r,11)?,"archivedAt":optional_number(r,13)?
        }))
    })?;
    let logs = rows(
        db,
        "SELECT habit_id,day,status,amount,moved_to,meditation_id FROM ritual_habit_logs ORDER BY day DESC",
        |r| {
            Ok(json!({
                "habitId":string(r,0)?,"day":string(r,1)?,"status":string(r,2)?,"amount":r.get::<_,Option<f64>>(3)?,"movedTo":optional_string(r,4)?,"meditationId":optional_string(r,5)?
            }))
        },
    )?;
    let books = rows(
        db,
        "SELECT b.*,i.id FROM ritual_books b LEFT JOIN ritual_images i ON i.book_id=b.id ORDER BY b.favorite DESC,b.updated_at DESC,b.id",
        |r| {
            Ok(json!({
                "id":string(r,0)?,"title":string(r,1)?,"author":string(r,2)?,"genre":string(r,3)?,"totalPages":optional_number(r,4)?,"currentPage":number(r,5)?,"status":string(r,6)?,
                "startsOn":optional_string(r,7)?,"finishedOn":optional_string(r,8)?,"notes":string(r,9)?,"favorite":r.get::<_,bool>(10)?,"goalPages":optional_number(r,11)?,"archivedAt":optional_number(r,12)?,"imageId":optional_string(r,14)?
            }))
        },
    )?;
    let hobbies = rows(
        db,
        "SELECT h.*,i.id FROM ritual_hobbies h LEFT JOIN ritual_images i ON i.hobby_id=h.id ORDER BY h.updated_at DESC,h.id",
        |r| {
            Ok(json!({
                "id":string(r,0)?,"name":string(r,1)?,"description":string(r,2)?,"icon":string(r,3)?,"goals":string(r,4)?,"notes":string(r,5)?,"weekdays":number(r,6)?,"archivedAt":optional_number(r,7)?,"imageId":optional_string(r,9)?
            }))
        },
    )?;
    let sessions = rows(
        db,
        "SELECT * FROM ritual_sessions ORDER BY day DESC,created_at DESC,id",
        |r| {
            Ok(json!({
                "id":string(r,0)?,"bookId":optional_string(r,1)?,"hobbyId":optional_string(r,2)?,"day":string(r,3)?,"minutes":number(r,4)?,"pages":number(r,5)?,"notes":string(r,6)?,"focusId":optional_string(r,7)?
            }))
        },
    )?;
    let milestones = rows(
        db,
        "SELECT * FROM ritual_milestones ORDER BY day DESC,id",
        |r| {
            Ok(
                json!({"id":string(r,0)?,"hobbyId":string(r,1)?,"title":string(r,2)?,"day":string(r,3)?,"notes":string(r,4)?}),
            )
        },
    )?;
    let sources = |sql| {
        rows(db, sql, |r| {
            Ok(
                json!({"id":string(r,0)?,"minutes":number(r,1)?,"day":today(tz,number(r,2)?).to_string(),"at":number(r,2)?}),
            )
        })
    };
    Ok(Snapshot {
        today: day.to_string(),
        habits,
        logs,
        books,
        hobbies,
        sessions,
        milestones,
        selected,
        reminders: schedules::snapshot(db)?,
        water_logs: rows(
            db,
            "SELECT * FROM ritual_water_logs ORDER BY logged_at DESC,id LIMIT 100",
            |r| Ok(json!({"id":string(r,0)?,"day":string(r,1)?,"at":number(r,2)?})),
        )?,
        focus_sources: sources(
            "SELECT id,duration_minutes,completed_at FROM focus_sessions ORDER BY completed_at DESC,id LIMIT 200",
        )?,
        meditation_sources: sources(
            "SELECT id,duration_minutes,completed_at FROM meditation_sessions ORDER BY completed_at DESC,id LIMIT 200",
        )?,
    })
}

pub fn update<T: TimeZone>(
    db: &Connection,
    action: Option<Action>,
    tz: &T,
    now: i64,
) -> Result<Snapshot> {
    let Some(action) = action else {
        return snapshot(db, tz, now, None);
    };
    let tx = Transaction::new_unchecked(db, TransactionBehavior::Immediate)?;
    let result = apply_in_transaction(&tx, action, tz, now)?;
    tx.commit()?;
    Ok(result)
}

pub(crate) fn apply_in_transaction<T: TimeZone>(
    db: &Connection,
    action: Action,
    tz: &T,
    now: i64,
) -> Result<Snapshot> {
    let mut selected = None;
    match action {
        Action::SaveHabit { id, input } => {
            let id = save_habit(&db, id, input, now)?;
            schedules::sync_owner(&db, Kind::Habit, &id, tz, now)?;
            selected = Some(id);
        }
        Action::SaveBook { id, input } => {
            let id = save_book(&db, id, input, today(tz, now), now)?;
            schedules::sync_owner(&db, Kind::Book, &id, tz, now)?;
            selected = Some(id);
        }
        Action::SaveHobby { id, input } => {
            let id = save_hobby(&db, id, input, now)?;
            schedules::sync_owner(&db, Kind::Hobby, &id, tz, now)?;
            selected = Some(id);
        }
        Action::Archive { kind, id, archived } => {
            kind.find(&db, &id, false)?;
            db.execute(
                &format!(
                    "UPDATE {} SET archived_at=?2,updated_at=?3 WHERE id=?1",
                    kind.table()?
                ),
                params![id, archived.then_some(now), now],
            )?;
            schedules::sync_owner(&db, kind, &id, tz, now)?;
        }
        Action::Delete { kind, id } => {
            kind.find(&db, &id, false)?;
            schedules::cancel_owner(&db, kind, &id, now)?;
            db.execute(&format!("DELETE FROM {} WHERE id=?1", kind.table()?), [id])?;
        }
        Action::MoveHabit { id, earlier } => move_habit(&db, &id, earlier)?,
        Action::LogHabit {
            id,
            day,
            status,
            amount,
            moved_to,
            meditation_id,
        } => log_habit(
            &db,
            &id,
            &day,
            status.as_deref(),
            amount,
            moved_to.as_deref(),
            meditation_id.as_deref(),
            tz,
            now,
        )?,
        Action::SaveReminder { kind, id, input } => {
            schedules::save(&db, kind, id.as_deref(), input, tz, now)?
        }
        Action::LogWater { id, undo } => {
            validate_id(&id)?;
            if undo {
                db.execute("DELETE FROM ritual_water_logs WHERE id=?1", [id])?;
            } else {
                db.execute(
                    "INSERT INTO ritual_water_logs VALUES(?1,?2,?3) ON CONFLICT(id) DO NOTHING",
                    params![id, today(tz, now).to_string(), now],
                )?;
            }
        }
        Action::LogSession {
            kind,
            owner_id,
            id,
            day,
            minutes,
            pages,
            notes,
            focus_id,
        } => log_session(
            &db,
            kind,
            &owner_id,
            &id,
            &day,
            minutes,
            pages,
            &notes,
            focus_id.as_deref(),
            tz,
            now,
        )?,
        Action::DeleteSession { id } => {
            validate_id(&id)?;
            db.execute("DELETE FROM ritual_sessions WHERE id=?1", [id])?;
        }
        Action::SaveMilestone {
            id,
            hobby_id,
            title,
            day,
            notes,
        } => {
            Kind::Hobby.find(&db, &hobby_id, true)?;
            fields(&[(&title, 120), (&notes, 2400)], &title)?;
            if date(&day)? > today(tz, now) {
                return Err(error("Choose today or an earlier day for this milestone."));
            }
            if let Some(id) = &id {
                validate_id(id)?;
            }
            db.execute("INSERT INTO ritual_milestones VALUES(?1,?2,?3,?4,?5) ON CONFLICT(id) DO UPDATE SET title=excluded.title,day=excluded.day,notes=excluded.notes WHERE hobby_id=excluded.hobby_id",
                params![id.unwrap_or_else(uuid),hobby_id,title.trim(),day,notes.trim()])?;
        }
        Action::DeleteMilestone { id } => {
            validate_id(&id)?;
            db.execute("DELETE FROM ritual_milestones WHERE id=?1", [id])?;
        }
        Action::SaveImage {
            kind,
            id,
            name,
            payload,
        } => {
            let column = kind.media_column()?;
            kind.find(&db, &id, true)?;
            let png = crate::dreamscape::converted_image(&name, &payload)?;
            db.execute(&format!("INSERT INTO ritual_images(id,{column},png) VALUES(?1,?2,?3) ON CONFLICT({column}) DO UPDATE SET id=excluded.id,png=excluded.png"),params![uuid(),id,png])?;
        }
        Action::RemoveImage { kind, id } => {
            let column = kind.media_column()?;
            kind.find(&db, &id, true)?;
            db.execute(
                &format!("DELETE FROM ritual_images WHERE {column}=?1"),
                [id],
            )?;
        }
    }
    snapshot(db, tz, now, selected)
}
