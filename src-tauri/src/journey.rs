use crate::{
    planner::{self, progress},
    storage::{Result, StorageError},
};
use chrono::{Datelike, Months, NaiveDate, TimeDelta, TimeZone};
use rusqlite::{Connection, Transaction, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashMap};
use uuid::Uuid;

#[cfg(test)]
mod tests;

fn error(text: &'static str) -> StorageError {
    StorageError::Message(text)
}
const METRICS: &[&str] = &[
    "tasks",
    "focusSessions",
    "focusMinutes",
    "studySessions",
    "studyMinutes",
    "topics",
    "chapters",
    "revisions",
    "practiceSessions",
    "practiceMinutes",
    "skillMilestones",
    "meditationSessions",
    "meditationMinutes",
    "meditationDays",
    "habitCompletions",
    "readingSessions",
    "readingMinutes",
    "pages",
    "books",
    "hobbySessions",
    "hobbyMinutes",
    "hobbyMilestones",
    "planMilestones",
    "activitySessions",
    "activityMinutes",
];

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Query {
    period: String,
    start: Option<String>,
    end: Option<String>,
    task: Option<String>,
    course: Option<String>,
    subject: Option<String>,
    skill: Option<String>,
    goal: Option<String>,
}

fn range(query: &Query, today: NaiveDate) -> Result<(NaiveDate, NaiveDate)> {
    let monday = today - TimeDelta::days(i64::from(today.weekday().num_days_from_monday()));
    let month = today.with_day(1).expect("first day of current month");
    let dates = match query.period.as_str() {
        "today" => (today, today),
        "yesterday" => (today - TimeDelta::days(1), today - TimeDelta::days(1)),
        "seven" => (today - TimeDelta::days(6), today),
        "week" => (monday, today),
        "previousWeek" => (monday - TimeDelta::days(7), monday - TimeDelta::days(1)),
        "month" => (month, today),
        "previousMonth" => (
            month
                .checked_sub_months(Months::new(1))
                .ok_or(error("Invalid reporting month."))?,
            month - TimeDelta::days(1),
        ),
        "year" => (
            today.with_ordinal(1).expect("first day of current year"),
            today,
        ),
        "all" => (planner::day("1970-01-01")?, today),
        "custom" => (
            planner::day(query.start.as_deref().unwrap_or_default())?,
            planner::day(query.end.as_deref().unwrap_or_default())?,
        ),
        _ => return Err(error("Choose a reporting period.")),
    };
    if dates.0 > dates.1 || dates.1 > today {
        return Err(error(
            "Choose an ordered date range ending today or earlier.",
        ));
    }
    for id in [
        &query.task,
        &query.course,
        &query.subject,
        &query.skill,
        &query.goal,
    ]
    .into_iter()
    .flatten()
    {
        if Uuid::parse_str(id).is_err() {
            return Err(error("Choose a valid analytics filter."));
        }
    }
    Ok(dates)
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Bucket {
    tasks: u32,
    focus_minutes: f64,
    study_minutes: f64,
    practice_minutes: f64,
    meditation_minutes: f64,
    reading_minutes: f64,
    pages: f64,
    habits: u32,
    hobbies: u32,
}

fn groups(values: impl Iterator<Item = (String, f64)>) -> Vec<Value> {
    let mut sums = BTreeMap::new();
    for (key, value) in values {
        *sums.entry(key).or_insert(0.0) += value;
    }
    let mut result = sums.into_iter().collect::<Vec<_>>();
    result.sort_by(|(a, x), (b, y)| y.total_cmp(x).then(a.cmp(b)));
    result
        .into_iter()
        .map(|(label, value)| json!({"label":label,"value":value}))
        .collect()
}

fn read(db: &Connection, sql: &str) -> Result<Vec<Value>> {
    planner::rows(db, sql, None)
}
fn label(value: &Value, key: &str) -> String {
    value[key].as_str().unwrap_or_default().to_owned()
}

fn plans(
    db: &Connection,
    events: &[progress::Event],
    start: NaiveDate,
    end: NaiveDate,
    today: NaiveDate,
    selected: Option<&str>,
) -> Result<(Vec<Value>, Vec<Value>, Option<NaiveDate>)> {
    let mut result = Vec::new();
    let mut sources = Vec::new();
    let mut first_completion: Option<NaiveDate> = None;
    let milestone_rows = read(
        db,
        "SELECT json_object('id',m.id,'planId',g.plan_id,'title',m.title,'dueOn',m.due_on,'completedAt',m.completed_at) FROM plan_milestones m JOIN plan_goals g ON g.id=m.goal_id ORDER BY m.due_on,m.id",
    )?;
    for plan in read(db, planner::PLAN_ROWS)? {
        let id = label(&plan, "id");
        let begin = planner::day(&label(&plan, "startsOn"))?;
        let finish = planner::day(&label(&plan, "endsOn"))?;
        let mut goals = planner::rows(db, planner::GOALS, Some(&id))?;
        let mut completed = 0;
        for goal in &mut goals {
            let value = progress::goal_value(db, events, goal, begin, finish.min(today))?;
            let target = goal["target"].as_f64().unwrap_or(f64::INFINITY);
            let done = goal["completedAt"].is_number() || value + 1e-9 >= target;
            completed += usize::from(done);
            goal["value"] = json!(value);
            goal["periodValue"] = json!(progress::goal_value(
                db,
                events,
                goal,
                begin.max(start),
                finish.min(end)
            )?);
            goal["done"] = json!(done);
            if goal["id"].as_str() == selected && selected.is_some() {
                let metric = label(goal, "metric");
                let goal_id = label(goal, "id");
                let from = start
                    .max(begin)
                    .max(planner::day(&label(goal, "startsOn"))?);
                let through = end.min(finish).min(planner::day(&label(goal, "endsOn"))?);
                if metric == "manual" {
                    sources=planner::rows(db,"SELECT json_object('id',id,'day',day,'family','manual','value',amount) FROM plan_progress WHERE goal_id=?1 ORDER BY day DESC,id",Some(&goal_id))?.into_iter().filter(|row|row["day"].as_str().is_some_and(|date|date>=from.to_string().as_str() && date<=through.to_string().as_str())).collect();
                } else {
                    let filter = if metric == "planMilestones" {
                        Some(goal_id.as_str())
                    } else {
                        goal["filterId"].as_str()
                    };
                    sources=progress::contributions(events,&metric,filter,from,through).into_iter().map(|(event,value)|json!({"id":event.key,"day":event.date.to_string(),"family":event.family,"value":value,"ownerId":event.owner})).collect();
                }
                sources.sort_by(|a, b| {
                    b["day"]
                        .as_str()
                        .cmp(&a["day"].as_str())
                        .then(a["id"].as_str().cmp(&b["id"].as_str()))
                });
            }
        }
        let done = finish <= today && !goals.is_empty() && completed == goals.len();
        if done {
            first_completion = Some(first_completion.map_or(finish, |date| date.min(finish)));
        }
        if begin > end || finish < start {
            continue;
        }
        let targets = planner::rows(
            db,
            "SELECT json_object('id',id,'goalId',goal_id,'day',day,'target',target) FROM plan_period_targets WHERE plan_id=?1 AND period='week' ORDER BY day,id",
            Some(&id),
        )?;
        let mut weekly = Vec::new();
        for mut target in targets {
            let from = planner::day(&label(&target, "day"))?;
            let through = from + TimeDelta::days(6);
            if through < start || from > end {
                continue;
            }
            if let Some(goal) = goals.iter().find(|goal| goal["id"] == target["goalId"]) {
                target["title"] = goal["title"].clone();
                target["unit"] = goal["unit"].clone();
                target["value"] = json!(progress::goal_value(
                    db,
                    events,
                    goal,
                    from.max(begin).max(start),
                    through.min(finish).min(end)
                )?);
                weekly.push(target);
            }
        }
        let milestones = milestone_rows
            .iter()
            .filter(|row| row["planId"] == id)
            .collect::<Vec<_>>();
        result.push(json!({"id":id,"title":plan["title"],"startsOn":plan["startsOn"],"endsOn":plan["endsOn"],"status":plan["status"],"done":done,"goals":goals,"goalsComplete":completed,"weekly":weekly,"milestones":milestones}));
    }
    Ok((result, sources, first_completion))
}

fn award<T: TimeZone>(
    db: &Connection,
    events: &[progress::Event],
    first_plan: Option<NaiveDate>,
    today: NaiveDate,
    now: i64,
    tz: &T,
) -> Result<Vec<Value>> {
    let tx = Transaction::new_unchecked(db, TransactionBehavior::Immediate)?;
    let mut eligible = Vec::new();
    for (id, family) in [
        ("first-task", "tasks"),
        ("first-focus", "focus"),
        ("first-topic", "topics"),
        ("first-skill", "skillMilestones"),
        ("first-book", "books"),
        ("first-hobby", "hobbyMilestones"),
        ("first-meditation", "meditation"),
        ("first-revision", "revisions"),
    ] {
        eligible.push((
            id,
            events
                .iter()
                .filter(|event| event.family == family && event.date <= today)
                .map(|event| event.date)
                .min(),
        ));
    }
    eligible.push(("first-plan", first_plan));
    let board = tx.query_row("SELECT min(created_at) FROM dream_boards", [], |row| {
        row.get::<_, Option<i64>>(0)
    })?;
    eligible.push((
        "first-board",
        board
            .map(|at| planner::workspace_day(tz, at))
            .transpose()?
            .filter(|date| *date <= today),
    ));
    for (id, date) in eligible {
        if let Some(date) = date {
            tx.execute(
                "INSERT INTO journey_achievements VALUES(?1,?2,?3) ON CONFLICT(id) DO NOTHING",
                params![id, date.to_string(), now],
            )?;
        }
    }
    let result = read(
        &tx,
        "SELECT json_object('id',id,'day',earned_on) FROM journey_achievements ORDER BY earned_on DESC,id",
    )?;
    tx.commit()?;
    Ok(result)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PrivateQuery {
    start: String,
    end: String,
    planner: bool,
    journal: bool,
    mood: bool,
}

pub fn private_entries<T: TimeZone>(
    db: &Connection,
    query: PrivateQuery,
    tz: &T,
    now: i64,
) -> Result<Value> {
    let start = planner::day(&query.start)?;
    let end = planner::day(&query.end)?;
    if start > end || end > planner::workspace_day(tz, now)? {
        return Err(error("Choose a valid private-content period."));
    }
    let mut entries = Vec::new();
    if query.planner {
        let mut rows=db.prepare("SELECT day,period,body FROM plan_reflections WHERE day BETWEEN ?1 AND ?2 ORDER BY day DESC")?;
        entries.extend(rows.query_map(params![query.start,query.end],|r|Ok(json!({"day":r.get::<_,String>(0)?,"kind":"Planner reflection","text":r.get::<_,String>(2)?})))?.collect::<rusqlite::Result<Vec<_>>>()?);
    }
    for (enabled, sql, kind) in [
        (
            query.journal,
            "SELECT created_at,body FROM comfort_journal",
            "Journal entry",
        ),
        (
            query.mood,
            "SELECT completed_at,trim(coalesce(mood_before,'') || ' → ' || coalesce(mood_after,'')) FROM meditation_sessions WHERE mood_before IS NOT NULL OR mood_after IS NOT NULL",
            "Meditation check-in",
        ),
        (
            query.mood,
            "SELECT created_at,mood FROM comfort_journal WHERE mood IS NOT NULL",
            "Little Star check-in",
        ),
    ] {
        if !enabled {
            continue;
        }
        let mut rows = db.prepare(sql)?;
        for entry in rows.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))? {
            let (at, text) = entry?;
            let date = planner::workspace_day(tz, at)?;
            if (start..=end).contains(&date) {
                entries.push(json!({"day":date.to_string(),"kind":kind,"text":text}));
            }
        }
    }
    entries.sort_by(|a, b| b["day"].as_str().cmp(&a["day"].as_str()));
    Ok(json!(entries))
}

pub fn snapshot<T: TimeZone>(db: &Connection, query: Query, tz: &T, now: i64) -> Result<Value> {
    let today = planner::workspace_day(tz, now)?;
    let (mut start, end) = range(&query, today)?;
    let events = progress::events(db, tz)?;
    if query.period == "all" {
        let open = db
            .query_row(
                "SELECT min(reopened_at) FROM journey_task_reopens",
                [],
                |row| row.get::<_, Option<i64>>(0),
            )?
            .map(|at| planner::workspace_day(tz, at))
            .transpose()?;
        let first = db.query_row("SELECT min(day) FROM (SELECT starts_on day FROM ritual_habits UNION ALL SELECT starts_on FROM monthly_plans UNION ALL SELECT completed_on FROM certificates UNION ALL SELECT earned_on FROM journey_achievements)",[],|row|row.get::<_,Option<String>>(0))?.as_deref().map(planner::day).transpose()?;
        start = events
            .iter()
            .map(|row| row.date)
            .chain(open)
            .chain(first)
            .min()
            .unwrap_or(today)
            .min(today);
    }
    let (plans, sources, first_plan) =
        plans(db, &events, start, end, today, query.goal.as_deref())?;
    let achievements = award(db, &events, first_plan, today, now, tz)?;
    let tasks = read(
        db,
        "SELECT json_object('id',id,'title',title,'category',category,'priority',priority,'completedAt',completed_at,'dueAt',due_at) FROM tasks ORDER BY due_at,id",
    )?;
    let focus = read(
        db,
        "SELECT json_object('id',id,'taskId',task_id,'subjectId',subject_id,'skillId',skill_id) FROM focus_sessions",
    )?;
    let courses = read(
        db,
        "SELECT json_object('id',id,'title',title,'archived',archived) FROM courses ORDER BY title,id",
    )?;
    let subjects = read(
        db,
        "SELECT json_object('id',s.id,'title',s.title,'courseId',s.course_id,'completed',coalesce(sum(t.completed),0),'total',count(t.id)) FROM subjects s LEFT JOIN topic_subjects v ON v.subject_id=s.id LEFT JOIN topics t ON t.id=v.topic_id GROUP BY s.id ORDER BY s.title,s.id",
    )?;
    let skills = read(
        db,
        "SELECT json_object('id',s.id,'title',s.title,'archived',s.archived,'completed',(SELECT count(*) FROM skill_milestones m WHERE m.skill_id=s.id AND m.completed=1),'total',(SELECT count(*) FROM skill_milestones m WHERE m.skill_id=s.id)) FROM skills s ORDER BY s.title,s.id",
    )?;
    let books = read(
        db,
        "SELECT json_object('id',id,'title',title,'currentPage',current_page,'totalPages',total_pages,'status',status,'goalPages',goal_pages) FROM ritual_books WHERE archived_at IS NULL ORDER BY title,id",
    )?;
    let hobbies = read(
        db,
        "SELECT json_object('id',id,'title',name) FROM ritual_hobbies ORDER BY name,id",
    )?;
    let habits = read(
        db,
        "SELECT json_object('id',id,'name',name,'startsOn',starts_on,'endsOn',ends_on,'weekdays',weekdays,'restDays',rest_days,'archivedAt',archived_at) FROM ritual_habits ORDER BY rank",
    )?;
    let logs = read(
        db,
        "SELECT json_object('habitId',habit_id,'day',day,'status',status,'movedTo',moved_to,'amount',amount) FROM ritual_habit_logs ORDER BY day DESC",
    )?;
    let task_map: HashMap<_, _> = tasks
        .iter()
        .filter_map(|row| row["id"].as_str().map(|id| (id, row)))
        .collect();
    let focus_map: HashMap<_, _> = focus
        .iter()
        .filter_map(|row| row["id"].as_str().map(|id| (id, row)))
        .collect();
    let subject_map: HashMap<_, _> = subjects
        .iter()
        .filter_map(|row| row["id"].as_str().map(|id| (id, row)))
        .collect();
    let select = |actual: &Value, wanted: &Option<String>| {
        wanted
            .as_deref()
            .is_none_or(|wanted| actual.as_str() == Some(wanted))
    };
    let subject_matches = |id: Option<&str>| {
        query
            .subject
            .as_deref()
            .is_none_or(|wanted| id == Some(wanted))
            && query.course.as_deref().is_none_or(|wanted| {
                id.and_then(|id| subject_map.get(id))
                    .and_then(|row| row["courseId"].as_str())
                    == Some(wanted)
            })
    };
    let metrics_events = events
        .iter()
        .filter(|event| match event.family.as_str() {
            "focus" => focus_map.get(event.key.as_str()).is_some_and(|row| {
                select(&row["taskId"], &query.task)
                    && subject_matches(row["subjectId"].as_str())
                    && select(&row["skillId"], &query.skill)
            }),
            "study" | "topics" | "chapters" | "revisions" => {
                subject_matches(event.owner.as_deref())
            }
            "practice" | "skillMilestones" => query
                .skill
                .as_deref()
                .is_none_or(|id| event.owner.as_deref() == Some(id)),
            _ => true,
        })
        .cloned()
        .collect::<Vec<_>>();
    let canonical: HashMap<_, _> = events
        .iter()
        .filter(|event| event.family == "focus")
        .map(|event| (event.key.as_str(), event))
        .collect();
    let combined = metrics_events
        .iter()
        .map(|event| {
            if matches!(
                event.family.as_str(),
                "study" | "practice" | "reading" | "hobby"
            ) {
                canonical
                    .get(event.key.as_str())
                    .copied()
                    .unwrap_or(event)
                    .clone()
            } else {
                event.clone()
            }
        })
        .collect::<Vec<_>>();
    let totals = METRICS
        .iter()
        .map(|metric| {
            (
                *metric,
                progress::automatic(
                    if metric.starts_with("activity") {
                        &combined
                    } else {
                        &metrics_events
                    },
                    metric,
                    None,
                    start,
                    end,
                ),
            )
        })
        .collect::<BTreeMap<_, _>>();
    let records = metrics_events
        .iter()
        .filter(|event| (start..=end).contains(&event.date))
        .collect::<Vec<_>>();
    let mut dates: BTreeMap<NaiveDate, Bucket> = BTreeMap::new();
    for event in &records {
        let bucket = dates.entry(event.date).or_default();
        match event.family.as_str() {
            "tasks" => bucket.tasks += 1,
            "focus" => bucket.focus_minutes += event.minutes,
            "study" => bucket.study_minutes += event.minutes,
            "practice" => bucket.practice_minutes += event.minutes,
            "meditation" => bucket.meditation_minutes += event.minutes,
            "reading" => {
                bucket.reading_minutes += event.minutes;
                bucket.pages += event.quantity;
            }
            "habits" => bucket.habits += 1,
            "hobby" => bucket.hobbies += 1,
            _ => {}
        }
    }
    let reopened = read(
        db,
        "SELECT json_object('at',reopened_at) FROM journey_task_reopens ORDER BY reopened_at",
    )?
    .iter()
    .filter(|row| {
        row["at"]
            .as_i64()
            .and_then(|at| planner::workspace_day(tz, at).ok())
            .is_some_and(|date| (start..=end).contains(&date))
    })
    .count();
    let complete_tasks = records
        .iter()
        .filter(|event| event.family == "tasks")
        .filter_map(|event| task_map.get(event.key.as_str()))
        .collect::<Vec<_>>();
    let deadlines = tasks
        .iter()
        .filter_map(|task| {
            let date = planner::workspace_day(tz, task["dueAt"].as_i64()?).ok()?;
            (date >= today && task["completedAt"].is_null())
                .then(|| json!({"title":task["title"],"day":date.to_string()}))
        })
        .take(30)
        .collect::<Vec<_>>();
    let names: HashMap<_, _> = tasks
        .iter()
        .chain(&subjects)
        .chain(&skills)
        .chain(&books)
        .chain(&hobbies)
        .chain(&habits)
        .filter_map(|row| {
            row["id"].as_str().map(|id| {
                (
                    id,
                    row["title"]
                        .as_str()
                        .or(row["name"].as_str())
                        .unwrap_or_default(),
                )
            })
        })
        .collect();
    let names_for = |id: Option<&str>| {
        id.and_then(|id| names.get(id).copied())
            .unwrap_or("Unlinked")
            .to_owned()
    };
    let breakdowns = json!({
        "taskCategories":groups(complete_tasks.iter().map(|row|{let key=label(row,"category");(if key.is_empty(){"Uncategorized".into()}else{key},1.0)})),
        "taskPriorities":groups(complete_tasks.iter().map(|row|(label(row,"priority"),1.0))),
        "studySubjects":groups(records.iter().filter(|row|row.family=="study").map(|row|(names_for(row.owner.as_deref()),row.minutes))),
        "skillPractice":groups(records.iter().filter(|row|row.family=="practice").map(|row|(names_for(row.owner.as_deref()),row.minutes))),
        "skillMilestones":groups(records.iter().filter(|row|row.family=="skillMilestones").map(|row|(names_for(row.owner.as_deref()),1.0))),
        "focusTasks":groups(records.iter().filter(|row|row.family=="focus").map(|row|(names_for(row.owner.as_deref()),row.minutes))),
        "focusSubjects":groups(records.iter().filter(|row|row.family=="focus").map(|row|(names_for(focus_map.get(row.key.as_str()).and_then(|meta|meta["subjectId"].as_str())),row.minutes))),
        "focusSkills":groups(records.iter().filter(|row|row.family=="focus").map(|row|(names_for(focus_map.get(row.key.as_str()).and_then(|meta|meta["skillId"].as_str())),row.minutes)))
    });
    let titled = read(
        db,
        "SELECT json_object('id',id,'title',title) FROM (SELECT id,title FROM topics UNION ALL SELECT id,title FROM chapters UNION ALL SELECT id,title FROM skill_milestones UNION ALL SELECT id,title FROM ritual_milestones UNION ALL SELECT id,title FROM plan_milestones)",
    )?;
    let titled: HashMap<_, _> = titled
        .iter()
        .filter_map(|row| Some((row["id"].as_str()?, row["title"].as_str()?)))
        .collect();
    let mut history=records.iter().map(|event|json!({"id":event.key,"family":event.family,"day":event.date.to_string(),"duration":event.minutes,"quantity":event.quantity,"title":titled.get(event.key.as_str()).copied().or_else(||event.owner.as_deref().and_then(|id|names.get(id).copied())),"ownerId":event.owner})).collect::<Vec<_>>();
    history.sort_by(|a, b| {
        b["day"]
            .as_str()
            .cmp(&a["day"].as_str())
            .then(a["family"].as_str().cmp(&b["family"].as_str()))
            .then(a["id"].as_str().cmp(&b["id"].as_str()))
    });
    let meditation_days = metrics_events
        .iter()
        .filter(|event| event.family == "meditation" && event.date <= today)
        .map(|event| event.date.to_string())
        .collect::<std::collections::BTreeSet<_>>();
    let exams=read(db,"SELECT json_object('id',id,'title',title,'day',exam_on,'subjectId',subject_id) FROM exams WHERE status<>'completed' ORDER BY exam_on,id")?.into_iter().filter(|row|subject_matches(row["subjectId"].as_str()) && row["day"].as_str().is_some_and(|date|date>=today.to_string().as_str())).take(30).collect::<Vec<_>>();
    let certificates=read(db,"SELECT json_object('id',id,'title',title,'day',completed_on,'skillId',skill_id) FROM certificates ORDER BY completed_on DESC,id")?.into_iter().filter(|row|select(&row["skillId"],&query.skill)&&row["day"].as_str().is_some_and(|date|date>=start.to_string().as_str()&&date<=end.to_string().as_str())).collect::<Vec<_>>();
    Ok(
        json!({"today":today.to_string(),"start":start.to_string(),"end":end.to_string(),"totals":totals,"dates":dates.iter().map(|(day,row)|(day.to_string(),row)).collect::<BTreeMap<_,_>>(),"reopened":reopened,"deadlines":deadlines,"exams":exams,"certificates":certificates,"courses":courses,"subjects":subjects,"skills":skills,"tasks":tasks.iter().map(|row|json!({"id":row["id"],"title":row["title"]})).collect::<Vec<_>>(),"books":books,"habits":habits,"logs":logs,"meditationDays":meditation_days,"history":history,"breakdowns":breakdowns,"plans":plans,"sources":sources,"achievements":achievements}),
    )
}

#[cfg(feature = "desktop")]
pub fn save_csv(window: &tauri::WebviewWindow, name: &str, csv: &str) -> Result<Option<String>> {
    use std::{
        fs::{self, OpenOptions},
        io::Write,
    };
    if name.len() > 100
        || !name.starts_with("ta-da-journey-")
        || !name.ends_with(".csv")
        || !name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.'))
        || csv.is_empty()
        || csv.len() > 20 * 1024 * 1024
        || csv.contains('\0')
    {
        return Err(error("Choose a valid CSV report up to 20 MiB."));
    }
    let Some(mut path) = rfd::FileDialog::new()
        .set_parent(window)
        .add_filter("CSV report", &["csv"])
        .set_file_name(name)
        .save_file()
    else {
        return Ok(None);
    };
    if path.extension().is_none() {
        path.set_extension("csv");
    }
    if !path.is_absolute()
        || !path
            .extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(|ext| ext.eq_ignore_ascii_case("csv"))
    {
        return Err(error(
            "Choose an absolute path ending in .csv in the Save dialog.",
        ));
    }
    let parent = path
        .parent()
        .ok_or(error("Choose an existing folder for this report."))?;
    let temp = parent.join(format!(".ta-da-{}.tmp", Uuid::new_v4()));
    if (|| -> std::io::Result<()> {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)?;
        file.write_all(csv.as_bytes())?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temp, &path)
    })()
    .is_err()
    {
        let _ = fs::remove_file(temp);
        return Err(error("Could not save the report to the selected location."));
    }
    Ok(path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned()))
}
