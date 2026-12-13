use super::{day, rows, workspace_day};
use crate::storage::Result;
use chrono::{NaiveDate, TimeZone};
use rusqlite::Connection;
use serde_json::Value;
use std::collections::HashMap;

#[derive(Clone)]
pub(crate) struct Event {
    pub family: String,
    pub key: String,
    pub owner: Option<String>,
    pub date: NaiveDate,
    pub minutes: f64,
    pub quantity: f64,
}

const EVENTS: &str = "
 SELECT 'tasks',id,id,NULL,completed_at,0,1 FROM tasks WHERE completed_at IS NOT NULL
 UNION ALL SELECT 'focus',id,task_id,NULL,completed_at,duration_minutes,1 FROM focus_sessions
 UNION ALL SELECT 'study',id,subject_id,NULL,completed_at,duration_minutes,1 FROM focus_sessions WHERE subject_id IS NOT NULL
 UNION ALL SELECT 'study',id,subject_id,NULL,ended_at,(ended_at-started_at)/60000.0,1 FROM study_sessions
 UNION ALL SELECT 'topics',t.id,s.subject_id,NULL,t.completed_at,0,1 FROM topics t JOIN topic_subjects s ON s.topic_id=t.id WHERE t.completed=1 AND t.completed_at IS NOT NULL
 UNION ALL SELECT 'chapters',c.id,u.subject_id,NULL,max(t.completed_at),0,1 FROM chapters c JOIN study_units u ON u.id=c.unit_id JOIN topics t ON t.chapter_id=c.id GROUP BY c.id HAVING min(t.completed)=1 AND max(t.completed_at) IS NOT NULL
 UNION ALL SELECT 'revisions',r.id,s.subject_id,NULL,r.completed_at,0,1 FROM revisions r JOIN topic_subjects s ON s.topic_id=r.topic_id
 UNION ALL SELECT 'practice',id,skill_id,NULL,completed_at,duration_minutes,1 FROM focus_sessions WHERE skill_id IS NOT NULL
 UNION ALL SELECT 'practice',id,skill_id,NULL,ended_at,(ended_at-started_at)/60000.0,1 FROM practice_sessions
 UNION ALL SELECT 'skillMilestones',id,skill_id,NULL,completed_at,0,1 FROM skill_milestones WHERE completed=1 AND completed_at IS NOT NULL
 UNION ALL SELECT 'meditation',id,NULL,NULL,completed_at,duration_minutes,1 FROM meditation_sessions
 UNION ALL SELECT 'habits',habit_id||':'||day,habit_id,day,NULL,0,1 FROM ritual_habit_logs WHERE status='complete'
 UNION ALL SELECT 'reading',coalesce(focus_id,id),book_id,day,NULL,minutes,pages FROM ritual_sessions WHERE book_id IS NOT NULL
 UNION ALL SELECT 'books',id,id,finished_on,NULL,0,1 FROM ritual_books WHERE status='finished' AND finished_on IS NOT NULL
 UNION ALL SELECT 'hobby',coalesce(focus_id,id),hobby_id,day,NULL,minutes,1 FROM ritual_sessions WHERE hobby_id IS NOT NULL
 UNION ALL SELECT 'hobbyMilestones',id,hobby_id,day,NULL,0,1 FROM ritual_milestones
 UNION ALL SELECT 'planMilestones',m.id,m.goal_id,NULL,m.completed_at,0,1 FROM plan_milestones m WHERE m.completed_at IS NOT NULL";

pub(crate) fn events<T: TimeZone>(db: &Connection, tz: &T) -> Result<Vec<Event>> {
    let mut query = db.prepare(EVENTS)?;
    let raw = query
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<String>>(2)?,
                r.get::<_, Option<String>>(3)?,
                r.get::<_, Option<i64>>(4)?,
                r.get::<_, f64>(5)?,
                r.get::<_, f64>(6)?,
            ))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    raw.into_iter()
        .map(
            |(family, key, owner, calendar, instant, minutes, quantity)| {
                Ok(Event {
                    family,
                    key,
                    owner,
                    minutes,
                    quantity,
                    date: match calendar {
                        Some(date) => day(&date)?,
                        None => workspace_day(
                            tz,
                            instant.ok_or(super::error("An activity has no date."))?,
                        )?,
                    },
                })
            },
        )
        .collect()
}

pub(super) fn filter_kind(metric: &str) -> Option<&'static str> {
    match metric {
        "tasks" | "focusSessions" | "focusMinutes" | "focusHours" => Some("task"),
        "studySessions" | "studyMinutes" | "studyHours" | "topics" | "chapters" | "revisions" => {
            Some("subject")
        }
        "practiceSessions" | "practiceMinutes" | "practiceHours" | "skillMilestones" => {
            Some("skill")
        }
        "habitDays" | "habitCompletions" => Some("habit"),
        "readingSessions" | "readingMinutes" | "pages" | "books" => Some("book"),
        "hobbySessions" | "hobbyMinutes" | "hobbyMilestones" => Some("hobby"),
        _ => None,
    }
}

pub(super) fn filters(db: &Connection) -> Result<Vec<Value>> {
    rows(db,"SELECT json_object('kind',kind,'id',id,'title',title) FROM (
      SELECT 'task' kind,id,title FROM tasks UNION ALL SELECT 'subject',id,title FROM subjects
      UNION ALL SELECT 'skill',id,title FROM skills UNION ALL SELECT 'habit',id,name FROM ritual_habits
      UNION ALL SELECT 'book',id,title FROM ritual_books UNION ALL SELECT 'hobby',id,name FROM ritual_hobbies
    ) ORDER BY title COLLATE NOCASE,id",None)
}

fn definition(metric: &str) -> Option<(&'static str, &'static str)> {
    Some(match metric {
        "tasks" => ("tasks", "count"),
        "focusSessions" => ("focus", "count"),
        "focusMinutes" => ("focus", "minutes"),
        "focusHours" => ("focus", "hours"),
        "studySessions" => ("study", "count"),
        "studyMinutes" => ("study", "minutes"),
        "studyHours" => ("study", "hours"),
        "topics" => ("topics", "count"),
        "chapters" => ("chapters", "count"),
        "revisions" => ("revisions", "count"),
        "practiceSessions" => ("practice", "count"),
        "practiceMinutes" => ("practice", "minutes"),
        "practiceHours" => ("practice", "hours"),
        "skillMilestones" => ("skillMilestones", "count"),
        "planMilestones" => ("planMilestones", "count"),
        "meditationSessions" => ("meditation", "count"),
        "meditationMinutes" => ("meditation", "minutes"),
        "meditationDays" => ("meditation", "days"),
        "habitDays" => ("habits", "days"),
        "habitCompletions" => ("habits", "count"),
        "readingSessions" => ("reading", "count"),
        "readingMinutes" => ("reading", "minutes"),
        "pages" => ("reading", "quantity"),
        "books" => ("books", "count"),
        "hobbySessions" => ("hobby", "count"),
        "hobbyMinutes" => ("hobby", "minutes"),
        "hobbyMilestones" => ("hobbyMilestones", "count"),
        "activitySessions" => ("sessions", "count"),
        "activityMinutes" => ("sessions", "minutes"),
        _ => return None,
    })
}

pub(super) fn valid(metric: &str) -> bool {
    metric == "manual" || definition(metric).is_some()
}

pub(crate) fn automatic(
    events: &[Event],
    metric: &str,
    filter: Option<&str>,
    start: NaiveDate,
    end: NaiveDate,
) -> f64 {
    contributions(events, metric, filter, start, end)
        .into_iter()
        .map(|(_, value)| value)
        .sum()
}

pub(crate) fn contributions<'a>(
    events: &'a [Event],
    metric: &str,
    filter: Option<&str>,
    start: NaiveDate,
    end: NaiveDate,
) -> Vec<(&'a Event, f64)> {
    let Some((family, measure)) = definition(metric) else {
        return Vec::new();
    };
    let combined = family == "sessions";
    let mut unique = HashMap::new();
    for event in events.iter().filter(|event| {
        (event.family == family
            || (combined
                && matches!(
                    event.family.as_str(),
                    "focus" | "study" | "practice" | "meditation" | "reading" | "hobby"
                )))
            && filter.is_none_or(|owner| event.owner.as_deref() == Some(owner))
    }) {
        // A focus interval's original completion date governs combined activity, even if its linked session was backdated.
        let preferred = if combined && event.family != "focus" {
            0
        } else {
            1
        };
        let key = if measure == "days" {
            event.date.to_string()
        } else {
            event.key.clone()
        };
        let value = match measure {
            "minutes" => event.minutes,
            "hours" => event.minutes / 60.0,
            "quantity" => event.quantity,
            _ => 1.0,
        };
        let entry = unique.entry(key).or_insert((preferred, event, value));
        if preferred > entry.0
            || (preferred == entry.0
                && (event.date, event.key.as_str()) < (entry.1.date, entry.1.key.as_str()))
        {
            *entry = (preferred, event, value);
        }
    }
    unique
        .into_values()
        .filter(|(_, event, _)| event.date >= start && event.date <= end)
        .map(|(_, event, value)| (event, value))
        .collect()
}

pub(crate) fn goal_value(
    db: &Connection,
    events: &[Event],
    goal: &Value,
    start: NaiveDate,
    end: NaiveDate,
) -> Result<f64> {
    let id = goal["id"].as_str().unwrap_or_default();
    let metric = goal["metric"].as_str().unwrap_or_default();
    let filter = if metric == "planMilestones" {
        Some(id)
    } else {
        goal["filterId"].as_str()
    };
    let start = start.max(day(goal["startsOn"].as_str().unwrap_or_default())?);
    let end = end.min(day(goal["endsOn"].as_str().unwrap_or_default())?);
    if start > end {
        return Ok(0.0);
    }
    if metric == "manual" {
        return Ok(db.query_row("SELECT coalesce(sum(amount),0) FROM plan_progress WHERE goal_id=?1 AND day BETWEEN ?2 AND ?3",rusqlite::params![id,start.to_string(),end.to_string()],|r|r.get(0))?);
    }
    Ok(automatic(events, metric, filter, start, end))
}
