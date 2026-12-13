use crate::storage::{self, Result, StorageError};
use rusqlite::{Connection, Transaction, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use std::path::Path;
use uuid::Uuid;

#[cfg(all(feature = "desktop", windows))]
pub(crate) mod windows;

const SECOND: i64 = 1_000;
const DAY: i64 = 86_400 * SECOND;
const INVALID: StorageError = StorageError::Message("Check your PC Activity settings.");
const UNCLASSIFIED: &str = "00000000-0000-4000-8000-000000000008";

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Preferences {
    idle_seconds: u32,
    retention: u32,
    show_summary: bool,
    break_enabled: bool,
    break_minutes: u32,
    break_start: u32,
    break_end: u32,
    break_message: String,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Mode {
    #[default]
    Off,
    Tracking,
    Paused,
}

#[derive(Clone, Debug, PartialEq)]
enum Observation {
    Idle,
    Active { identity: String, name: String },
}

#[derive(Debug)]
struct Sample {
    wall: i64,
    uptime: u64,
    observation: Option<Observation>,
}

#[derive(Debug)]
struct Segment {
    start: i64,
    end: i64,
    observation: Observation,
}

#[derive(Default)]
struct Tracker {
    mode: Mode,
    previous: Option<Sample>,
    pending: Vec<Segment>,
    active_ms: i64,
    break_ms: i64,
    break_sent: bool,
}

impl Tracker {
    fn change(&mut self, mode: Mode) {
        self.mode = mode;
        self.previous = None;
        self.active_ms = 0;
        self.break_ms = 0;
        self.break_sent = false;
    }

    fn accept(&mut self, sample: Sample, within_break_hours: bool) {
        if self.mode != Mode::Tracking {
            return;
        }
        let previous = self.previous.replace(sample);
        let current = self.previous.as_ref().unwrap();
        let interval = previous.as_ref().filter(|previous| {
            let elapsed = current.uptime.saturating_sub(previous.uptime);
            let wall = current.wall - previous.wall;
            (1..=5_000).contains(&elapsed) && wall > 0 && wall.abs_diff(elapsed as i64) <= 750
        });
        let both_active = interval.is_some_and(|last| {
            matches!(last.observation, Some(Observation::Active { .. }))
                && matches!(current.observation, Some(Observation::Active { .. }))
        });
        if both_active {
            let elapsed = current.wall - interval.unwrap().wall;
            self.active_ms += elapsed;
            self.break_ms = if within_break_hours {
                self.break_ms + elapsed
            } else {
                0
            };
        } else {
            self.active_ms = 0;
            self.break_ms = 0;
            self.break_sent = false;
        }
        if let Some(previous) = interval
            && let Some(observation) = &previous.observation
            && current.observation.as_ref() == Some(observation)
            && self.pending.len() < 30
        {
            self.pending.push(Segment {
                start: previous.wall,
                end: current.wall,
                observation: observation.clone(),
            });
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Status {
    mode: Mode,
    consent_at: Option<i64>,
    current_app: Option<String>,
    idle: bool,
    active_ms: i64,
    preferences: Preferences,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Application {
    id: String,
    identity: String,
    name: String,
    category_id: String,
    duration: i64,
}

#[derive(Serialize)]
struct Category {
    id: String,
    name: String,
    color: String,
}

#[derive(Serialize)]
struct Goal {
    id: String,
    title: String,
    completed: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Period {
    start: i64,
    end: i64,
    active_ms: i64,
    idle_ms: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TimelineEntry {
    id: String,
    name: Option<String>,
    color: Option<String>,
    start: i64,
    end: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Report {
    active_ms: i64,
    idle_ms: i64,
    app_count: u32,
    applications: Vec<Application>,
    categories: Vec<Category>,
    periods: Vec<Period>,
    timeline: Vec<TimelineEntry>,
    exclusions: Vec<String>,
    goals: Vec<Goal>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Query {
    start: i64,
    end: i64,
    boundaries: Vec<i64>,
    application: Option<String>,
    category: Option<String>,
    kind: Option<Kind>,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Active,
    Idle,
}

#[derive(Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub(crate) enum Action {
    Enable {
        confirmed: bool,
    },
    Pause,
    Resume,
    Stop,
    Revoke,
    Settings {
        preferences: Preferences,
    },
    Exclude {
        identity: String,
        delete_history: bool,
    },
    Include {
        identity: String,
    },
    Category {
        id: Option<String>,
        name: String,
        color: String,
    },
    Assign {
        application: String,
        category: Option<String>,
    },
    SaveGoal {
        title: String,
    },
    CompleteGoal {
        id: String,
        completed: bool,
    },
    DeleteGoal {
        id: String,
    },
    DeleteHistory {
        selection: Deletion,
        confirmed: bool,
    },
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub(crate) enum Deletion {
    Range { start: i64, end: i64 },
    Application { id: String },
    All,
}

fn read_preferences(db: &Connection) -> Result<(Option<i64>, Preferences)> {
    Ok(db.query_row(
        "SELECT consent_at,idle_seconds,retention,show_summary,break_enabled,break_minutes,break_start,break_end,break_message
         FROM activity_preferences",
        [],
        |r| Ok((r.get(0)?, Preferences {
            idle_seconds: r.get(1)?,
            retention: r.get(2)?,
            show_summary: r.get(3)?,
            break_enabled: r.get(4)?,
            break_minutes: r.get(5)?,
            break_start: r.get(6)?,
            break_end: r.get(7)?,
            break_message: r.get(8)?,
        })),
    )?)
}

fn status(db: &Connection, tracker: &Tracker) -> Result<Status> {
    let (consent_at, preferences) = read_preferences(db)?;
    let observation = tracker
        .previous
        .as_ref()
        .and_then(|sample| sample.observation.as_ref());
    Ok(Status {
        mode: tracker.mode,
        consent_at,
        current_app: match observation {
            Some(Observation::Active { name, .. }) => Some(name.clone()),
            _ => None,
        },
        idle: matches!(observation, Some(Observation::Idle)),
        active_ms: tracker.active_ms,
        preferences,
    })
}

#[cfg(test)]
fn connect(path: &Path) -> Result<Connection> {
    let db = storage::open_activity(path)?;
    db.pragma_update(None, "secure_delete", true)?;
    Ok(db)
}

fn identifier() -> String {
    Uuid::new_v4().to_string()
}

fn uuid(id: &str) -> Result<()> {
    if Uuid::parse_str(id).is_ok() {
        Ok(())
    } else {
        Err(INVALID)
    }
}

fn identity(value: &str) -> Result<String> {
    let value = value.trim();
    if value.is_empty()
        || value.chars().count() > 255
        || value
            .chars()
            .any(|c| c.is_control() || matches!(c, '/' | '\\' | ':'))
    {
        return Err(INVALID);
    }
    Ok(value.to_lowercase())
}

fn label(value: &str, max: usize) -> Result<&str> {
    let value = value.trim();
    if value.is_empty() || value.chars().count() > max || value.chars().any(char::is_control) {
        return Err(INVALID);
    }
    Ok(value)
}

fn range(start: i64, end: i64) -> Result<()> {
    if start >= 0 && end <= 253_402_300_799_999 && start < end {
        Ok(())
    } else {
        Err(INVALID)
    }
}

fn apply(db: &Connection, tracker: &mut Tracker, action: Action, now: i64) -> Result<()> {
    let (consent, previous_prefs) = read_preferences(db)?;
    match &action {
        Action::Enable { confirmed: false }
        | Action::DeleteHistory {
            confirmed: false, ..
        } => {
            return Err(StorageError::Message(
                "Confirm this PC Activity change to continue.",
            ));
        }
        Action::Resume if consent.is_none() || tracker.mode != Mode::Paused => return Err(INVALID),
        Action::Pause if tracker.mode != Mode::Tracking => return Err(INVALID),
        _ => {}
    }
    // Even when saving the last batch fails, stopping collection takes effect immediately.
    let mode = match action {
        Action::Enable { .. } | Action::Resume => Some(Mode::Tracking),
        Action::Pause => Some(Mode::Paused),
        Action::Stop | Action::Revoke => Some(Mode::Off),
        _ => None,
    };
    if let Some(Mode::Off | Mode::Paused) = mode {
        tracker.change(mode.unwrap());
    }
    flush(db, tracker)?;
    let tx = Transaction::new_unchecked(db, TransactionBehavior::Immediate)?;
    match action {
        Action::Enable { .. } => {
            tx.execute(
                "UPDATE activity_preferences SET consent_at=coalesce(consent_at,?1)",
                [now],
            )?;
        }
        Action::Revoke => {
            tx.execute(
                "UPDATE activity_preferences SET consent_at=NULL,break_enabled=0",
                [],
            )?;
        }
        Action::Settings { preferences: p } => {
            if !(30..=1800).contains(&p.idle_seconds)
                || ![0, 7, 30, 90, 365].contains(&p.retention)
                || !(15..=240).contains(&p.break_minutes)
                || p.break_start >= 1440
                || p.break_end >= 1440
            {
                return Err(INVALID);
            }
            let message = label(&p.break_message, 300)?;
            tx.execute(
                "UPDATE activity_preferences SET idle_seconds=?1,retention=?2,show_summary=?3,
                 break_enabled=?4,break_minutes=?5,break_start=?6,break_end=?7,break_message=?8",
                params![
                    p.idle_seconds,
                    p.retention,
                    p.show_summary,
                    p.break_enabled,
                    p.break_minutes,
                    p.break_start,
                    p.break_end,
                    message
                ],
            )?;
            prune(&tx, p.retention, now)?;
            if previous_prefs.idle_seconds != p.idle_seconds
                || previous_prefs.break_minutes != p.break_minutes
                || previous_prefs.break_start != p.break_start
                || previous_prefs.break_end != p.break_end
                || previous_prefs.break_enabled != p.break_enabled
            {
                tracker.change(tracker.mode);
                cancel_breaks(&tx)?;
            }
        }
        Action::Exclude {
            identity: value,
            delete_history,
        } => {
            let value = identity(&value)?;
            tx.execute(
                "INSERT OR IGNORE INTO activity_exclusions VALUES(?1)",
                [&value],
            )?;
            if delete_history {
                tx.execute(
                    "DELETE FROM activity_applications WHERE identity=?1",
                    [&value],
                )?;
            }
            tracker.change(tracker.mode);
        }
        Action::Include { identity: value } => {
            tx.execute(
                "DELETE FROM activity_exclusions WHERE identity=?1",
                [identity(&value)?],
            )?;
        }
        Action::Category { id, name, color } => {
            let name = label(&name, 40)?;
            if color.len() != 7
                || !color.starts_with('#')
                || !color[1..].bytes().all(|b| b.is_ascii_hexdigit())
            {
                return Err(INVALID);
            }
            if let Some(id) = id {
                uuid(&id)?;
                tx.execute(
                    "UPDATE activity_categories SET name=?2,color=?3 WHERE id=?1",
                    params![id, name, color],
                )?;
            } else {
                tx.execute(
                    "INSERT INTO activity_categories VALUES(?1,?2,?3)",
                    params![identifier(), name, color],
                )?;
            }
        }
        Action::Assign {
            application,
            category,
        } => {
            uuid(&application)?;
            if let Some(id) = &category {
                uuid(id)?;
            }
            tx.execute(
                "UPDATE activity_applications SET category_id=?2 WHERE id=?1",
                params![application, category],
            )?;
        }
        Action::SaveGoal { title } => {
            tx.execute(
                "INSERT INTO activity_goals(id,title) VALUES(?1,?2)",
                params![identifier(), label(&title, 120)?],
            )?;
        }
        Action::CompleteGoal { id, completed } => {
            uuid(&id)?;
            tx.execute(
                "UPDATE activity_goals SET completed=?2 WHERE id=?1",
                params![id, completed],
            )?;
        }
        Action::DeleteGoal { id } => {
            uuid(&id)?;
            tx.execute("DELETE FROM activity_goals WHERE id=?1", [id])?;
        }
        Action::DeleteHistory { selection, .. } => {
            delete_history(&tx, selection)?;
            tracker.change(tracker.mode);
        }
        Action::Pause | Action::Resume | Action::Stop => {}
    }
    if matches!(mode, Some(Mode::Off | Mode::Paused)) {
        cancel_breaks(&tx)?;
    }
    tx.commit()?;
    if mode == Some(Mode::Tracking) {
        tracker.change(Mode::Tracking);
    }
    Ok(())
}

fn cancel_breaks(db: &Connection) -> Result<bool> {
    Ok(db.execute(
        "UPDATE reminder_history SET status='dismissed' WHERE status IN ('queued','snoozed','claimed')
         AND reminder_id IN (SELECT reminder_id FROM activity_breaks)", [],
    )? != 0)
}

fn delete_history(db: &Connection, selection: Deletion) -> Result<()> {
    match selection {
        Deletion::All => {
            db.execute("DELETE FROM activity_segments", [])?;
            db.execute(
                "DELETE FROM reminders WHERE id IN (SELECT reminder_id FROM activity_breaks)",
                [],
            )?;
        }
        Deletion::Application { id } => {
            uuid(&id)?;
            db.execute("DELETE FROM activity_applications WHERE id=?1", [id])?;
        }
        Deletion::Range { start, end } => {
            range(start, end)?;
            db.execute(
                "INSERT INTO activity_segments(id,application_id,idle,started_at,ended_at)
                 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||
                        '-8'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))),
                        application_id,idle,?2,ended_at
                 FROM activity_segments WHERE started_at<?1 AND ended_at>?2", [start,end])?;
            db.execute(
                "UPDATE activity_segments SET ended_at=?1 WHERE started_at<?1 AND ended_at>?1",
                [start],
            )?;
            db.execute("DELETE FROM activity_segments WHERE started_at>=?1 AND started_at<?2 AND ended_at<=?2", [start,end])?;
            db.execute(
                "UPDATE activity_segments SET started_at=?2 WHERE started_at>=?1 AND started_at<?2",
                [start, end],
            )?;
            db.execute(
                "DELETE FROM reminders WHERE id IN (SELECT b.reminder_id FROM activity_breaks b
                 JOIN reminder_history h ON h.reminder_id=b.reminder_id WHERE h.scheduled_at>=?1 AND h.scheduled_at<?2)",
                [start,end],
            )?;
        }
    }
    remove_orphans(db)
}

fn remove_orphans(db: &Connection) -> Result<()> {
    db.execute("DELETE FROM activity_applications WHERE id NOT IN (SELECT application_id FROM activity_segments WHERE application_id IS NOT NULL)", [])?;
    Ok(())
}

fn prune(db: &Connection, retention: u32, now: i64) -> Result<()> {
    if retention > 0 {
        let cutoff = now - i64::from(retention) * DAY;
        db.execute("DELETE FROM activity_segments WHERE ended_at<=?1", [cutoff])?;
        db.execute(
            "UPDATE activity_segments SET started_at=?1 WHERE started_at<?1",
            [cutoff],
        )?;
        db.execute(
            "DELETE FROM reminders WHERE id IN (SELECT b.reminder_id FROM activity_breaks b
             JOIN reminder_history h ON h.reminder_id=b.reminder_id WHERE h.scheduled_at<?1)",
            [cutoff],
        )?;
        remove_orphans(db)?;
    }
    Ok(())
}

fn flush(db: &Connection, tracker: &mut Tracker) -> Result<()> {
    if tracker.pending.is_empty() {
        return Ok(());
    }
    let tx = Transaction::new_unchecked(db, TransactionBehavior::Immediate)?;
    let mut latest: i64 = tx.query_row(
        "SELECT coalesce(max(ended_at),0) FROM activity_segments",
        [],
        |r| r.get(0),
    )?;
    for segment in &tracker.pending {
        let start = segment.start.max(latest);
        if start >= segment.end {
            continue;
        }
        let app = match &segment.observation {
            Observation::Idle => None,
            Observation::Active { identity, name } => {
                if excluded(&tx, identity)? {
                    continue;
                }
                Some(tx.query_row(
                    "INSERT INTO activity_applications(id,identity,name) VALUES(?1,?2,?3)
                     ON CONFLICT(identity) DO UPDATE SET name=excluded.name RETURNING id",
                    params![identifier(), identity, name],
                    |r| r.get::<_, String>(0),
                )?)
            }
        };
        let extended = tx.execute(
            "UPDATE activity_segments SET ended_at=?3 WHERE ended_at=?1 AND application_id IS ?2
             AND (?3 - started_at) <= 3600000",
            params![start, app, segment.end],
        )?;
        if extended == 0 {
            tx.execute(
                "INSERT INTO activity_segments(id,application_id,idle,started_at,ended_at) VALUES(?1,?2,?3,?4,?5)",
                params![identifier(),app,app.is_none(),start,segment.end],
            )?;
        }
        latest = segment.end;
    }
    tx.commit()?;
    tracker.pending.clear();
    Ok(())
}

fn excluded(db: &Connection, identity: &str) -> Result<bool> {
    Ok(db.query_row(
        "SELECT EXISTS(SELECT 1 FROM activity_exclusions WHERE identity=?1)",
        [identity],
        |r| r.get(0),
    )?)
}

fn report(db: &Connection, query: Query) -> Result<Report> {
    range(query.start, query.end)?;
    if query.end - query.start > 367 * DAY
        || query.boundaries.len() > 368
        || query.boundaries.first() != Some(&query.start)
        || query.boundaries.last() != Some(&query.end)
        || query.boundaries.windows(2).any(|pair| pair[0] >= pair[1])
    {
        return Err(INVALID);
    }
    for id in query.application.iter().chain(&query.category) {
        uuid(id)?;
    }
    let kind = query.kind.map(|kind| matches!(kind, Kind::Idle));
    let mut stats = db.prepare(
        "WITH periods AS (SELECT value AS lo,lead(value) OVER (ORDER BY CAST(key AS INTEGER)) AS hi FROM json_each(?1))
         SELECT lo,hi,
           coalesce(sum(CASE WHEN s.idle=0 THEN min(s.ended_at,hi)-max(s.started_at,lo) END),0),
           coalesce(sum(CASE WHEN s.idle=1 THEN min(s.ended_at,hi)-max(s.started_at,lo) END),0)
         FROM periods LEFT JOIN (
           SELECT s.* FROM activity_segments s LEFT JOIN activity_applications a ON a.id=s.application_id
           WHERE s.ended_at>?5 AND s.started_at<?6
             AND (?2 IS NULL OR a.id=?2) AND (?3 IS NULL OR coalesce(a.category_id,?7)=?3 AND a.id IS NOT NULL)
             AND (?4 IS NULL OR s.idle=?4)
         ) s ON s.ended_at>lo AND s.started_at<hi
         WHERE hi IS NOT NULL GROUP BY lo,hi ORDER BY lo",
    )?;
    let boundaries = serde_json::to_string(&query.boundaries).map_err(|_| INVALID)?;
    let periods = stats
        .query_map(
            params![
                boundaries,
                query.application,
                query.category,
                kind,
                query.start,
                query.end,
                UNCLASSIFIED
            ],
            |r| {
                Ok(Period {
                    start: r.get(0)?,
                    end: r.get(1)?,
                    active_ms: r.get(2)?,
                    idle_ms: r.get(3)?,
                })
            },
        )?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let mut apps = db.prepare(
        "SELECT a.id,a.identity,a.name,coalesce(a.category_id,?5),
         coalesce(sum(CASE WHEN s.id IS NOT NULL THEN min(s.ended_at,?2)-max(s.started_at,?1) END),0) AS duration
         FROM activity_applications a LEFT JOIN activity_segments s
           ON a.id=s.application_id AND s.ended_at>?1 AND s.started_at<?2 AND coalesce(?6,0)=0
         WHERE (?3 IS NULL OR a.id=?3) AND (?4 IS NULL OR coalesce(a.category_id,?5)=?4)
         GROUP BY a.id ORDER BY duration DESC,a.name",
    )?;
    let applications = apps
        .query_map(
            params![
                query.start,
                query.end,
                query.application,
                query.category,
                UNCLASSIFIED,
                kind
            ],
            |r| {
                Ok(Application {
                    id: r.get(0)?,
                    identity: r.get(1)?,
                    name: r.get(2)?,
                    category_id: r.get(3)?,
                    duration: r.get(4)?,
                })
            },
        )?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let mut timeline = db.prepare(
        "SELECT s.id,a.name,c.color,max(s.started_at,?1),min(s.ended_at,?2)
         FROM activity_segments s LEFT JOIN activity_applications a ON a.id=s.application_id
         LEFT JOIN activity_categories c ON c.id=coalesce(a.category_id,?5) AND a.id IS NOT NULL
         WHERE s.ended_at>?1 AND s.started_at<?2 AND (?3 IS NULL OR a.id=?3)
           AND (?4 IS NULL OR coalesce(a.category_id,?5)=?4 AND a.id IS NOT NULL)
           AND (?6 IS NULL OR s.idle=?6)
         ORDER BY s.started_at DESC LIMIT 200",
    )?;
    let timeline = timeline
        .query_map(
            params![
                query.start,
                query.end,
                query.application,
                query.category,
                UNCLASSIFIED,
                kind
            ],
            |r| {
                Ok(TimelineEntry {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    color: r.get(2)?,
                    start: r.get(3)?,
                    end: r.get(4)?,
                })
            },
        )?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let mut categories =
        db.prepare("SELECT id,name,color FROM activity_categories ORDER BY name")?;
    let categories = categories
        .query_map([], |r| {
            Ok(Category {
                id: r.get(0)?,
                name: r.get(1)?,
                color: r.get(2)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let mut exclusions =
        db.prepare("SELECT identity FROM activity_exclusions ORDER BY identity")?;
    let exclusions = exclusions
        .query_map([], |r| r.get(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let mut goals =
        db.prepare("SELECT id,title,completed FROM activity_goals ORDER BY completed,title")?;
    let goals = goals
        .query_map([], |r| {
            Ok(Goal {
                id: r.get(0)?,
                title: r.get(1)?,
                completed: r.get(2)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(Report {
        active_ms: periods.iter().map(|p| p.active_ms).sum(),
        idle_ms: periods.iter().map(|p| p.idle_ms).sum(),
        app_count: applications.iter().filter(|a| a.duration > 0).count() as u32,
        applications,
        categories,
        periods,
        timeline,
        exclusions,
        goals,
    })
}

fn within_hours(minute: u32, start: u32, end: u32) -> bool {
    if start < end {
        (start..end).contains(&minute)
    } else {
        minute >= start || minute < end
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::reminders;
    use chrono::{TimeZone, Utc};

    fn app(name: &str) -> Observation {
        Observation::Active {
            identity: format!("{}.exe", name.to_lowercase()),
            name: name.into(),
        }
    }

    fn sample(tracker: &mut Tracker, time: i64, uptime: u64, observation: Option<Observation>) {
        tracker.accept(
            Sample {
                wall: time,
                uptime,
                observation,
            },
            true,
        );
    }

    fn query(start: i64, end: i64) -> Query {
        Query {
            start,
            end,
            boundaries: vec![start, end],
            application: None,
            category: None,
            kind: None,
        }
    }

    fn tracked(db: &Connection, now: i64) -> Tracker {
        let mut tracker = Tracker::default();
        apply(db, &mut tracker, Action::Enable { confirmed: true }, now).unwrap();
        tracker
    }

    #[test]
    fn consent_enable_pause_resume_stop_and_revoke_are_explicit() {
        let db = connect(Path::new(":memory:")).unwrap();
        let mut tracker = Tracker::default();
        assert_eq!(status(&db, &tracker).unwrap().mode, Mode::Off);
        assert_eq!(status(&db, &tracker).unwrap().consent_at, None);
        sample(&mut tracker, 2_000, 2_000, Some(app("Editor")));
        assert!(tracker.previous.is_none());
        assert!(
            apply(
                &db,
                &mut tracker,
                Action::Enable { confirmed: false },
                2_000
            )
            .is_err()
        );
        assert!(apply(&db, &mut tracker, Action::Resume, 2_000).is_err());
        apply(&db, &mut tracker, Action::Enable { confirmed: true }, 2_000).unwrap();
        assert_eq!(status(&db, &tracker).unwrap().consent_at, Some(2_000));
        sample(&mut tracker, 2_000, 2_000, Some(app("Editor")));
        sample(&mut tracker, 4_000, 4_000, Some(app("Editor")));
        apply(&db, &mut tracker, Action::Pause, 4_000).unwrap();
        sample(&mut tracker, 6_000, 6_000, Some(app("Other")));
        assert!(tracker.previous.is_none());
        apply(&db, &mut tracker, Action::Resume, 8_000).unwrap();
        sample(&mut tracker, 8_000, 8_000, Some(app("Editor")));
        apply(&db, &mut tracker, Action::Stop, 10_000).unwrap();
        sample(&mut tracker, 10_000, 10_000, Some(app("Editor")));
        assert_eq!(report(&db, query(0, 12_000)).unwrap().active_ms, 2_000);
        assert_eq!(status(&db, &tracker).unwrap().mode, Mode::Off);
        apply(&db, &mut tracker, Action::Revoke, 12_000).unwrap();
        assert_eq!(status(&db, &tracker).unwrap().consent_at, None);
        assert!(apply(&db, &mut tracker, Action::Resume, 12_000).is_err());
    }

    #[test]
    fn activity_switches_idle_and_duplicate_samples_only_record_observed_time() {
        let db = connect(Path::new(":memory:")).unwrap();
        let mut tracker = tracked(&db, 1_000);
        for (seconds, observed) in [
            (1, Some(app("Editor"))),
            (3, Some(app("Editor"))),
            (5, Some(app("Reader"))),
            (7, Some(app("Reader"))),
            (7, Some(app("Reader"))),
            (9, Some(Observation::Idle)),
            (11, Some(Observation::Idle)),
            (13, None),
            (15, Some(Observation::Idle)),
        ] {
            sample(
                &mut tracker,
                seconds * 1_000,
                seconds as u64 * 1_000,
                observed,
            );
        }
        flush(&db, &mut tracker).unwrap();
        flush(&db, &mut tracker).unwrap();
        let mut filters = query(0, 16_000);
        filters.boundaries = vec![0, 6_000, 16_000];
        let all = report(&db, filters).unwrap();
        assert_eq!(
            (all.active_ms, all.idle_ms, all.app_count),
            (4_000, 2_000, 2)
        );
        assert_eq!(
            (all.periods[0].active_ms, all.periods[1].active_ms),
            (3_000, 1_000)
        );
        assert_eq!(all.timeline.len(), 3);
        let mut filters = query(0, 16_000);
        filters.kind = Some(Kind::Idle);
        let idle = report(&db, filters).unwrap();
        assert_eq!(
            (idle.active_ms, idle.idle_ms, idle.app_count),
            (0, 2_000, 0)
        );
    }

    #[test]
    fn gaps_clock_changes_and_interrupted_sessions_never_overlap() {
        let db = connect(Path::new(":memory:")).unwrap();
        let mut tracker = tracked(&db, 10_000);
        for (wall, uptime) in [
            (10_000, 1_000),
            (12_000, 3_000),
            (72_000, 63_000),
            (74_000, 65_000),
            (20_000, 67_000),
            (22_000, 69_000),
            (78_000, 71_000),
            (80_000, 73_000),
        ] {
            sample(&mut tracker, wall, uptime, Some(app("Editor")));
        }
        flush(&db, &mut tracker).unwrap();
        let mut reopened = Tracker::default();
        sample(&mut reopened, 82_000, 75_000, Some(app("Editor")));
        apply(
            &db,
            &mut reopened,
            Action::Enable { confirmed: true },
            82_000,
        )
        .unwrap();
        sample(&mut reopened, 84_000, 77_000, Some(app("Editor")));
        sample(&mut reopened, 86_000, 79_000, Some(app("Editor")));
        flush(&db, &mut reopened).unwrap();
        let all = report(&db, query(0, 90_000)).unwrap();
        assert_eq!(all.active_ms, 8_000);
        assert_eq!(all.timeline.len(), 4);
        assert!(
            all.timeline
                .windows(2)
                .all(|pair| pair[0].start >= pair[1].end)
        );
    }

    #[test]
    fn categories_exclusions_and_erasure_use_real_records() {
        let db = connect(Path::new(":memory:")).unwrap();
        let mut tracker = tracked(&db, 1_000);
        sample(&mut tracker, 1_000, 1_000, Some(app("Editor")));
        sample(&mut tracker, 3_000, 3_000, Some(app("Editor")));
        flush(&db, &mut tracker).unwrap();
        let first = report(&db, query(0, 10_000)).unwrap();
        let id = first.applications[0].id.clone();
        apply(
            &db,
            &mut tracker,
            Action::Category {
                id: None,
                name: "Writing".into(),
                color: "#123abc".into(),
            },
            3_000,
        )
        .unwrap();
        let category = report(&db, query(0, 10_000))
            .unwrap()
            .categories
            .into_iter()
            .find(|c| c.name == "Writing")
            .unwrap()
            .id;
        apply(
            &db,
            &mut tracker,
            Action::Assign {
                application: id,
                category: Some(category.clone()),
            },
            3_000,
        )
        .unwrap();
        let mut filters = query(0, 10_000);
        filters.category = Some(category);
        assert_eq!(report(&db, filters).unwrap().active_ms, 2_000);
        apply(
            &db,
            &mut tracker,
            Action::Exclude {
                identity: "EDITOR.EXE".into(),
                delete_history: true,
            },
            4_000,
        )
        .unwrap();
        sample(&mut tracker, 5_000, 5_000, Some(app("Editor")));
        sample(&mut tracker, 7_000, 7_000, Some(app("Editor")));
        flush(&db, &mut tracker).unwrap();
        let result = report(&db, query(0, 10_000)).unwrap();
        assert_eq!(result.exclusions, ["editor.exe"]);
        assert!(result.applications.is_empty() && result.timeline.is_empty());
        apply(
            &db,
            &mut tracker,
            Action::Include {
                identity: "EDITOR.EXE".into(),
            },
            8_000,
        )
        .unwrap();
        assert!(!excluded(&db, "editor.exe").unwrap());
        assert!(identity("C:\\secret\\file.exe").is_err());
    }

    #[test]
    fn deletion_splits_ranges_and_retention_clips_saved_intervals() {
        let db = connect(Path::new(":memory:")).unwrap();
        let mut tracker = tracked(&db, DAY);
        for second in [0, 2, 4, 6, 8] {
            sample(
                &mut tracker,
                DAY + second * SECOND,
                (second * SECOND) as u64,
                Some(Observation::Idle),
            );
        }
        assert!(
            apply(
                &db,
                &mut tracker,
                Action::DeleteHistory {
                    selection: Deletion::All,
                    confirmed: false,
                },
                DAY
            )
            .is_err()
        );
        apply(
            &db,
            &mut tracker,
            Action::DeleteHistory {
                selection: Deletion::Range {
                    start: DAY + 2_000,
                    end: DAY + 5_000,
                },
                confirmed: true,
            },
            DAY,
        )
        .unwrap();
        let after = report(&db, query(DAY, DAY * 2)).unwrap();
        assert_eq!((after.timeline.len(), after.idle_ms), (2, 5_000));
        let (_, mut preferences) = read_preferences(&db).unwrap();
        preferences.retention = 7;
        apply(
            &db,
            &mut tracker,
            Action::Settings { preferences },
            DAY * 8 + 6_000,
        )
        .unwrap();
        assert_eq!(report(&db, query(DAY, DAY * 2)).unwrap().idle_ms, 2_000);
        apply(
            &db,
            &mut tracker,
            Action::DeleteHistory {
                selection: Deletion::All,
                confirmed: true,
            },
            DAY,
        )
        .unwrap();
        assert!(
            report(&db, query(DAY, DAY * 2))
                .unwrap()
                .timeline
                .is_empty()
        );
    }

    #[test]
    fn activity_migration_is_local_and_leaves_existing_schema_supported() {
        let db = connect(Path::new(":memory:")).unwrap();
        let main = storage::open(Path::new(":memory:")).unwrap();
        for (conn, expected) in [(&db, 12), (&main, storage::MAIN_VERSION as u32)] {
            assert_eq!(
                conn.pragma_query_value(None, "user_version", |r| r.get::<_, u32>(0))
                    .unwrap(),
                expected
            );
        }
        assert!(main.prepare("SELECT * FROM activity_segments").is_err());
        assert_eq!(report(&db, query(0, DAY)).unwrap().categories.len(), 8);
    }

    #[test]
    fn screen_break_uses_normal_quiet_hours_snooze_and_completion() {
        let db = connect(Path::new(":memory:")).unwrap();
        let quiet_at = 22 * 60 * 60_000;
        let morning = 31 * 60 * 60_000;
        let prefs = reminders::Settings {
            snooze_minutes: None,
            recover_missed: None,
            sound: None,
            enabled: true,
            quiet_enabled: true,
            quiet_start: 1320,
            quiet_end: 420,
        };
        assert!(within_hours(0, 1320, 420));
        assert!(!within_hours(720, 1320, 420));
        assert!(reminders::in_quiet_hours(&prefs, &Utc, quiet_at));
        reminders::queue_screen_break(
            &db,
            "Stretch gently",
            &Utc.timestamp_millis_opt(quiet_at).unwrap(),
            quiet_at,
        )
        .unwrap();
        assert!(
            reminders::reconcile_with_settings(&db, &Utc, quiet_at, &prefs)
                .unwrap()
                .deliveries
                .is_empty()
        );
        let result = reminders::reconcile_with_settings(&db, &Utc, morning, &prefs).unwrap();
        let delivery = &result.deliveries[0];
        reminders::finish_delivery(&db, delivery, true).unwrap();
        reminders::respond_with_snooze(
            &db,
            &delivery.id,
            reminders::Response::Snooze,
            Some(1),
            morning,
            10,
        )
        .unwrap();
        assert!(
            reminders::reconcile_with_settings(&db, &Utc, morning, &prefs)
                .unwrap()
                .deliveries
                .is_empty()
        );
        let later = morning + 600_000;
        let result = reminders::reconcile_with_settings(&db, &Utc, later, &prefs).unwrap();
        assert_eq!(result.deliveries[0].id, delivery.id);
        reminders::finish_delivery(&db, &result.deliveries[0], true).unwrap();
        reminders::respond_with_snooze(
            &db,
            &delivery.id,
            reminders::Response::Complete,
            Some(2),
            later,
            10,
        )
        .unwrap();
        assert!(!cancel_breaks(&db).unwrap());
    }
}
