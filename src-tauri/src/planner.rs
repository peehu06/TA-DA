pub(crate) mod progress;
mod schedules;
#[cfg(test)]
mod tests;

use crate::storage::{Result, StorageError};
use chrono::{Datelike, NaiveDate, TimeDelta, TimeZone, Utc};
use rusqlite::{Connection, OptionalExtension, Transaction, TransactionBehavior, params};
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::HashMap;
use uuid::Uuid;

fn error(message: &'static str) -> StorageError {
    StorageError::Message(message)
}
fn uuid() -> String {
    Uuid::new_v4().to_string()
}
fn identifier(id: &str) -> Result<()> {
    if Uuid::parse_str(id).is_err() {
        return Err(error("Invalid planner identifier."));
    }
    Ok(())
}
pub(crate) fn day(value: &str) -> Result<NaiveDate> {
    value
        .parse::<NaiveDate>()
        .ok()
        .filter(|date| date.to_string() == value && (1970..=9998).contains(&date.year()))
        .ok_or(error("Choose a valid calendar date."))
}
pub(crate) fn workspace_day<T: TimeZone>(tz: &T, instant: i64) -> Result<NaiveDate> {
    Utc.timestamp_millis_opt(instant)
        .single()
        .map(|at| at.with_timezone(tz).date_naive())
        .ok_or(error("Invalid activity timestamp."))
}
fn length(value: &str, limit: usize, required: bool) -> Result<()> {
    if (required && value.trim().is_empty())
        || value.chars().count() > limit
        || value
            .chars()
            .any(|c| c.is_control() && !matches!(c, '\n' | '\t' | '\r'))
    {
        return Err(error(
            "Check the required text and the displayed length limits.",
        ));
    }
    Ok(())
}
fn amount(value: f64) -> Result<()> {
    if !value.is_finite() || value <= 0.0 || value > 1_000_000_000.0 {
        return Err(error("Enter a positive value up to 1,000,000,000."));
    }
    Ok(())
}
fn priority(value: &str) -> Result<()> {
    if !matches!(value, "gentle" | "normal" | "high") {
        return Err(error("Choose a priority."));
    }
    Ok(())
}
fn time(value: Option<u32>) -> Result<()> {
    if value.is_some_and(|m| m >= 1440) {
        return Err(error("Choose a valid local time."));
    }
    Ok(())
}
fn within(value: &str, start: &str, end: &str) -> Result<()> {
    day(value)?;
    if value < start || value > end {
        return Err(error("Choose a date within this plan’s range."));
    }
    Ok(())
}

pub(crate) fn rows(db: &Connection, sql: &str, scope: Option<&str>) -> Result<Vec<Value>> {
    let mut query = db.prepare(sql)?;
    let bind: &[&dyn rusqlite::ToSql] = if let Some(ref scope) = scope {
        &[scope]
    } else {
        &[]
    };
    let collected = query
        .query_map(bind, |r| {
            let value: String = r.get(0)?;
            serde_json::from_str(&value).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    0,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(collected)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlanInput {
    title: String,
    description: String,
    starts_on: String,
    ends_on: String,
    color: String,
    cover: String,
    rewards: bool,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GoalInput {
    title: String,
    description: String,
    category: String,
    priority: String,
    starts_on: String,
    ends_on: String,
    target: f64,
    unit: String,
    metric: String,
    filter_id: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ActivityInput {
    title: String,
    kind: String,
    notes: String,
    day: String,
    minute: Option<u32>,
    priority: String,
    goal_id: Option<String>,
    task_id: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MilestoneInput {
    title: String,
    description: String,
    due_on: Option<String>,
    notes: String,
    task_ids: Vec<String>,
    activity_ids: Vec<String>,
}
#[derive(Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Action {
    SavePlan {
        id: Option<String>,
        input: PlanInput,
        template: Option<String>,
    },
    SetStatus {
        id: String,
        status: String,
    },
    DeletePlan {
        id: String,
    },
    Duplicate {
        id: String,
        starts_on: String,
        title: String,
        goal_ids: Option<Vec<String>>,
    },
    SaveGoal {
        plan_id: String,
        id: Option<String>,
        input: GoalInput,
    },
    CompleteGoal {
        id: String,
        completed: bool,
    },
    DeleteGoal {
        id: String,
    },
    SaveProgress {
        goal_id: String,
        id: String,
        day: String,
        amount: f64,
        notes: String,
    },
    DeleteProgress {
        id: String,
    },
    SaveActivity {
        plan_id: String,
        id: Option<String>,
        input: ActivityInput,
    },
    CompleteActivity {
        id: String,
        completed: bool,
    },
    MoveActivity {
        id: String,
        day: String,
    },
    ReorderActivity {
        id: String,
        earlier: bool,
    },
    DeleteActivity {
        id: String,
    },
    SaveMilestone {
        goal_id: String,
        id: Option<String>,
        input: MilestoneInput,
    },
    CompleteMilestone {
        id: String,
        completed: bool,
    },
    DeleteMilestone {
        id: String,
    },
    SaveDay {
        plan_id: String,
        day: String,
        rest: bool,
        notes: String,
    },
    SaveTarget {
        plan_id: String,
        goal_id: String,
        day: String,
        period: String,
        target: f64,
    },
    DeleteTarget {
        id: String,
    },
    SaveReflection {
        plan_id: String,
        day: String,
        period: String,
        body: String,
    },
    SaveReminder {
        plan_id: String,
        kind: String,
        owner_id: Option<String>,
        enabled: bool,
        minute: u32,
    },
}

struct Plan {
    start: String,
    end: String,
    status: String,
}
fn plan(db: &Connection, id: &str) -> Result<Plan> {
    identifier(id)?;
    db.query_row(
        "SELECT starts_on,ends_on,status FROM monthly_plans WHERE id=?1",
        [id],
        |r| {
            Ok(Plan {
                start: r.get(0)?,
                end: r.get(1)?,
                status: r.get(2)?,
            })
        },
    )
    .optional()?
    .ok_or(error("This plan no longer exists."))
}
fn owner(db: &Connection, sql: &str, id: &str) -> Result<String> {
    identifier(id)?;
    db.query_row(sql, [id], |r| r.get(0))
        .optional()?
        .ok_or(error("This planner entry no longer exists."))
}
const GOAL_OWNER: &str = "SELECT plan_id FROM plan_goals WHERE id=?1";
const ACTIVITY_OWNER: &str = "SELECT plan_id FROM plan_activities WHERE id=?1";
const MILESTONE_OWNER: &str =
    "SELECT g.plan_id FROM plan_milestones m JOIN plan_goals g ON g.id=m.goal_id WHERE m.id=?1";

fn goal_belongs(db: &Connection, goal: &str, plan: &str) -> Result<()> {
    if owner(db, GOAL_OWNER, goal)? != plan {
        return Err(error("Choose a goal from this plan."));
    }
    Ok(())
}

fn save_plan(db: &Connection, id: Option<String>, input: PlanInput, now: i64) -> Result<String> {
    length(&input.title, 120, true)?;
    length(&input.description, 3000, false)?;
    if day(&input.ends_on)? < day(&input.starts_on)? {
        return Err(error("The end date must be on or after the start date."));
    }
    if !matches!(
        input.color.as_str(),
        "lavender" | "blush" | "mint" | "gold" | "blue"
    ) || !matches!(
        input.cover.as_str(),
        "moon"
            | "stars"
            | "garden"
            | "ribbon"
            | "celestialNight"
            | "lavenderJournal"
            | "botanicalGarden"
            | "peachDaydream"
            | "minimalCream"
    ) {
        return Err(error("Choose a plan theme and cover."));
    }
    if let Some(id) = &id {
        plan(db, id)?;
    }
    let id = id.unwrap_or_else(uuid);
    db.execute("INSERT INTO monthly_plans VALUES(?1,?2,?3,?4,?5,?6,?7,?8,'active',?9)
      ON CONFLICT(id) DO UPDATE SET title=excluded.title,description=excluded.description,starts_on=excluded.starts_on,ends_on=excluded.ends_on,
      color=excluded.color,cover=excluded.cover,rewards=excluded.rewards,updated_at=excluded.updated_at",
      params![id,input.title.trim(),input.description.trim(),input.starts_on,input.ends_on,input.color,input.cover,input.rewards,now])?;
    Ok(id)
}

fn save_goal(
    db: &Connection,
    plan_id: &str,
    id: Option<String>,
    input: GoalInput,
) -> Result<String> {
    let plan = plan(db, plan_id)?;
    length(&input.title, 140, true)?;
    length(&input.description, 3000, false)?;
    length(&input.category, 60, false)?;
    length(&input.unit, 45, true)?;
    amount(input.target)?;
    priority(&input.priority)?;
    within(&input.starts_on, &plan.start, &plan.end)?;
    within(&input.ends_on, &input.starts_on, &plan.end)?;
    if !progress::valid(&input.metric) {
        return Err(error("Choose a valid tracking method."));
    }
    if let Some(id) = &id {
        goal_belongs(db, id, plan_id)?;
    }
    if let Some(filter) = &input.filter_id {
        identifier(filter)?;
        let source = progress::filter_kind(&input.metric)
            .ok_or(error("This metric does not use an activity filter."))?;
        let exists = progress::filters(db)?
            .iter()
            .any(|row| row["id"] == *filter && row["kind"] == source);
        let preserved = if let Some(id) = &id {
            db.query_row("SELECT EXISTS(SELECT 1 FROM plan_goals WHERE id=?1 AND metric=?2 AND filter_id=?3)",params![id,input.metric,filter],|r|r.get::<_,bool>(0))?
        } else {
            false
        };
        if !exists && !preserved {
            return Err(error("Choose an existing activity filter."));
        }
    }
    let id = id.unwrap_or_else(uuid);
    db.execute("INSERT INTO plan_goals VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,NULL)
      ON CONFLICT(id) DO UPDATE SET title=excluded.title,description=excluded.description,category=excluded.category,priority=excluded.priority,
      starts_on=excluded.starts_on,ends_on=excluded.ends_on,target=excluded.target,unit=excluded.unit,metric=excluded.metric,filter_id=excluded.filter_id",
      params![id,plan_id,input.title.trim(),input.description.trim(),input.category.trim(),input.priority,input.starts_on,input.ends_on,input.target,input.unit.trim(),input.metric,input.filter_id])?;
    Ok(id)
}

fn save_activity(
    db: &Connection,
    plan_id: &str,
    id: Option<String>,
    input: ActivityInput,
) -> Result<()> {
    let plan = plan(db, plan_id)?;
    within(&input.day, &plan.start, &plan.end)?;
    time(input.minute)?;
    priority(&input.priority)?;
    length(&input.title, 160, input.task_id.is_none())?;
    length(&input.notes, 3000, false)?;
    if !matches!(
        input.kind.as_str(),
        "priority"
            | "task"
            | "study"
            | "appointment"
            | "reading"
            | "hobby"
            | "meditation"
            | "other"
    ) {
        return Err(error("Choose an activity type."));
    }
    if let Some(id) = &id
        && owner(db, ACTIVITY_OWNER, id)? != plan_id
    {
        return Err(error("Choose an activity from this plan."));
    }
    if let Some(goal) = &input.goal_id {
        goal_belongs(db, goal, plan_id)?;
    }
    let title = if let Some(task) = &input.task_id {
        owner(db, "SELECT title FROM tasks WHERE id=?1", task)?
    } else {
        input.title.trim().into()
    };
    let id = id.unwrap_or_else(uuid);
    db.execute("INSERT INTO plan_activities VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,
        (SELECT coalesce(max(position),0)+1 FROM plan_activities WHERE plan_id=?2 AND day=?8),NULL)
      ON CONFLICT(id) DO UPDATE SET goal_id=excluded.goal_id,task_id=excluded.task_id,title=excluded.title,kind=excluded.kind,notes=excluded.notes,
      day=excluded.day,minute=excluded.minute,priority=excluded.priority,
      position=CASE WHEN plan_activities.day<>excluded.day THEN excluded.position ELSE plan_activities.position END,
      completed_at=CASE WHEN plan_activities.task_id IS excluded.task_id THEN plan_activities.completed_at ELSE NULL END",
      params![id,plan_id,input.goal_id,input.task_id,title,input.kind,input.notes.trim(),input.day,input.minute,input.priority])?;
    Ok(())
}

fn save_milestone(
    db: &Connection,
    goal_id: &str,
    id: Option<String>,
    input: MilestoneInput,
) -> Result<()> {
    let plan_id = owner(db, GOAL_OWNER, goal_id)?;
    let plan = plan(db, &plan_id)?;
    length(&input.title, 140, true)?;
    length(&input.description, 3000, false)?;
    length(&input.notes, 3000, false)?;
    if let Some(date) = &input.due_on {
        within(date, &plan.start, &plan.end)?;
    }
    if let Some(id) = &id {
        if owner(db, "SELECT goal_id FROM plan_milestones WHERE id=?1", id)? != goal_id {
            return Err(error("Choose a milestone from this goal."));
        }
    }
    let id = id.unwrap_or_else(uuid);
    db.execute("INSERT INTO plan_milestones VALUES(?1,?2,?3,?4,?5,?6,NULL)
      ON CONFLICT(id) DO UPDATE SET title=excluded.title,description=excluded.description,due_on=excluded.due_on,notes=excluded.notes",
      params![id,goal_id,input.title.trim(),input.description.trim(),input.due_on,input.notes.trim()])?;
    db.execute(
        "DELETE FROM plan_milestone_tasks WHERE milestone_id=?1",
        [&id],
    )?;
    db.execute(
        "DELETE FROM plan_milestone_activities WHERE milestone_id=?1",
        [&id],
    )?;
    for task in input.task_ids {
        owner(db, "SELECT title FROM tasks WHERE id=?1", &task)?;
        db.execute(
            "INSERT INTO plan_milestone_tasks VALUES(?1,?2) ON CONFLICT DO NOTHING",
            params![id, task],
        )?;
    }
    for activity in input.activity_ids {
        if owner(db, ACTIVITY_OWNER, &activity)? != plan_id {
            return Err(error("Choose activities from this plan."));
        }
        db.execute(
            "INSERT INTO plan_milestone_activities VALUES(?1,?2) ON CONFLICT DO NOTHING",
            params![id, activity],
        )?;
    }
    Ok(())
}

fn reorder(db: &Connection, id: &str, earlier: bool) -> Result<()> {
    identifier(id)?;
    let (plan, day, position) = db
        .query_row(
            "SELECT plan_id,day,position FROM plan_activities WHERE id=?1",
            [id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                ))
            },
        )
        .optional()?
        .ok_or(error("This activity no longer exists."))?;
    let sql = if earlier {
        "SELECT id,position FROM plan_activities WHERE plan_id=?1 AND day=?2 AND position<?3 ORDER BY position DESC LIMIT 1"
    } else {
        "SELECT id,position FROM plan_activities WHERE plan_id=?1 AND day=?2 AND position>?3 ORDER BY position LIMIT 1"
    };
    if let Some((other, rank)) = db
        .query_row(sql, params![plan, day, position], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
        })
        .optional()?
    {
        db.execute("UPDATE plan_activities SET position=CASE WHEN id=?1 THEN ?2 ELSE ?3 END WHERE id IN (?1,?4)",params![id,rank,position,other])?;
    }
    Ok(())
}

pub(crate) const PLAN_ROWS: &str = "SELECT json_object('id',id,'title',title,'description',description,'startsOn',starts_on,'endsOn',ends_on,'color',color,'cover',cover,'rewards',json(CASE WHEN rewards=1 THEN 'true' ELSE 'false' END),'status',status) FROM monthly_plans ORDER BY updated_at DESC,id";
pub(crate) const GOALS: &str = "SELECT json_object('id',id,'planId',plan_id,'title',title,'description',description,'category',category,'priority',priority,'startsOn',starts_on,'endsOn',ends_on,'target',target,'unit',unit,'metric',metric,'filterId',filter_id,'completedAt',completed_at) FROM plan_goals WHERE plan_id=?1 ORDER BY ends_on,id";
const ACTIVITIES: &str = "SELECT json_object('id',a.id,'planId',a.plan_id,'goalId',a.goal_id,'taskId',a.task_id,'title',coalesce(t.title,a.title),'kind',a.kind,'notes',a.notes,'day',a.day,'minute',a.minute,'priority',a.priority,'position',a.position,'completedAt',CASE WHEN a.task_id IS NULL THEN a.completed_at ELSE t.completed_at END) FROM plan_activities a LEFT JOIN tasks t ON t.id=a.task_id WHERE a.plan_id=?1 ORDER BY a.day,a.position,a.id";
const MILESTONES:&str="SELECT json_object('id',m.id,'goalId',m.goal_id,'title',m.title,'description',m.description,'dueOn',m.due_on,'notes',m.notes,'completedAt',m.completed_at,
  'taskIds',json((SELECT json_group_array(task_id) FROM plan_milestone_tasks WHERE milestone_id=m.id)),
  'activityIds',json((SELECT json_group_array(activity_id) FROM plan_milestone_activities WHERE milestone_id=m.id))) FROM plan_milestones m JOIN plan_goals g ON g.id=m.goal_id WHERE g.plan_id=?1 ORDER BY m.due_on IS NULL,m.due_on,m.id";
const DAYS: &str = "SELECT json_object('day',day,'rest',json(CASE WHEN rest=1 THEN 'true' ELSE 'false' END),'notes',notes) FROM plan_days WHERE plan_id=?1 ORDER BY day";
const TARGETS: &str = "SELECT json_object('id',id,'goalId',goal_id,'day',day,'period',period,'target',target) FROM plan_period_targets WHERE plan_id=?1 ORDER BY day,id";

fn duplicate(
    db: &Connection,
    id: &str,
    start: &str,
    title: &str,
    chosen: Option<&[String]>,
    now: i64,
) -> Result<String> {
    let original = plan(db, id)?;
    length(title, 120, true)?;
    let new_start = day(start)?;
    let shift = new_start - day(&original.start)?;
    let shift_date = |old: &str| -> Result<String> {
        let result = day(old)?
            .checked_add_signed(shift)
            .ok_or(error("The copied date range is too far away."))?
            .to_string();
        day(&result)?;
        Ok(result)
    };
    let next = uuid();
    db.execute("INSERT INTO monthly_plans SELECT ?2,?3,description,?4,?5,color,cover,rewards,'active',?6 FROM monthly_plans WHERE id=?1",
        params![id,next,title.trim(),start,shift_date(&original.end)?,now])?;
    if let Some(chosen) = chosen {
        for goal in chosen {
            goal_belongs(db, goal, id)?;
        }
    }
    let mut goals = HashMap::new();
    for goal in rows(db, GOALS, Some(id))? {
        let old = goal["id"].as_str().unwrap_or_default();
        if chosen.is_some_and(|ids| !ids.iter().any(|id| id == old)) {
            continue;
        }
        let new = uuid();
        db.execute("INSERT INTO plan_goals SELECT ?2,?3,title,description,category,priority,?4,?5,target,unit,metric,filter_id,NULL FROM plan_goals WHERE id=?1",
            params![old,new,next,shift_date(goal["startsOn"].as_str().unwrap_or_default())?,shift_date(goal["endsOn"].as_str().unwrap_or_default())?])?;
        goals.insert(old.to_owned(), new);
    }
    let mut activities = HashMap::new();
    for entry in rows(db, ACTIVITIES, Some(id))? {
        let linked = entry["goalId"].as_str().and_then(|id| goals.get(id));
        if chosen.is_some() && (linked.is_none() || !entry["completedAt"].is_null()) {
            continue;
        }
        let old = entry["id"].as_str().unwrap_or_default();
        let new = uuid();
        db.execute("INSERT INTO plan_activities SELECT ?2,?3,?4,task_id,title,kind,notes,?5,minute,priority,position,NULL FROM plan_activities WHERE id=?1",
            params![old,new,next,linked,shift_date(entry["day"].as_str().unwrap_or_default())?])?;
        activities.insert(old.to_owned(), new);
    }
    for milestone in rows(db, MILESTONES, Some(id))? {
        let Some(goal) = milestone["goalId"]
            .as_str()
            .and_then(|goal| goals.get(goal))
        else {
            continue;
        };
        if chosen.is_some() && !milestone["completedAt"].is_null() {
            continue;
        }
        let old = milestone["id"].as_str().unwrap_or_default();
        let new = uuid();
        db.execute("INSERT INTO plan_milestones SELECT ?2,?3,title,description,?4,notes,NULL FROM plan_milestones WHERE id=?1",params![old,new,goal,milestone["dueOn"].as_str().map(shift_date).transpose()?])?;
        db.execute("INSERT INTO plan_milestone_tasks SELECT ?2,task_id FROM plan_milestone_tasks WHERE milestone_id=?1",params![old,new])?;
        if let Some(linked) = milestone["activityIds"].as_array() {
            for entry in linked
                .iter()
                .filter_map(|entry| entry.as_str().and_then(|old| activities.get(old)))
            {
                db.execute(
                    "INSERT INTO plan_milestone_activities VALUES(?1,?2)",
                    params![new, entry],
                )?;
            }
        }
    }
    for target in rows(db, TARGETS, Some(id))? {
        let Some(goal) = target["goalId"].as_str().and_then(|id| goals.get(id)) else {
            continue;
        };
        let mut date = day(&shift_date(target["day"].as_str().unwrap_or_default())?)?;
        if target["period"] == "week" {
            date -= TimeDelta::days(i64::from(date.weekday().num_days_from_monday()));
        }
        db.execute("INSERT INTO plan_period_targets SELECT ?2,?3,?4,?5,period,target FROM plan_period_targets WHERE id=?1",
            params![target["id"].as_str(),uuid(),next,goal,date.to_string()])?;
    }
    if chosen.is_none() {
        for date in rows(db, DAYS, Some(id))?
            .into_iter()
            .filter(|date| date["rest"] == true)
        {
            db.execute(
                "INSERT INTO plan_days VALUES(?1,?2,1,'')",
                params![next, shift_date(date["day"].as_str().unwrap_or_default())?],
            )?;
        }
    }
    Ok(next)
}

fn add_template(db: &Connection, id: &str, name: &str) -> Result<()> {
    let plan = plan(db, id)?;
    let (title, metric, unit, target, steps) = match name {
        "academic" => (
            "Review the topics that need attention",
            "studySessions",
            "sessions",
            6.0,
            ["Pick two topics to revisit", "Write a short summary"],
        ),
        "exams" => (
            "Use practice questions to prepare",
            "manual",
            "practice sets",
            5.0,
            ["List the topics in scope", "Try a timed practice set"],
        ),
        "coding" => (
            "Build a small project",
            "manual",
            "steps",
            4.0,
            ["Sketch one feature", "Make a working first version"],
        ),
        "english" => (
            "Practice speaking in everyday situations",
            "manual",
            "sessions",
            5.0,
            [
                "Choose a conversation prompt",
                "Record a short practice clip",
            ],
        ),
        "reading" => (
            "Make space for a book",
            "readingSessions",
            "sessions",
            5.0,
            ["Choose a book", "Save a memorable passage"],
        ),
        "creative" => (
            "Explore a creative idea",
            "hobbySessions",
            "sessions",
            4.0,
            [
                "Try one small experiment",
                "Keep a piece you enjoyed making",
            ],
        ),
        "wellness" => (
            "Explore routines that feel manageable",
            "manual",
            "check-ins",
            1.0,
            [
                "Write down something that helps",
                "Choose one routine to try",
            ],
        ),
        "skill" => (
            "Practice a skill",
            "practiceSessions",
            "sessions",
            5.0,
            [
                "Identify one thing to practice",
                "Write a note on what changed",
            ],
        ),
        "custom" => (
            "Choose a personal challenge",
            "manual",
            "steps",
            3.0,
            ["Decide what success looks like", "Try a first step"],
        ),
        _ => return Err(error("Choose a listed plan template.")),
    };
    let goal = save_goal(
        db,
        id,
        None,
        GoalInput {
            title: title.into(),
            description: String::new(),
            category: String::new(),
            priority: "normal".into(),
            starts_on: plan.start,
            ends_on: plan.end,
            target,
            unit: unit.into(),
            metric: metric.into(),
            filter_id: None,
        },
    )?;
    for title in steps {
        save_milestone(
            db,
            &goal,
            None,
            MilestoneInput {
                title: title.into(),
                description: String::new(),
                due_on: None,
                notes: String::new(),
                task_ids: vec![],
                activity_ids: vec![],
            },
        )?;
    }
    Ok(())
}

fn snapshot<T: TimeZone>(
    db: &Connection,
    selected: Option<&str>,
    tz: &T,
    now: i64,
) -> Result<Value> {
    let today = workspace_day(tz, now)?;
    let parent = selected
        .map(|id| {
            db.query_row(GOAL_OWNER, [id], |r| r.get::<_, String>(0))
                .optional()
        })
        .transpose()?
        .flatten();
    let selected = parent.as_deref().or(selected);
    let mut plans = rows(db, PLAN_ROWS, None)?;
    let events = if plans.is_empty() {
        vec![]
    } else {
        progress::events(db, tz)?
    };
    let mut detail = Value::Null;
    for summary in &mut plans {
        let id = summary["id"].as_str().unwrap_or_default().to_owned();
        let start = day(summary["startsOn"].as_str().unwrap_or_default())?;
        let end = day(summary["endsOn"].as_str().unwrap_or_default())?;
        let mut goals = rows(db, GOALS, Some(&id))?;
        for goal in &mut goals {
            goal["value"] = json!(progress::goal_value(
                db,
                &events,
                goal,
                start,
                end.min(today)
            )?);
        }
        let activities = rows(db, ACTIVITIES, Some(&id))?;
        let milestones = rows(db, MILESTONES, Some(&id))?;
        let done = goals
            .iter()
            .filter(|goal| {
                !goal["completedAt"].is_null()
                    || goal["value"].as_f64().unwrap_or_default() + 1e-9
                        >= goal["target"].as_f64().unwrap_or(f64::INFINITY)
            })
            .count();
        let today_string = today.to_string();
        summary["goalCount"] = json!(goals.len());
        summary["goalsComplete"] = json!(done);
        summary["dayNumber"] =
            json!(((today - start).num_days() + 1).clamp(0, (end - start).num_days() + 1));
        summary["dayCount"] = json!((end - start).num_days() + 1);
        summary["todayActivities"] = json!(
            activities
                .iter()
                .filter(|entry| entry["day"] == today_string)
                .collect::<Vec<_>>()
        );
        summary["nextMilestone"] = milestones
            .iter()
            .find(|entry| {
                entry["completedAt"].is_null()
                    && entry["dueOn"]
                        .as_str()
                        .is_some_and(|due| due >= today_string.as_str())
            })
            .cloned()
            .unwrap_or(Value::Null);
        if Some(id.as_str()) != selected {
            continue;
        }
        let mut targets = rows(db, TARGETS, Some(&id))?;
        for target in &mut targets {
            let from = day(target["day"].as_str().unwrap_or_default())?;
            let through = if target["period"] == "week" {
                from + TimeDelta::days(6)
            } else {
                from
            };
            if let Some(goal) = goals.iter().find(|goal| goal["id"] == target["goalId"]) {
                target["value"] = json!(progress::goal_value(
                    db,
                    &events,
                    goal,
                    from.max(start),
                    through.min(end).min(today)
                )?);
            }
        }
        let mut tasks = rows(
            db,
            "SELECT json_object('id',id,'title',title,'dueAt',due_at,'completedAt',completed_at) FROM tasks ORDER BY due_at IS NULL,due_at,title",
            None,
        )?;
        for task in &mut tasks {
            task["dueOn"] = json!(
                task["dueAt"]
                    .as_i64()
                    .map(|at| workspace_day(tz, at).map(|date| date.to_string()))
                    .transpose()?
            );
        }
        let habit_schedule = rows(
            db,
            "SELECT json_object('id',id,'name',name,'startsOn',starts_on,'endsOn',ends_on,'weekdays',weekdays,'restDays',rest_days) FROM ritual_habits WHERE archived_at IS NULL ORDER BY rank",
            None,
        )?;
        let habit_entries = rows(
            db,
            "SELECT json_object('habitId',habit_id,'day',day,'status',status,'movedTo',moved_to) FROM ritual_habit_logs",
            None,
        )?;
        let review = [
            "studySessions",
            "studyMinutes",
            "focusSessions",
            "focusMinutes",
            "readingSessions",
            "pages",
            "practiceSessions",
            "practiceMinutes",
            "habitDays",
            "habitCompletions",
        ]
        .into_iter()
        .map(|metric| {
            (
                metric,
                progress::automatic(&events, metric, None, start, end.min(today)),
            )
        })
        .collect::<HashMap<_, _>>();
        detail = json!({"id":id,"goals":goals,"activities":activities,"milestones":milestones,"targets":targets,"days":rows(db,DAYS,Some(&id))?,"tasks":tasks,"habitSchedule":habit_schedule,"habitEntries":habit_entries,"filters":progress::filters(db)?,
            "progress":rows(db,"SELECT json_object('id',p.id,'goalId',p.goal_id,'day',p.day,'amount',p.amount,'notes',p.notes) FROM plan_progress p JOIN plan_goals g ON g.id=p.goal_id WHERE g.plan_id=?1 ORDER BY p.day DESC,p.created_at DESC",Some(&id))?,
            "reflections":rows(db,"SELECT json_object('day',day,'period',period,'body',body) FROM plan_reflections WHERE plan_id=?1 ORDER BY day DESC",Some(&id))?,
            "reminders":schedules::snapshot(db,&id)?,
            "exams":rows(db,"SELECT json_object('id',id,'title',title,'day',exam_on,'status',status) FROM exams ORDER BY exam_on,id",None)?,
            "review":review
        });
    }
    Ok(json!({"today":today.to_string(),"plans":plans,"detail":detail}))
}

pub fn update<T: TimeZone>(
    db: &Connection,
    selected: Option<String>,
    action: Option<Action>,
    tz: &T,
    now: i64,
) -> Result<Value> {
    let Some(action) = action else {
        return snapshot(db, selected.as_deref(), tz, now);
    };
    let tx = Transaction::new_unchecked(db, TransactionBehavior::Immediate)?;
    let result = apply_in_transaction(&tx, selected, action, tz, now)?;
    tx.commit()?;
    Ok(result)
}

pub(crate) fn apply_in_transaction<T: TimeZone>(
    db: &Connection,
    selected: Option<String>,
    action: Action,
    tz: &T,
    now: i64,
) -> Result<Value> {
    let today = workspace_day(tz, now)?.to_string();
    let mut next = selected;
    let sync = match action {
        Action::SavePlan {
            id,
            input,
            template,
        } => {
            let creating = id.is_none();
            let id = save_plan(&db, id, input, now)?;
            if let Some(template) = template {
                if !creating {
                    return Err(error("Templates are applied when creating a plan."));
                }
                add_template(&db, &id, &template)?;
            }
            next = Some(id.clone());
            Some(id)
        }
        Action::SetStatus { id, status } => {
            plan(&db, &id)?;
            if !matches!(status.as_str(), "active" | "paused" | "archived") {
                return Err(error("Choose a valid plan status."));
            }
            db.execute(
                "UPDATE monthly_plans SET status=?2,updated_at=?3 WHERE id=?1",
                params![id, status, now],
            )?;
            Some(id)
        }
        Action::DeletePlan { id } => {
            plan(&db, &id)?;
            schedules::cancel(&db, "plan_id", &id, now)?;
            db.execute("DELETE FROM monthly_plans WHERE id=?1", [id])?;
            next = None;
            None
        }
        Action::Duplicate {
            id,
            starts_on,
            title,
            goal_ids,
        } => {
            next = Some(duplicate(
                &db,
                &id,
                &starts_on,
                &title,
                goal_ids.as_deref(),
                now,
            )?);
            None
        }
        Action::SaveGoal { plan_id, id, input } => {
            save_goal(&db, &plan_id, id, input)?;
            Some(plan_id)
        }
        Action::CompleteGoal { id, completed } => {
            let plan_id = owner(&db, GOAL_OWNER, &id)?;
            db.execute("UPDATE plan_goals SET completed_at=CASE WHEN ?2 THEN coalesce(completed_at,?3) END WHERE id=?1",params![id,completed,now])?;
            Some(plan_id)
        }
        Action::DeleteGoal { id } => {
            owner(&db, GOAL_OWNER, &id)?;
            schedules::cancel(&db, "goal_id", &id, now)?;
            db.execute("DELETE FROM plan_goals WHERE id=?1", [id])?;
            None
        }
        Action::SaveProgress {
            goal_id,
            id,
            day: date,
            amount: value,
            notes,
        } => {
            identifier(&id)?;
            amount(value)?;
            length(&notes, 1200, false)?;
            let plan = plan(&db, &owner(&db, GOAL_OWNER, &goal_id)?)?;
            let (start, end, metric): (String, String, String) = db.query_row(
                "SELECT starts_on,ends_on,metric FROM plan_goals WHERE id=?1",
                [&goal_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )?;
            within(
                &date,
                &start.max(plan.start),
                &end.min(plan.end).min(today.clone()),
            )?;
            if metric != "manual" {
                return Err(error("Milestones and automatic goals use saved activity."));
            }
            db.execute("INSERT INTO plan_progress VALUES(?1,?2,?3,?4,?5,?6) ON CONFLICT(id) DO UPDATE SET day=excluded.day,amount=excluded.amount,notes=excluded.notes WHERE plan_progress.goal_id=excluded.goal_id",params![id,goal_id,date,value,notes.trim(),now])?;
            None
        }
        Action::DeleteProgress { id } => {
            identifier(&id)?;
            db.execute("DELETE FROM plan_progress WHERE id=?1", [id])?;
            None
        }
        Action::SaveActivity { plan_id, id, input } => {
            save_activity(&db, &plan_id, id, input)?;
            Some(plan_id)
        }
        Action::CompleteActivity { id, completed } => {
            owner(&db, ACTIVITY_OWNER, &id)?;
            let task = db.query_row(
                "SELECT task_id FROM plan_activities WHERE id=?1",
                [&id],
                |r| r.get::<_, Option<String>>(0),
            )?;
            if let Some(task) = task {
                db.execute("UPDATE tasks SET completed_at=CASE WHEN ?2 THEN coalesce(completed_at,?3) END,updated_at=?3 WHERE id=?1",params![task,completed,now])?;
            } else {
                db.execute("UPDATE plan_activities SET completed_at=CASE WHEN ?2 THEN coalesce(completed_at,?3) END WHERE id=?1",params![id,completed,now])?;
            }
            Some(owner(&db, ACTIVITY_OWNER, &id)?)
        }
        Action::MoveActivity { id, day: date } => {
            let plan_id = owner(&db, ACTIVITY_OWNER, &id)?;
            let p = plan(&db, &plan_id)?;
            within(&date, &p.start, &p.end)?;
            db.execute("UPDATE plan_activities SET day=?2,position=(SELECT coalesce(max(position),0)+1 FROM plan_activities WHERE plan_id=?3 AND day=?2) WHERE id=?1 AND day<>?2",params![id,date,plan_id])?;
            Some(plan_id)
        }
        Action::ReorderActivity { id, earlier } => {
            reorder(&db, &id, earlier)?;
            None
        }
        Action::DeleteActivity { id } => {
            owner(&db, ACTIVITY_OWNER, &id)?;
            schedules::cancel(&db, "activity_id", &id, now)?;
            db.execute("DELETE FROM plan_activities WHERE id=?1", [id])?;
            None
        }
        Action::SaveMilestone { goal_id, id, input } => {
            let p = owner(&db, GOAL_OWNER, &goal_id)?;
            save_milestone(&db, &goal_id, id, input)?;
            Some(p)
        }
        Action::CompleteMilestone { id, completed } => {
            let p = owner(&db, MILESTONE_OWNER, &id)?;
            db.execute("UPDATE plan_milestones SET completed_at=CASE WHEN ?2 THEN coalesce(completed_at,?3) END WHERE id=?1",params![id,completed,now])?;
            Some(p)
        }
        Action::DeleteMilestone { id } => {
            owner(&db, MILESTONE_OWNER, &id)?;
            schedules::cancel(&db, "milestone_id", &id, now)?;
            db.execute("DELETE FROM plan_milestones WHERE id=?1", [id])?;
            None
        }
        Action::SaveDay {
            plan_id,
            day: date,
            rest,
            notes,
        } => {
            let p = plan(&db, &plan_id)?;
            within(&date, &p.start, &p.end)?;
            length(&notes, 4000, false)?;
            db.execute("INSERT INTO plan_days VALUES(?1,?2,?3,?4) ON CONFLICT(plan_id,day) DO UPDATE SET rest=excluded.rest,notes=excluded.notes",params![plan_id,date,rest,notes.trim()])?;
            None
        }
        Action::SaveTarget {
            plan_id,
            goal_id,
            day: date,
            period,
            target,
        } => {
            let p = plan(&db, &plan_id)?;
            goal_belongs(&db, &goal_id, &plan_id)?;
            amount(target)?;
            let date = period_date(&date, &period, &p)?;
            db.execute("INSERT INTO plan_period_targets VALUES(?1,?2,?3,?4,?5,?6) ON CONFLICT(goal_id,day,period) DO UPDATE SET target=excluded.target",params![uuid(),plan_id,goal_id,date,period,target])?;
            None
        }
        Action::DeleteTarget { id } => {
            identifier(&id)?;
            db.execute("DELETE FROM plan_period_targets WHERE id=?1", [id])?;
            None
        }
        Action::SaveReflection {
            plan_id,
            day: date,
            period,
            body,
        } => {
            let p = plan(&db, &plan_id)?;
            length(&body, 12000, false)?;
            let date = if period == "review" {
                p.end
            } else {
                period_date(&date, &period, &p)?
            };
            if body.trim().is_empty() {
                db.execute(
                    "DELETE FROM plan_reflections WHERE plan_id=?1 AND day=?2 AND period=?3",
                    params![plan_id, date, period],
                )?;
            } else {
                db.execute("INSERT INTO plan_reflections VALUES(?1,?2,?3,?4,?5) ON CONFLICT(plan_id,day,period) DO UPDATE SET body=excluded.body,updated_at=excluded.updated_at",params![plan_id,date,period,body.trim(),now])?;
            }
            None
        }
        Action::SaveReminder {
            plan_id,
            kind,
            owner_id,
            enabled,
            minute,
        } => {
            schedules::save(&db, &plan_id, &kind, owner_id.as_deref(), enabled, minute)?;
            Some(plan_id)
        }
    };
    if let Some(plan) = sync {
        schedules::sync(&db, &plan, tz, now)?;
    }
    snapshot(db, next.as_deref(), tz, now)
}

fn period_date(value: &str, period: &str, plan: &Plan) -> Result<String> {
    let date = day(value)?;
    match period {
        "day" => within(value, &plan.start, &plan.end)?,
        "week" => {
            if date.weekday().num_days_from_monday() != 0
                || date + TimeDelta::days(6) < day(&plan.start)?
                || date > day(&plan.end)?
            {
                return Err(error("Choose a Monday for a week that overlaps this plan."));
            }
        }
        _ => return Err(error("Choose a daily or weekly entry.")),
    }
    Ok(value.to_owned())
}
