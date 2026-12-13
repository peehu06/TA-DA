use super::{
    ACTIVITY_OWNER, GOAL_OWNER, MILESTONE_OWNER, day, error, owner, plan, rows, time, uuid,
};
use crate::{
    reminders::{self, RitualSchedule},
    storage::Result,
};
use chrono::{Datelike, NaiveDate, TimeZone};
use rusqlite::{Connection, params};
use serde_json::Value;

pub(super) fn save(
    db: &Connection,
    plan_id: &str,
    kind: &str,
    owner_id: Option<&str>,
    enabled: bool,
    minute: u32,
) -> Result<()> {
    plan(db, plan_id)?;
    time(Some(minute))?;
    let required = match kind {
        "goal" => Some(GOAL_OWNER),
        "milestone" => Some(MILESTONE_OWNER),
        "study" => Some(ACTIVITY_OWNER),
        "daily" | "weekly" | "review" => None,
        _ => return Err(error("Choose a planner reminder type.")),
    };
    if let Some(sql) = required {
        let id = owner_id.ok_or(error("Choose an item for this reminder."))?;
        if owner(db, sql, id)? != plan_id {
            return Err(error("Choose an item from this plan."));
        }
        if kind == "study" {
            let study = db.query_row(
                "SELECT kind='study' FROM plan_activities WHERE id=?1",
                [id],
                |r| r.get::<_, bool>(0),
            )?;
            if !study {
                return Err(error("Choose a planned study activity."));
            }
        }
    } else if owner_id.is_some() {
        return Err(error("This reminder belongs to the whole plan."));
    }
    db.execute("INSERT INTO plan_reminders VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,NULL)
      ON CONFLICT(plan_id,kind,owner_key) DO UPDATE SET enabled=excluded.enabled,minute=excluded.minute",
      params![uuid(),plan_id,owner_id.filter(|_|kind=="goal"),owner_id.filter(|_|kind=="milestone"),owner_id.filter(|_|kind=="study"),kind,owner_id.unwrap_or(""),enabled,minute])?;
    Ok(())
}

pub(super) fn cancel(db: &Connection, column: &str, id: &str, now: i64) -> Result<()> {
    let sql = match column {
        "plan_id" => {
            "SELECT reminder_id FROM plan_reminders WHERE plan_id=?1 AND reminder_id IS NOT NULL"
        }
        "goal_id" => {
            "SELECT reminder_id FROM plan_reminders WHERE (goal_id=?1 OR milestone_id IN (SELECT id FROM plan_milestones WHERE goal_id=?1)) AND reminder_id IS NOT NULL"
        }
        "milestone_id" => {
            "SELECT reminder_id FROM plan_reminders WHERE milestone_id=?1 AND reminder_id IS NOT NULL"
        }
        "activity_id" => {
            "SELECT reminder_id FROM plan_reminders WHERE activity_id=?1 AND reminder_id IS NOT NULL"
        }
        _ => return Err(error("Invalid reminder owner.")),
    };
    let mut query = db.prepare(sql)?;
    for id in query
        .query_map([id], |r| r.get::<_, String>(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?
    {
        reminders::cancel_schedule(db, &id, now)?;
    }
    Ok(())
}

pub(super) fn sync<T: TimeZone>(db: &Connection, id: &str, tz: &T, now: i64) -> Result<()> {
    let plan = plan(db, id)?;
    let start = day(&plan.start)?;
    let end = day(&plan.end)?;
    let mut query=db.prepare("SELECT s.id,s.kind,s.enabled,s.minute,s.reminder_id,
         coalesce(g.ends_on,m.due_on,a.day),coalesce(g.completed_at,m.completed_at,CASE WHEN a.task_id IS NULL THEN a.completed_at ELSE t.completed_at END),a.kind,
         CASE WHEN g.id IS NOT NULL THEN g.title WHEN m.id IS NOT NULL THEN m.title WHEN a.id IS NOT NULL THEN a.title ELSE p.title END
      FROM plan_reminders s JOIN monthly_plans p ON p.id=s.plan_id LEFT JOIN plan_goals g ON g.id=s.goal_id
      LEFT JOIN plan_milestones m ON m.id=s.milestone_id LEFT JOIN plan_activities a ON a.id=s.activity_id LEFT JOIN tasks t ON t.id=a.task_id WHERE s.plan_id=?1")?;
    let raw = query
        .query_map([id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, bool>(2)?,
                r.get::<_, u32>(3)?,
                r.get::<_, Option<String>>(4)?,
                r.get::<_, Option<String>>(5)?,
                r.get::<_, Option<i64>>(6)?,
                r.get::<_, Option<String>>(7)?,
                r.get::<_, String>(8)?,
            ))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    for (slot, kind, enabled, minute, prior, date, completed, activity_kind, title) in raw {
        let muted = !enabled
            || plan.status != "active"
            || completed.is_some()
            || (kind == "study" && activity_kind.as_deref() != Some("study"));
        let bound = date.as_deref().map(day).transpose()?;
        let timing = match kind.as_str() {
            "daily" => Some((start, end, 127, "Daily planning")),
            "weekly" => Some((start, end, 64, "Weekly review")),
            "review" => Some((end, end, day_mask(end), "Plan reflection")),
            "goal" | "study" | "milestone" => bound
                .filter(|date| *date >= start && *date <= end)
                .map(|date| {
                    (
                        date,
                        date,
                        day_mask(date),
                        match kind.as_str() {
                            "goal" => "Goal deadline",
                            "study" => "Planned study",
                            _ => "Plan milestone",
                        },
                    )
                }),
            _ => None,
        };
        let Some((first, last, weekdays, label)) = timing.filter(|_| !muted) else {
            if let Some(prior) = prior {
                reminders::cancel_schedule(db, &prior, now)?;
            }
            continue;
        };
        let title: String = format!("{label} · {title}").chars().take(120).collect();
        let reminder = reminders::save_ritual(
            db,
            prior,
            RitualSchedule {
                title: &title,
                kind: "custom",
                start: first,
                end: Some(last),
                minute,
                weekdays,
            },
            tz,
            now,
        )?;
        db.execute(
            "UPDATE plan_reminders SET reminder_id=?2 WHERE id=?1",
            params![slot, reminder],
        )?;
    }
    Ok(())
}

fn day_mask(day: NaiveDate) -> u8 {
    1 << day.weekday().num_days_from_monday()
}

pub(super) fn snapshot(db: &Connection, id: &str) -> Result<Vec<Value>> {
    rows(
        db,
        "SELECT json_object('id',s.id,'kind',s.kind,'ownerId',nullif(s.owner_key,''),'enabled',json(CASE WHEN s.enabled=1 THEN 'true' ELSE 'false' END),'minute',s.minute,'nextAt',r.next_at) FROM plan_reminders s LEFT JOIN reminders r ON r.id=s.reminder_id WHERE s.plan_id=?1 ORDER BY s.kind,s.id",
        Some(id),
    )
}
