use crate::{
    reminders,
    storage::{self, Result, StorageError},
};
use chrono::{DateTime, Days, Local, NaiveDate, TimeZone, Utc};
use rusqlite::{Connection, OptionalExtension, Row, Transaction, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[cfg(test)]
mod tests;

const MINUTE: i64 = 60_000;
const MAX_INSTANT: i64 = 253_402_300_799_999;
const MAX_ATTACHMENT: usize = 5 * 1024 * 1024;

fn invalid(message: &'static str) -> StorageError {
    StorageError::Message(message)
}

fn uuid(id: &str) -> Result<()> {
    Uuid::parse_str(id).map_err(|_| invalid("Invalid learning record identifier."))?;
    Ok(())
}

fn supplied(value: &str, max: usize) -> bool {
    value.chars().count() <= max
        && value
            .chars()
            .all(|c| !c.is_control() || matches!(c, '\t' | '\r' | '\n'))
}

fn title(value: &str) -> Result<()> {
    if value.trim().is_empty() || !supplied(value, 100) {
        return Err(invalid("Enter a title of 1–100 characters."));
    }
    Ok(())
}

fn notes(value: &str) -> Result<()> {
    if !supplied(value, 4000) {
        return Err(invalid(
            "Enter up to 4,000 characters of notes or description.",
        ));
    }
    Ok(())
}

fn link(value: &str) -> Result<()> {
    if !value.is_empty()
        && (!supplied(value, 2048)
            || value.chars().any(|c| c.is_control() || c.is_whitespace())
            || url::Url::parse(value)
                .ok()
                .is_none_or(|url| !matches!(url.scheme(), "https" | "http") || !url.has_host()))
    {
        return Err(invalid("Use an absolute HTTP or HTTPS link."));
    }
    Ok(())
}

fn date(value: &str) -> Result<NaiveDate> {
    value
        .parse::<NaiveDate>()
        .ok()
        .filter(|day| day.to_string() == value && ("1970-01-01"..="9998-12-31").contains(&value))
        .ok_or(invalid("Choose a valid calendar date."))
}

fn optional_date(value: &Option<String>) -> Result<()> {
    if let Some(value) = value {
        date(value)?;
    }
    Ok(())
}

fn choice(value: &str, options: &[&str]) -> Result<()> {
    if !options.contains(&value) {
        return Err(invalid("Choose one of the listed options."));
    }
    Ok(())
}

fn difficulty(value: &str) -> Result<()> {
    choice(value, &["easy", "moderate", "hard"])
}

fn range(value: i64, min: i64, max: i64) -> Result<()> {
    if !(min..=max).contains(&value) {
        return Err(invalid("Enter a number within the allowed range."));
    }
    Ok(())
}

fn session_times(start: i64, end: i64, now: i64) -> Result<()> {
    if !(0..=MAX_INSTANT).contains(&start)
        || !(0..=now.min(MAX_INSTANT)).contains(&end)
        || !(MINUTE..=24 * 60 * MINUTE).contains(&(end - start))
    {
        return Err(invalid(
            "Choose a completed session lasting between one minute and 24 hours.",
        ));
    }
    Ok(())
}

fn parent(db: &Connection, table: &'static str, value: &str) -> Result<()> {
    uuid(value)?;
    if !db.query_row(
        &format!("SELECT EXISTS(SELECT 1 FROM {table} WHERE id=?1)"),
        [value],
        |row| row.get::<_, bool>(0),
    )? {
        return Err(invalid("Choose an existing learning record."));
    }
    Ok(())
}

fn fixed_parent(
    db: &Connection,
    entity: Entity,
    id: Option<&str>,
    column: &'static str,
    value: &str,
) -> Result<()> {
    if let Some(id) = id {
        let current: Option<String> = db
            .query_row(
                &format!("SELECT {column} FROM {} WHERE id=?1", entity.table()),
                [id],
                |row| row.get(0),
            )
            .optional()?;
        if current.as_deref() != Some(value) {
            return Err(invalid(
                "This record no longer belongs to the selected group.",
            ));
        }
    }
    Ok(())
}

fn rows<T>(
    db: &Connection,
    sql: &str,
    read: impl FnMut(&Row<'_>) -> rusqlite::Result<T>,
) -> Result<Vec<T>> {
    Ok(db
        .prepare(sql)?
        .query_map([], read)?
        .collect::<rusqlite::Result<_>>()?)
}

macro_rules! records {
    ($( $variant:ident, $record:ident, $input:ident, $key:ident, $table:literal, $order:literal {
        $( $field:ident : $ty:ty ),+ $(,)?
    } )+) => {
        $(
            #[derive(Deserialize, Serialize)]
            #[serde(rename_all = "camelCase", deny_unknown_fields)]
            pub struct $input { $( $field: $ty ),+ }

            #[derive(Serialize)]
            pub struct $record {
                id: String,
                #[serde(flatten)]
                input: $input,
            }
        )+

        #[derive(Clone, Copy, Deserialize)]
        #[serde(rename_all = "camelCase")]
        pub enum Entity { $( $variant ),+ }

        impl Entity {
            fn table(self) -> &'static str {
                match self { $( Self::$variant => $table ),+ }
            }
        }

        #[derive(Deserialize)]
        #[serde(tag = "entity", content = "input", rename_all = "camelCase", deny_unknown_fields)]
        pub enum RecordInput { $( $variant($input) ),+ }

        impl RecordInput {
            fn entity(&self) -> Entity {
                match self { $( Self::$variant(_) => Entity::$variant ),+ }
            }

            fn persist(&self, db: &Connection, id: &str) -> Result<()> {
                match self {
                    $( Self::$variant(input) => {
                        let mut columns = vec!["id"];
                        columns.extend([$(stringify!($field)),+]);
                        let values = (1..=columns.len()).map(|i| format!("?{i}")).collect::<Vec<_>>();
                        let assignments = columns[1..].iter().map(|field| format!("{field}=excluded.{field}")).collect::<Vec<_>>();
                        let sql = format!("INSERT INTO {} ({}) VALUES ({}) ON CONFLICT(id) DO UPDATE SET {}",
                            $table, columns.join(","), values.join(","), assignments.join(","));
                        db.execute(&sql, params![id, $(input.$field),+])?;
                    } ),+
                }
                Ok(())
            }
        }

        #[derive(Serialize)]
        #[serde(rename_all = "camelCase")]
        pub struct Snapshot {
            $( $key: Vec<$record>, )+
            topic_schedules: Vec<TopicSchedule>,
            revisions: Vec<Revision>,
            focus_sessions: Vec<LinkedFocus>,
            practice_reminders: Vec<PracticeReminder>,
            attachments: Vec<AttachmentInfo>,
        }

        pub fn snapshot(db: &Connection) -> Result<Snapshot> {
            Ok(Snapshot {
                $( $key: rows(db, concat!("SELECT id" $(, ",", stringify!($field))+, " FROM ", $table, " ORDER BY ", $order), |row| {
                    Ok($record {
                        id: row.get("id")?,
                        input: $input { $( $field: row.get(stringify!($field))? ),+ },
                    })
                })?, )+
                topic_schedules: rows(db, "SELECT id,revision_due,reminder_id FROM topics", |r| Ok(TopicSchedule {
                    topic_id: r.get(0)?, due_on: r.get(1)?, reminder_id: r.get(2)?,
                }))?,
                revisions: rows(db, "SELECT id,topic_id,completed_at,scheduled_on,notes FROM revisions ORDER BY completed_at DESC,id", |r| Ok(Revision {
                    id: r.get(0)?, topic_id: r.get(1)?, completed_at: r.get(2)?, scheduled_on: r.get(3)?, notes: r.get(4)?,
                }))?,
                focus_sessions: rows(db, "SELECT id,subject_id,topic_id,skill_id,duration_minutes,completed_at,started_at
                    FROM focus_sessions WHERE subject_id IS NOT NULL OR skill_id IS NOT NULL ORDER BY completed_at DESC,id", |r| Ok(LinkedFocus {
                    id: r.get(0)?, subject_id: r.get(1)?, topic_id: r.get(2)?, skill_id: r.get(3)?, duration_minutes: r.get(4)?, ended_at: r.get(5)?, started_at: r.get(6)?,
                }))?,
                practice_reminders: rows(db, "SELECT s.id,r.id,r.local_date,r.local_minute,r.repeat,r.weekdays
                    FROM skills s JOIN reminders r ON r.id=s.reminder_id", |r| Ok(PracticeReminder {
                    skill_id: r.get(0)?, reminder_id: r.get(1)?, local_date: r.get(2)?, local_minute: r.get(3)?, repeat: r.get(4)?, weekdays: r.get(5)?,
                }))?,
                attachments: rows(db, "SELECT certificate_id,name FROM certificate_attachments", |r| Ok(AttachmentInfo {
                    certificate_id: r.get(0)?, name: r.get(1)?,
                }))?,
            })
        }
    };
}

records! {
    Course, Course, CourseInput, courses, "courses", "title COLLATE NOCASE,id" {
        title: String, description: String, period: String, archived: bool,
        accent: String, icon: String, emblem: String
    }
    Semester, Semester, SemesterInput, semesters, "semesters", "starts_on,title,id" {
        course_id: String, title: String, starts_on: Option<String>, ends_on: Option<String>
    }
    Subject, Subject, SubjectInput, subjects, "subjects", "title COLLATE NOCASE,id" {
        course_id: String, semester_id: Option<String>, title: String, color: String, icon: String,
        exam_on: Option<String>, weekly_minutes: i64, difficulty: String, notes: String, resource: String
    }
    Unit, Unit, UnitInput, units, "study_units", "rowid" { subject_id: String, title: String }
    Chapter, Chapter, ChapterInput, chapters, "chapters", "rowid" { unit_id: String, title: String }
    Topic, Topic, TopicInput, topics, "topics", "position,id" {
        chapter_id: String, title: String, difficulty: String, notes: String, estimated_minutes: i64,
        revision_interval: i64, reminder_minute: Option<u32>, completed: bool
    }
    Exam, Exam, ExamInput, exams, "exams", "exam_on,id" {
        subject_id: String, title: String, exam_on: String, scope: String, status: String
    }
    StudySession, StudySession, StudySessionInput, study_sessions, "study_sessions", "ended_at DESC,id" {
        subject_id: Option<String>, topic_id: Option<String>, started_at: i64, ended_at: i64, notes: String
    }
    Skill, Skill, SkillInput, skills, "skills", "title COLLATE NOCASE,id" {
        title: String, category: String, description: String, goal: String, deadline: Option<String>,
        weekly_minutes: i64, archived: bool
    }
    Milestone, Milestone, MilestoneInput, milestones, "skill_milestones", "position,id" {
        skill_id: String, title: String, target_on: Option<String>, completed: bool, resource: String, notes: String
    }
    Step, Step, StepInput, steps, "skill_steps", "rowid" {
        milestone_id: String, title: String, target_on: Option<String>, completed: bool, resource: String, notes: String
    }
    PracticeSession, PracticeSession, PracticeSessionInput, practice_sessions, "practice_sessions", "ended_at DESC,id" {
        skill_id: Option<String>, started_at: i64, ended_at: i64, notes: String
    }
    Certificate, Certificate, CertificateInput, certificates, "certificates", "completed_on DESC,id" {
        skill_id: String, title: String, issuer: String, completed_on: String, verification: String
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TopicSchedule {
    topic_id: String,
    due_on: Option<String>,
    reminder_id: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Revision {
    id: String,
    topic_id: String,
    completed_at: i64,
    scheduled_on: Option<String>,
    notes: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LinkedFocus {
    id: String,
    subject_id: Option<String>,
    topic_id: Option<String>,
    skill_id: Option<String>,
    duration_minutes: i64,
    ended_at: i64,
    started_at: Option<i64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PracticeReminder {
    skill_id: String,
    reminder_id: String,
    local_date: String,
    local_minute: u32,
    repeat: String,
    weekdays: u8,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AttachmentInfo {
    certificate_id: String,
    name: String,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Attachment {
    name: String,
    data: Vec<u8>,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Direction {
    Up,
    Down,
}

#[derive(Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Action {
    Save {
        id: Option<String>,
        record: RecordInput,
        attachment: Option<Attachment>,
        remove_attachment: Option<bool>,
    },
    Delete {
        entity: Entity,
        id: String,
    },
    Move {
        entity: Entity,
        id: String,
        direction: Direction,
    },
    Revise {
        id: String,
        notes: String,
    },
    PracticeReminder {
        id: String,
        local_date: String,
        local_minute: u32,
        repeat: String,
        weekdays: u8,
    },
    ClearPracticeReminder {
        id: String,
    },
}

fn course_subject(db: &Connection, subject: &str, active: bool) -> Result<()> {
    uuid(subject)?;
    let archived = db
        .query_row(
            "SELECT c.archived FROM subjects s JOIN courses c ON c.id=s.course_id WHERE s.id=?1",
            [subject],
            |r| r.get::<_, bool>(0),
        )
        .optional()?;
    if archived.is_none() || (active && archived == Some(true)) {
        return Err(invalid("Choose a subject from an active course."));
    }
    Ok(())
}

pub fn validate_focus(
    db: &Connection,
    subject: Option<&str>,
    topic: Option<&str>,
    skill: Option<&str>,
) -> Result<()> {
    if skill.is_some() && (subject.is_some() || topic.is_some()) {
        return Err(invalid("Choose either a study target or a skill."));
    }
    validate_study_target(db, subject, topic, true)?;
    if let Some(skill) = skill {
        active_skill(db, skill, true)?;
    }
    Ok(())
}

fn validate_study_target(
    db: &Connection,
    subject: Option<&str>,
    topic: Option<&str>,
    active: bool,
) -> Result<()> {
    if let Some(subject) = subject {
        course_subject(db, subject, active)?;
    }
    if let Some(topic) = topic {
        uuid(topic)?;
        let owner = db
            .query_row(
                "SELECT subject_id FROM topic_subjects WHERE topic_id=?1",
                [topic],
                |r| r.get::<_, String>(0),
            )
            .optional()?;
        if owner.is_none() || owner.as_deref() != subject {
            return Err(invalid("Choose a topic belonging to the selected subject."));
        }
    }
    Ok(())
}

fn active_skill(db: &Connection, id: &str, active: bool) -> Result<()> {
    uuid(id)?;
    let archived = db
        .query_row("SELECT archived FROM skills WHERE id=?1", [id], |r| {
            r.get::<_, bool>(0)
        })
        .optional()?;
    if archived.is_none() || (active && archived == Some(true)) {
        return Err(invalid("Choose an active skill."));
    }
    Ok(())
}

fn validate(db: &Connection, id: Option<&str>, input: &RecordInput, now: i64) -> Result<()> {
    let entity = input.entity();
    let owner = |table, column, key: &str| -> Result<()> {
        parent(db, table, key)?;
        fixed_parent(db, entity, id, column, key)
    };
    match input {
        RecordInput::Course(x) => {
            title(&x.title)?;
            notes(&x.description)?;
            if !supplied(&x.period, 120) {
                return Err(invalid("Enter a study period up to 120 characters."));
            }
            choice(
                &x.accent,
                &["lavender", "pink", "sage", "peach", "gold", "blue"],
            )?;
            choice(
                &x.icon,
                &[
                    "lucide:book",
                    "lucide:moon",
                    "lucide:sparkles",
                    "lucide:atom",
                    "lucide:code",
                    "lucide:globe",
                    "lucide:music",
                    "lucide:palette",
                    "sticker:open-book",
                    "sticker:shooting-star",
                    "sticker:constellation",
                    "sticker:rose-planet",
                    "sticker:observatory",
                ],
            )?;
            choice(
                &x.emblem,
                &[
                    "none",
                    "sleepy-moon",
                    "smiling-star",
                    "lavender-sprig",
                    "daisy",
                    "lilac-butterfly",
                    "gold-moth",
                    "moon-book",
                    "open-book",
                    "telescope",
                    "observatory",
                    "constellation",
                    "rose-planet",
                    "shooting-star",
                ],
            )?;
        }
        RecordInput::Semester(x) => {
            owner("courses", "course_id", &x.course_id)?;
            title(&x.title)?;
            optional_date(&x.starts_on)?;
            optional_date(&x.ends_on)?;
            if matches!((&x.starts_on, &x.ends_on), (Some(start), Some(end)) if start > end) {
                return Err(invalid("The end of a semester must follow its start."));
            }
        }
        RecordInput::Subject(x) => {
            owner("courses", "course_id", &x.course_id)?;
            title(&x.title)?;
            if let Some(semester) = &x.semester_id {
                uuid(semester)?;
                let belongs = db.query_row(
                    "SELECT EXISTS(SELECT 1 FROM semesters WHERE id=?1 AND course_id=?2)",
                    params![semester, x.course_id],
                    |r| r.get::<_, bool>(0),
                )?;
                if !belongs {
                    return Err(invalid("Choose a semester from this course."));
                }
            }
            choice(&x.color, &["lavender", "rose", "sky", "mint", "gold"])?;
            choice(&x.icon, &["book", "atom", "code", "globe", "music", "star"])?;
            optional_date(&x.exam_on)?;
            range(x.weekly_minutes, 0, 10_080)?;
            difficulty(&x.difficulty)?;
            notes(&x.notes)?;
            link(&x.resource)?;
        }
        RecordInput::Unit(x) => {
            owner("subjects", "subject_id", &x.subject_id)?;
            title(&x.title)?;
        }
        RecordInput::Chapter(x) => {
            owner("study_units", "unit_id", &x.unit_id)?;
            title(&x.title)?;
        }
        RecordInput::Topic(x) => {
            owner("chapters", "chapter_id", &x.chapter_id)?;
            title(&x.title)?;
            difficulty(&x.difficulty)?;
            notes(&x.notes)?;
            range(x.estimated_minutes, 0, 1440)?;
            range(x.revision_interval, 0, 365)?;
            if let Some(minute) = x.reminder_minute {
                range(minute.into(), 0, 1439)?;
            }
        }
        RecordInput::Exam(x) => {
            owner("subjects", "subject_id", &x.subject_id)?;
            title(&x.title)?;
            date(&x.exam_on)?;
            notes(&x.scope)?;
            choice(&x.status, &["planned", "preparing", "ready", "completed"])?;
        }
        RecordInput::StudySession(x) => {
            if x.subject_id.is_none() {
                return Err(invalid("Choose a subject for this session."));
            }
            validate_study_target(
                db,
                x.subject_id.as_deref(),
                x.topic_id.as_deref(),
                id.is_none(),
            )?;
            session_times(x.started_at, x.ended_at, now)?;
            notes(&x.notes)?;
        }
        RecordInput::Skill(x) => {
            title(&x.title)?;
            notes(&x.description)?;
            notes(&x.goal)?;
            optional_date(&x.deadline)?;
            if !supplied(&x.category, 100) {
                return Err(invalid("Enter a category up to 100 characters."));
            }
            range(x.weekly_minutes, 0, 10_080)?;
        }
        RecordInput::Milestone(x) => {
            owner("skills", "skill_id", &x.skill_id)?;
            title(&x.title)?;
            optional_date(&x.target_on)?;
            link(&x.resource)?;
            notes(&x.notes)?;
        }
        RecordInput::Step(x) => {
            owner("skill_milestones", "milestone_id", &x.milestone_id)?;
            title(&x.title)?;
            optional_date(&x.target_on)?;
            link(&x.resource)?;
            notes(&x.notes)?;
        }
        RecordInput::PracticeSession(x) => {
            active_skill(
                db,
                x.skill_id
                    .as_deref()
                    .ok_or(invalid("Choose a skill for this session."))?,
                id.is_none(),
            )?;
            session_times(x.started_at, x.ended_at, now)?;
            notes(&x.notes)?;
        }
        RecordInput::Certificate(x) => {
            owner("skills", "skill_id", &x.skill_id)?;
            title(&x.title)?;
            title(&x.issuer)?;
            date(&x.completed_on)?;
            link(&x.verification)?;
        }
    }
    Ok(())
}

pub(crate) fn validate_attachment(file: &Attachment) -> Result<()> {
    let name = &file.name;
    let bytes = &file.data;
    let extension = name
        .rsplit_once('.')
        .map(|(_, ext)| ext.to_ascii_lowercase());
    let valid_type = match extension.as_deref() {
        Some("pdf") => bytes.starts_with(b"%PDF-"),
        Some("png") => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
        Some("jpg" | "jpeg") => bytes.starts_with(b"\xff\xd8\xff"),
        _ => false,
    };
    if name.is_empty()
        || !supplied(name, 200)
        || name
            .chars()
            .any(|c| c.is_control() || matches!(c, '/' | '\\' | ':'))
        || bytes.len() > MAX_ATTACHMENT
        || !valid_type
    {
        return Err(invalid("Attach a PDF, PNG, or JPEG file up to 5 MB."));
    }
    Ok(())
}

pub(crate) fn attachment_from_payload(name: String, payload: &str) -> Result<Attachment> {
    use base64::Engine;
    if payload.len() > MAX_ATTACHMENT.div_ceil(3) * 4 {
        return Err(invalid("Attach a PDF, PNG, or JPEG file up to 5 MB."));
    }
    let data = base64::engine::general_purpose::STANDARD
        .decode(payload)
        .map_err(|_| invalid("This certificate attachment could not be read."))?;
    let attachment = Attachment { name, data };
    validate_attachment(&attachment)?;
    Ok(attachment)
}

pub(crate) fn action_with_attachment(
    action: serde_json::Value,
    attachment: Attachment,
) -> Result<Action> {
    let parsed: Action = serde_json::from_value(action)
        .map_err(|_| invalid("Invalid certificate attachment action."))?;
    match parsed {
        Action::Save {
            id,
            record,
            attachment: None,
            remove_attachment,
        } if matches!(record.entity(), Entity::Certificate)
            && !remove_attachment.unwrap_or(false) =>
        {
            Ok(Action::Save {
                id,
                record,
                attachment: Some(attachment),
                remove_attachment: None,
            })
        }
        _ => Err(invalid("Attach a file while saving a certificate record.")),
    }
}

pub fn attachment(db: &Connection, id: &str) -> Result<Attachment> {
    uuid(id)?;
    db.query_row(
        "SELECT name,data FROM certificate_attachments WHERE certificate_id=?1",
        [id],
        |r| {
            Ok(Attachment {
                name: r.get(0)?,
                data: r.get(1)?,
            })
        },
    )
    .optional()?
    .ok_or(invalid("This certificate has no attachment."))
}

pub(crate) fn encoded_attachment(db: &Connection, id: &str) -> Result<serde_json::Value> {
    use base64::Engine;
    let file = attachment(db, id)?;
    validate_attachment(&file)?;
    Ok(serde_json::json!({
        "name": file.name,
        "payload": base64::engine::general_purpose::STANDARD.encode(file.data),
    }))
}

fn order_scope(entity: Entity) -> Result<(&'static str, &'static str)> {
    match entity {
        Entity::Topic => Ok(("topics", "chapter_id")),
        Entity::Milestone => Ok(("skill_milestones", "skill_id")),
        _ => Err(invalid("This type of record cannot be reordered.")),
    }
}

fn append(db: &Connection, entity: Entity, id: &str) -> Result<()> {
    let (table, owner) = order_scope(entity)?;
    db.execute(&format!("UPDATE {table} AS item SET position=(SELECT coalesce(max(position),0)+1
        FROM {table} AS sibling WHERE sibling.{owner}=item.{owner} AND sibling.id<>item.id) WHERE id=?1"), [id])?;
    Ok(())
}

fn move_record(db: &Connection, entity: Entity, id: &str, direction: Direction) -> Result<()> {
    let (table, owner) = order_scope(entity)?;
    parent(db, table, id)?;
    let mut q = db.prepare(&format!("SELECT id FROM {table} WHERE {owner}=(SELECT {owner} FROM {table} WHERE id=?1) ORDER BY position,id"))?;
    let mut ids = q
        .query_map([id], |r| r.get::<_, String>(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let index = ids
        .iter()
        .position(|key| key == id)
        .ok_or(invalid("This record no longer exists."))?;
    let other = match direction {
        Direction::Up => index.checked_sub(1),
        Direction::Down => (index + 1 < ids.len()).then_some(index + 1),
    };
    if let Some(other) = other {
        ids.swap(index, other);
        let mut update = db.prepare(&format!("UPDATE {table} SET position=?2 WHERE id=?1"))?;
        for (i, key) in ids.iter().enumerate() {
            update.execute(params![key, i as i64])?;
        }
    }
    Ok(())
}

fn local_day<T: TimeZone>(tz: &T, instant: i64) -> Result<NaiveDate> {
    Ok(DateTime::<Utc>::from_timestamp_millis(instant)
        .ok_or(invalid("Could not read the local date."))?
        .with_timezone(tz)
        .date_naive())
}

fn topic_due<T: TimeZone>(
    db: &Connection,
    id: &str,
    tz: &T,
    base: i64,
    interval: i64,
) -> Result<()> {
    let due = if interval == 0 {
        None
    } else {
        Some(
            local_day(tz, base)?
                .checked_add_days(Days::new(interval as u64))
                .ok_or(invalid("The revision date is outside the calendar."))?
                .to_string(),
        )
    };
    db.execute(
        "UPDATE topics SET revision_due=?2 WHERE id=?1",
        params![id, due],
    )?;
    Ok(())
}

fn schedule_topic<T: TimeZone>(db: &Connection, id: &str, tz: &T, now: i64) -> Result<()> {
    let (title, due, minute, prior, archived) = db.query_row(
        "SELECT t.title,t.revision_due,t.reminder_minute,t.reminder_id,c.archived
         FROM topics t JOIN topic_subjects ts ON ts.topic_id=t.id
         JOIN subjects s ON s.id=ts.subject_id JOIN courses c ON c.id=s.course_id WHERE t.id=?1",
        [id],
        |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, Option<String>>(1)?,
                r.get::<_, Option<u32>>(2)?,
                r.get::<_, Option<String>>(3)?,
                r.get::<_, bool>(4)?,
            ))
        },
    )?;
    let name = format!("Revise {title}");
    if let (Some(day), Some(minute), false) = (due, minute, archived) {
        if let Some(key) = &prior {
            let same: bool = db.query_row(
                "SELECT EXISTS(SELECT 1 FROM reminders WHERE id=?1 AND title=?2
                AND repeat='once' AND local_date=?3 AND local_minute=?4)",
                params![key, name, day, minute],
                |r| r.get(0),
            )?;
            if same {
                return Ok(());
            }
        }
        if reminders::future_one_time(tz, &day, minute, now)? {
            if let Some(key) = prior {
                reminders::cancel_schedule(db, &key, now)?;
            }
            let key = reminders::save_learning(
                db,
                None,
                name,
                "once".to_owned(),
                day,
                minute,
                0,
                tz,
                now,
            )?;
            db.execute(
                "UPDATE topics SET reminder_id=?2 WHERE id=?1",
                params![id, key],
            )?;
            return Ok(());
        }
    }
    if let Some(key) = prior {
        reminders::cancel_schedule(db, &key, now)?;
        db.execute("UPDATE topics SET reminder_id=NULL WHERE id=?1", [id])?;
    }
    Ok(())
}

fn save<T: TimeZone>(
    db: &Connection,
    id: Option<String>,
    record: RecordInput,
    attachment: Option<Attachment>,
    remove_attachment: bool,
    tz: &T,
    now: i64,
) -> Result<()> {
    let entity = record.entity();
    if let Some(key) = &id {
        parent(db, entity.table(), key)?;
    }
    validate(db, id.as_deref(), &record, now)?;
    if attachment.is_some() || remove_attachment {
        if !matches!(entity, Entity::Certificate) || (attachment.is_some() && remove_attachment) {
            return Err(invalid("Choose one certificate attachment action."));
        }
        if let Some(file) = &attachment {
            validate_attachment(file)?;
        }
    }
    let new = id.is_none();
    let id = id.unwrap_or_else(|| Uuid::new_v4().to_string());
    let prior_topic = if matches!(entity, Entity::Topic) && !new {
        db.query_row(
            "SELECT completed,revision_interval FROM topics WHERE id=?1",
            [&id],
            |r| Ok((r.get::<_, bool>(0)?, r.get::<_, i64>(1)?)),
        )
        .optional()?
    } else {
        None
    };
    record.persist(db, &id)?;
    if new && matches!(entity, Entity::Topic | Entity::Milestone) {
        append(db, entity, &id)?;
    }
    match record {
        RecordInput::Topic(input) => {
            if !input.completed {
                topic_due(db, &id, tz, now, 0)?;
            } else if prior_topic != Some((true, input.revision_interval)) {
                let last: Option<i64> = db.query_row(
                    "SELECT max(completed_at) FROM revisions WHERE topic_id=?1",
                    [&id],
                    |r| r.get(0),
                )?;
                topic_due(db, &id, tz, last.unwrap_or(now), input.revision_interval)?;
            }
            schedule_topic(db, &id, tz, now)?;
        }
        RecordInput::Course(_) => {
            let mut q = db.prepare("SELECT t.id FROM topics t JOIN topic_subjects ts ON ts.topic_id=t.id
                JOIN subjects s ON s.id=ts.subject_id WHERE s.course_id=?1 AND (t.reminder_id IS NOT NULL OR t.reminder_minute IS NOT NULL)")?;
            for key in q.query_map([&id], |r| r.get::<_, String>(0))? {
                schedule_topic(db, &key?, tz, now)?;
            }
        }
        RecordInput::Skill(input) if input.archived => clear_practice(db, &id, now)?,
        RecordInput::Skill(input) => {
            db.execute(
                "UPDATE reminders SET title=?2 WHERE id=(SELECT reminder_id FROM skills WHERE id=?1)",
                params![id, format!("Practice {}", input.title)],
            )?;
        }
        _ => {}
    }
    if let Some(file) = attachment {
        db.execute(
            "INSERT INTO certificate_attachments VALUES(?1,?2,?3) ON CONFLICT(certificate_id)
            DO UPDATE SET name=excluded.name,data=excluded.data",
            params![id, file.name, file.data],
        )?;
    } else if remove_attachment {
        db.execute(
            "DELETE FROM certificate_attachments WHERE certificate_id=?1",
            [id],
        )?;
    }
    Ok(())
}

fn revise<T: TimeZone>(db: &Connection, id: &str, text: &str, tz: &T, now: i64) -> Result<()> {
    uuid(id)?;
    notes(text)?;
    let (interval, due, completed, archived) = db.query_row("SELECT t.revision_interval,t.revision_due,t.completed,c.archived
        FROM topics t JOIN topic_subjects ts ON ts.topic_id=t.id JOIN subjects s ON s.id=ts.subject_id
        JOIN courses c ON c.id=s.course_id WHERE t.id=?1", [id],
        |r| Ok((r.get::<_, i64>(0)?,r.get::<_, Option<String>>(1)?,r.get::<_, bool>(2)?,r.get::<_, bool>(3)?)))
        .optional()?.ok_or(invalid("This topic no longer exists."))?;
    if !completed || archived {
        return Err(invalid(
            "Complete this topic in an active course before recording a revision.",
        ));
    }
    db.execute(
        "INSERT INTO revisions VALUES(?1,?2,?3,?4,?5)",
        params![Uuid::new_v4().to_string(), id, now, due, text],
    )?;
    topic_due(db, id, tz, now, interval)?;
    schedule_topic(db, id, tz, now)?;
    Ok(())
}

fn clear_practice(db: &Connection, id: &str, now: i64) -> Result<()> {
    let former: Option<String> =
        db.query_row("SELECT reminder_id FROM skills WHERE id=?1", [id], |r| {
            r.get(0)
        })?;
    if let Some(key) = former {
        reminders::cancel_schedule(db, &key, now)?;
        db.execute("UPDATE skills SET reminder_id=NULL WHERE id=?1", [id])?;
    }
    Ok(())
}

pub fn apply(db: &Connection, action: Action) -> Result<Snapshot> {
    apply_at(db, action, &Local, storage::now()?)
}

fn apply_at<T: TimeZone>(db: &Connection, action: Action, tz: &T, now: i64) -> Result<Snapshot> {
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
        Action::Save {
            id,
            record,
            attachment,
            remove_attachment,
        } => {
            save(
                &tx,
                id,
                record,
                attachment,
                remove_attachment.unwrap_or(false),
                tz,
                now,
            )?;
        }
        Action::Delete { entity, id } => {
            uuid(&id)?;
            tx.execute(&format!("DELETE FROM {} WHERE id=?1", entity.table()), [id])?;
        }
        Action::Move {
            entity,
            id,
            direction,
        } => move_record(&tx, entity, &id, direction)?,
        Action::Revise { id, notes } => revise(&tx, &id, &notes, tz, now)?,
        Action::PracticeReminder {
            id,
            local_date,
            local_minute,
            repeat,
            weekdays,
        } => {
            active_skill(&tx, &id, true)?;
            let (title, existing): (String, Option<String>) = tx.query_row(
                "SELECT title,reminder_id FROM skills WHERE id=?1",
                [&id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )?;
            let key = reminders::save_learning(
                &tx,
                existing,
                format!("Practice {title}"),
                repeat,
                local_date,
                local_minute,
                weekdays,
                tz,
                now,
            )?;
            tx.execute(
                "UPDATE skills SET reminder_id=?2 WHERE id=?1",
                params![id, key],
            )?;
        }
        Action::ClearPracticeReminder { id } => {
            parent(&tx, "skills", &id)?;
            clear_practice(&tx, &id, now)?;
        }
    }
    snapshot(tx)
}
