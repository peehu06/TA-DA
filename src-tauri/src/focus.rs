use crate::storage::{Result, StorageError};
use rusqlite::{Connection, Transaction, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

const MINUTE: i64 = 60_000;
const PAGE_SIZE: i64 = 10;

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    Focus,
    Break,
}

impl Phase {
    fn as_str(self) -> &'static str {
        match self {
            Self::Focus => "focus",
            Self::Break => "break",
        }
    }

    fn next(self) -> Self {
        match self {
            Self::Focus => Self::Break,
            Self::Break => Self::Focus,
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Timer {
    pub(crate) phase: Phase,
    pub(crate) focus_minutes: i64,
    pub(crate) break_minutes: i64,
    pub(crate) sound_enabled: bool,
    pub(crate) task_id: Option<String>,
    pub(crate) subject_id: Option<String>,
    pub(crate) topic_id: Option<String>,
    pub(crate) skill_id: Option<String>,
    pub(crate) started_at: Option<i64>,
    pub(crate) timer_id: Option<String>,
    pub(crate) ends_at: Option<i64>,
    pub(crate) paused_ms: Option<i64>,
}

impl Timer {
    fn ready(&mut self) {
        self.timer_id = None;
        self.started_at = None;
        self.ends_at = None;
        self.paused_ms = None;
    }

    fn advance(&mut self) {
        self.phase = self.phase.next();
        self.ready();
    }
}

impl Default for Timer {
    fn default() -> Self {
        Self {
            phase: Phase::Focus,
            focus_minutes: 25,
            break_minutes: 5,
            sound_enabled: true,
            task_id: None,
            subject_id: None,
            topic_id: None,
            skill_id: None,
            started_at: None,
            timer_id: None,
            ends_at: None,
            paused_ms: None,
        }
    }
}

pub(crate) fn finish_local(
    timer: &mut Timer,
    now: i64,
) -> Option<(String, Phase, Option<crate::sessions::Completed>)> {
    let deadline = timer.ends_at?;
    if deadline > now {
        return None;
    }
    let id = timer.timer_id.clone()?;
    let phase = timer.phase;
    let record = if phase == Phase::Focus {
        Some(crate::sessions::Completed {
            kind: "focus".into(),
            id: id.clone(),
            duration_minutes: timer.focus_minutes,
            started_at: timer
                .started_at
                .unwrap_or(deadline - timer.focus_minutes * 60_000),
            completed_at: deadline,
            task_id: timer.task_id.clone(),
            subject_id: timer.subject_id.clone(),
            topic_id: timer.topic_id.clone(),
            skill_id: timer.skill_id.clone(),
        })
    } else {
        None
    };
    timer.advance();
    Some((id, phase, record))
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
        phase: Phase,
        focus_minutes: i64,
        break_minutes: i64,
        task_id: Option<String>,
        subject_id: Option<String>,
        topic_id: Option<String>,
        skill_id: Option<String>,
    },
    Pause {
        timer_id: String,
    },
    Resume {
        timer_id: String,
    },
    Skip {
        timer_id: String,
    },
    Reset {
        timer_id: String,
    },
    SkipBreak,
    Sound {
        enabled: bool,
    },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Session {
    id: String,
    task_id: Option<String>,
    task_title: Option<String>,
    learning_title: Option<String>,
    duration_minutes: i64,
    completed_at: i64,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct Completion {
    timer_id: String,
    phase: Phase,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    timer: Timer,
    history: Vec<Session>,
    history_page: i64,
    stars: i64,
    daily_minutes: [i64; 7],
    completion: Option<Completion>,
}

fn read_timer(db: &Connection) -> Result<Timer> {
    Ok(db.query_row(
        "SELECT phase, focus_minutes, break_minutes, sound_enabled, task_id, timer_id, ends_at, paused_ms, subject_id, topic_id, skill_id, started_at
         FROM focus_timer WHERE singleton = 1",
        [],
        |row| {
            let phase = match row.get_ref(0)?.as_str()? {
                "focus" => Phase::Focus,
                "break" => Phase::Break,
                _ => return Err(rusqlite::Error::InvalidQuery),
            };
            Ok(Timer {
                phase, focus_minutes: row.get(1)?, break_minutes: row.get(2)?,
                sound_enabled: row.get(3)?, task_id: row.get(4)?, timer_id: row.get(5)?,
                ends_at: row.get(6)?, paused_ms: row.get(7)?,
                subject_id: row.get(8)?, topic_id: row.get(9)?, skill_id: row.get(10)?,
                started_at: row.get(11)?,
            })
        },
    )?)
}

fn write_timer(db: &Connection, timer: &Timer) -> Result<()> {
    db.execute(
        "UPDATE focus_timer SET phase=?1, focus_minutes=?2, break_minutes=?3, sound_enabled=?4,
         task_id=?5, timer_id=?6, ends_at=?7, paused_ms=?8, subject_id=?9, topic_id=?10, skill_id=?11, started_at=?12 WHERE singleton=1",
        params![
            timer.phase.as_str(),
            timer.focus_minutes,
            timer.break_minutes,
            timer.sound_enabled,
            timer.task_id,
            timer.timer_id,
            timer.ends_at,
            timer.paused_ms,
            timer.subject_id,
            timer.topic_id,
            timer.skill_id,
            timer.started_at
        ],
    )?;
    Ok(())
}

fn reconcile(db: &Connection, timer: &mut Timer, now: i64) -> Result<Option<Completion>> {
    let Some((id, phase, record)) = finish_local(timer, now) else {
        return Ok(None);
    };
    if let Some(record) = record {
        db.execute("INSERT INTO focus_sessions(id,task_id,duration_minutes,completed_at,subject_id,topic_id,skill_id,started_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)",params![record.id,record.task_id,record.duration_minutes,record.completed_at,record.subject_id,record.topic_id,record.skill_id,record.started_at])?;
    }
    write_timer(db, timer)?;
    Ok(Some(Completion {
        timer_id: id,
        phase,
    }))
}

fn apply(db: &Connection, timer: &mut Timer, action: Action, now: i64) -> Result<()> {
    if let Action::Start { phase, .. } = &action {
        if timer.timer_id.is_some() || timer.phase != *phase {
            return Ok(());
        }
    }
    if let Action::Start {
        task_id,
        subject_id,
        topic_id,
        skill_id,
        ..
    } = &action
    {
        if let Some(id) = task_id {
            Uuid::parse_str(id).map_err(|_| StorageError::Message("Invalid task identifier."))?;
            if !db.query_row(
                "SELECT EXISTS(SELECT 1 FROM tasks WHERE id=?1)",
                [id],
                |row| row.get::<_, bool>(0),
            )? {
                return Err(StorageError::Message(
                    "Choose an existing task or start without one.",
                ));
            }
        }
        crate::learning::validate_focus(
            db,
            subject_id.as_deref(),
            topic_id.as_deref(),
            skill_id.as_deref(),
        )?;
    }
    apply_local(timer, action, now)?;
    write_timer(db, timer)
}
pub(crate) fn apply_local(timer: &mut Timer, action: Action, now: i64) -> Result<()> {
    match action {
        Action::Start {
            phase,
            focus_minutes,
            break_minutes,
            task_id,
            subject_id,
            topic_id,
            skill_id,
        } => {
            if timer.timer_id.is_some() || timer.phase != phase {
                return Ok(());
            }
            if !(1..=180).contains(&focus_minutes) || !(1..=60).contains(&break_minutes) {
                return Err(StorageError::Message(
                    "Choose 1–180 focus minutes and 1–60 break minutes.",
                ));
            }
            for id in [&task_id, &subject_id, &topic_id, &skill_id]
                .into_iter()
                .flatten()
            {
                Uuid::parse_str(id)
                    .map_err(|_| StorageError::Message("Choose a valid session association."))?;
            }
            if (skill_id.is_some() && (subject_id.is_some() || topic_id.is_some()))
                || (topic_id.is_some() && subject_id.is_none())
            {
                return Err(StorageError::Message(
                    "Choose a subject and its topic, or one skill.",
                ));
            }
            timer.focus_minutes = focus_minutes;
            timer.break_minutes = break_minutes;
            timer.task_id = task_id;
            if phase == Phase::Focus {
                timer.subject_id = subject_id;
                timer.topic_id = topic_id;
                timer.skill_id = skill_id;
            }
            timer.timer_id = Some(Uuid::new_v4().to_string());
            timer.started_at = Some(now);
            let duration = if phase == Phase::Focus {
                focus_minutes
            } else {
                break_minutes
            };
            timer.ends_at = Some(now + duration * MINUTE);
        }
        Action::Pause { timer_id } if timer.timer_id.as_ref() == Some(&timer_id) => {
            if let Some(deadline) = timer.ends_at.take() {
                let duration = if timer.phase == Phase::Focus {
                    timer.focus_minutes
                } else {
                    timer.break_minutes
                };
                timer.paused_ms = Some((deadline - now).clamp(1, duration * MINUTE));
            }
        }
        Action::Resume { timer_id } if timer.timer_id.as_ref() == Some(&timer_id) => {
            if let Some(remaining) = timer.paused_ms.take() {
                timer.ends_at = Some(now + remaining);
            }
        }
        Action::Skip { timer_id } if timer.timer_id.as_ref() == Some(&timer_id) => timer.advance(),
        Action::Reset { timer_id } if timer.timer_id.as_ref() == Some(&timer_id) => timer.ready(),
        Action::SkipBreak if timer.timer_id.is_none() && timer.phase == Phase::Break => {
            timer.advance()
        }
        Action::Sound { enabled } => timer.sound_enabled = enabled,
        _ => return Ok(()),
    }
    Ok(())
}

pub fn update(
    db: &Connection,
    action: Option<Action>,
    now: i64,
    days: [i64; 8],
    history_page: i64,
) -> Result<Snapshot> {
    if days
        .iter()
        .any(|day| !(0..=253_402_300_799_999).contains(day))
        || days
            .windows(2)
            .any(|pair| !(1..=172_800_000).contains(&(pair[1] - pair[0])))
    {
        return Err(StorageError::Message(
            "Could not read the dates for focus statistics.",
        ));
    }
    let tx = Transaction::new_unchecked(db, TransactionBehavior::Immediate)?;
    let mut timer = read_timer(&tx)?;
    let completion = reconcile(&tx, &mut timer, now)?;
    if let Some(action) = action {
        apply(&tx, &mut timer, action, now)?;
    }
    let result = read_snapshot(&tx, timer, completion, days, history_page)?;
    tx.commit()?;
    Ok(result)
}

pub(crate) fn history(db: &Connection, days: [i64; 8], page: i64) -> Result<Snapshot> {
    if days
        .iter()
        .any(|day| !(0..=253_402_300_799_999).contains(day))
        || days
            .windows(2)
            .any(|pair| !(1..=172_800_000).contains(&(pair[1] - pair[0])))
    {
        return Err(StorageError::Message("Invalid focus dates."));
    }
    read_snapshot(db, Timer::default(), None, days, page)
}
fn read_snapshot(
    tx: &Connection,
    timer: Timer,
    completion: Option<Completion>,
    days: [i64; 8],
    history_page: i64,
) -> Result<Snapshot> {
    let stars: i64 = tx.query_row("SELECT count(*) FROM focus_sessions", [], |row| row.get(0))?;
    let history_page = history_page.clamp(0, stars.saturating_sub(1).max(0) / PAGE_SIZE);
    let history = {
        let mut query = tx.prepare(
            "SELECT s.id, s.task_id, t.title, s.duration_minutes, s.completed_at,
                    coalesce(topic.title, subject.title, skill.title)
             FROM focus_sessions s LEFT JOIN tasks t ON t.id = s.task_id
             LEFT JOIN topics topic ON topic.id=s.topic_id
             LEFT JOIN subjects subject ON subject.id=s.subject_id
             LEFT JOIN skills skill ON skill.id=s.skill_id
             ORDER BY s.completed_at DESC, s.id DESC LIMIT ?1 OFFSET ?2",
        )?;
        query
            .query_map(params![PAGE_SIZE, history_page * PAGE_SIZE], |row| {
                Ok(Session {
                    id: row.get(0)?,
                    task_id: row.get(1)?,
                    task_title: row.get(2)?,
                    duration_minutes: row.get(3)?,
                    completed_at: row.get(4)?,
                    learning_title: row.get(5)?,
                })
            })?
            .collect::<rusqlite::Result<_>>()?
    };
    let mut daily_minutes = [0; 7];
    {
        let mut query = tx.prepare(
            "SELECT coalesce(sum(duration_minutes), 0) FROM focus_sessions WHERE completed_at >= ?1 AND completed_at < ?2",
        )?;
        for (index, pair) in days.windows(2).enumerate() {
            daily_minutes[index] = query.query_row([pair[0], pair[1]], |row| row.get(0))?;
        }
    }
    Ok(Snapshot {
        timer,
        history,
        history_page,
        stars,
        daily_minutes,
        completion,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage;
    use std::path::Path;

    const DAY: i64 = 86_400_000;
    const DAYS: [i64; 8] = [
        DAY,
        DAY * 2,
        DAY * 3,
        DAY * 4,
        DAY * 5,
        DAY * 6,
        DAY * 7,
        DAY * 8,
    ];
    const START: i64 = DAY * 7 + 1000;

    fn start(phase: Phase, task_id: Option<String>) -> Option<Action> {
        Some(Action::Start {
            phase,
            focus_minutes: 1,
            break_minutes: 2,
            task_id,
            subject_id: None,
            topic_id: None,
            skill_id: None,
        })
    }

    fn tick(db: &Connection, action: Option<Action>, now: i64) -> Snapshot {
        update(db, action, now, DAYS, 0).unwrap()
    }

    #[test]
    fn pause_and_completion_survive_reopen_without_duplicate_stars() {
        let path = std::env::temp_dir().join(format!("ta-da-focus-{}.sqlite3", Uuid::new_v4()));
        let result = (|| -> Result<()> {
            let db = storage::open(&path)?;
            let initial = tick(&db, start(Phase::Focus, None), START);
            let id = initial.timer.timer_id.unwrap();
            let paused = tick(
                &db,
                Some(Action::Pause {
                    timer_id: id.clone(),
                }),
                START + 10_000,
            );
            assert_eq!(paused.timer.paused_ms, Some(50_000));
            drop(db);

            let db = storage::open(&path)?;
            let restarted = tick(&db, None, START + 140_000);
            assert_eq!(restarted.timer.paused_ms, Some(50_000));
            assert_eq!(restarted.stars, 0);
            let resumed = tick(
                &db,
                Some(Action::Resume {
                    timer_id: id.clone(),
                }),
                START + 141_000,
            );
            assert_eq!(resumed.timer.ends_at, Some(START + 191_000));
            drop(db);

            let db = storage::open(&path)?;
            let completed = tick(
                &db,
                Some(Action::Reset {
                    timer_id: id.clone(),
                }),
                START + 290_000,
            );
            assert_eq!(
                completed.completion,
                Some(Completion {
                    timer_id: id.clone(),
                    phase: Phase::Focus
                })
            );
            assert_eq!(completed.timer.phase, Phase::Break);
            assert_eq!(completed.timer.timer_id, None);
            assert_eq!(completed.history[0].id, id);
            assert_eq!(completed.history[0].completed_at, START + 191_000);
            assert_eq!(completed.daily_minutes, [0, 0, 0, 0, 0, 0, 1]);
            let repeated = tick(&db, None, START + 300_000);
            assert_eq!(repeated.stars, 1);
            assert!(repeated.completion.is_none());

            let started_break = tick(&db, start(Phase::Break, None), START + 300_000);
            assert_eq!(started_break.timer.ends_at, Some(START + 420_000));
            let finished_break = tick(&db, None, START + 420_000);
            assert_eq!(finished_break.completion.unwrap().phase, Phase::Break);
            assert_eq!(finished_break.timer.phase, Phase::Focus);
            assert_eq!(finished_break.stars, 1);
            Ok(())
        })();
        let _ = std::fs::remove_file(path);
        result.unwrap();
    }

    #[test]
    fn reset_skip_and_invalid_input_leave_history_unchanged() {
        let db = storage::open(Path::new(":memory:")).unwrap();
        let invalid_duration = Some(Action::Start {
            phase: Phase::Focus,
            focus_minutes: 0,
            break_minutes: 5,
            task_id: None,
            subject_id: None,
            topic_id: None,
            skill_id: None,
        });
        assert!(update(&db, invalid_duration, START, DAYS, 0).is_err());
        assert!(
            update(
                &db,
                start(Phase::Focus, Some(Uuid::new_v4().to_string())),
                START,
                DAYS,
                0
            )
            .is_err()
        );
        let active = tick(&db, start(Phase::Focus, None), START);
        let id = active.timer.timer_id.unwrap();
        let reset = tick(&db, Some(Action::Reset { timer_id: id }), START + 1000);
        assert_eq!(reset.timer.phase, Phase::Focus);
        assert_eq!(reset.timer.ends_at, None);
        let second = tick(&db, start(Phase::Focus, None), START + 2000);
        let skipped = tick(
            &db,
            Some(Action::Skip {
                timer_id: second.timer.timer_id.unwrap(),
            }),
            START + 3000,
        );
        assert_eq!(skipped.timer.phase, Phase::Break);
        let back = tick(&db, Some(Action::SkipBreak), START + 700_000);
        assert_eq!(back.timer.phase, Phase::Focus);
        assert_eq!(back.stars, 0);
        assert!(back.history.is_empty());
    }

    #[test]
    fn weekly_totals_use_half_open_days_and_include_sessions_on_older_pages() {
        let db = storage::open(Path::new(":memory:")).unwrap();
        for completed_at in [DAYS[0] - 1, DAYS[0], DAYS[1] - 1, DAYS[1], DAYS[7]] {
            db.execute(
                "INSERT INTO focus_sessions (id, duration_minutes, completed_at) VALUES (?1, 5, ?2)",
                params![Uuid::new_v4().to_string(), completed_at],
            )
            .unwrap();
        }
        for _ in 0..8 {
            db.execute(
                "INSERT INTO focus_sessions (id, duration_minutes, completed_at) VALUES (?1, 2, ?2)",
                params![Uuid::new_v4().to_string(), DAYS[6]],
            )
            .unwrap();
        }
        let newest = tick(&db, None, START);
        let older = update(&db, None, START, DAYS, 1).unwrap();
        assert_eq!(newest.stars, 13);
        assert_eq!(newest.history.len(), 10);
        assert_eq!(older.history_page, 1);
        assert_eq!(older.history.len(), 3);
        assert_eq!(newest.daily_minutes, [10, 5, 0, 0, 0, 0, 16]);
        assert_eq!(older.daily_minutes, newest.daily_minutes);
    }

    #[test]
    fn upgrade_preserves_tasks_and_deleting_a_task_preserves_focus_history() {
        let path =
            std::env::temp_dir().join(format!("ta-da-focus-upgrade-{}.sqlite3", Uuid::new_v4()));
        let result = (|| -> Result<()> {
            let old = Connection::open(&path)?;
            old.execute_batch(include_str!("../migrations/001_foundation.sql"))?;
            old.pragma_update(None, "user_version", 1)?;
            let task_id = Uuid::new_v4().to_string();
            old.execute(
                "INSERT INTO tasks (id, title, priority, created_at, updated_at) VALUES (?1, 'Read a chapter', 'normal', 1, 1)",
                [&task_id],
            )?;
            old.execute(
                "UPDATE preferences SET display_name = 'River' WHERE id = 1",
                [],
            )?;
            drop(old);

            let db = storage::open(&path)?;
            assert_eq!(storage::list_tasks(&db)?.len(), 1);
            assert_eq!(
                db.query_row::<String, _, _>("SELECT display_name FROM preferences", [], |row| {
                    row.get(0)
                })?,
                "River"
            );
            tick(&db, start(Phase::Focus, Some(task_id.clone())), START);
            let complete = tick(&db, None, START + MINUTE);
            assert_eq!(
                complete.history[0].task_title.as_deref(),
                Some("Read a chapter")
            );
            storage::delete_task(&db, &task_id)?;
            let after_delete = tick(&db, None, START + MINUTE);
            assert_eq!(after_delete.stars, 1);
            assert_eq!(after_delete.history[0].task_id, None);
            assert_eq!(after_delete.timer.task_id, None);
            Ok(())
        })();
        let _ = std::fs::remove_file(path);
        result.unwrap();
    }
}
