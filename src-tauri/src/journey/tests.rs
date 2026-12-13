use super::*;
use chrono::{FixedOffset, Utc};

fn open(path: &std::path::Path) -> Connection {
    crate::storage::open(path).unwrap()
}
fn instant() -> i64 {
    Utc.with_ymd_and_hms(2026, 12, 4, 20, 0, 0)
        .unwrap()
        .timestamp_millis()
}
fn query(period: &str) -> Query {
    Query {
        period: period.into(),
        start: None,
        end: None,
        task: None,
        course: None,
        subject: None,
        skill: None,
        goal: None,
    }
}
fn key() -> String {
    Uuid::new_v4().to_string()
}

#[test]
fn dates_and_reports_follow_workspace_calendar_and_current_task_state() {
    let db = open(std::path::Path::new(":memory:"));
    let completed = instant();
    let task = key();
    db.execute(
        "INSERT INTO tasks VALUES(?1,'A task','','Research','normal',NULL,?2,?2,?2)",
        params![task, completed],
    )
    .unwrap();
    let local = FixedOffset::east_opt(19_800).unwrap();
    let today = snapshot(&db, query("today"), &local, completed + 60_000).unwrap();
    assert_eq!(today["start"], "2026-12-05");
    assert_eq!(today["totals"]["tasks"].as_f64(), Some(1.0));
    assert_eq!(
        today["breakdowns"]["taskCategories"][0]["label"],
        "Research"
    );
    assert_eq!(
        snapshot(&db, query("yesterday"), &local, completed + 60_000).unwrap()["totals"]["tasks"]
            .as_f64(),
        Some(0.0)
    );
    db.execute(
        "UPDATE tasks SET completed_at=NULL,updated_at=?2 WHERE id=?1",
        params![task, completed + 60_000],
    )
    .unwrap();
    let reopened = snapshot(&db, query("today"), &local, completed + 60_000).unwrap();
    assert_eq!(reopened["totals"]["tasks"].as_f64(), Some(0.0));
    assert_eq!(reopened["reopened"], 1);
    assert_eq!(reopened["achievements"].as_array().unwrap().len(), 1);
    assert!(
        snapshot(
            &db,
            Query {
                period: "custom".into(),
                start: Some("2026-12-06".into()),
                end: Some("2026-12-06".into()),
                ..query("custom")
            },
            &local,
            completed + 60_000
        )
        .is_err()
    );
}

#[test]
fn focus_links_deduplicate_combined_activity_but_keep_reading_pages_and_filters() {
    let db = open(std::path::Path::new(":memory:"));
    let now = instant();
    let course = key();
    let subject = key();
    let skill = key();
    let focus = key();
    let book = key();
    db.execute(
        "INSERT INTO courses(id,title,description,period,archived) VALUES(?1,'Study','','',0)",
        [&course],
    )
    .unwrap();
    db.execute("INSERT INTO subjects(id,course_id,title,color,icon,weekly_minutes,difficulty,notes,resource) VALUES(?1,?2,'Algebra','lavender','',0,'normal','','')",params![subject,course]).unwrap();
    db.execute("INSERT INTO skills(id,title,category,description,goal,weekly_minutes,archived) VALUES(?1,'Drawing','','','',0,0)",[&skill]).unwrap();
    db.execute("INSERT INTO focus_sessions(id,duration_minutes,completed_at,subject_id,skill_id) VALUES(?1,25,?2,?3,?4)",params![focus,now,subject,skill]).unwrap();
    db.execute(
        "INSERT INTO study_sessions VALUES(?1,?2,NULL,?3,?4,'')",
        params![key(), subject, now - 600_000, now],
    )
    .unwrap();
    db.execute(
        "INSERT INTO practice_sessions VALUES(?1,?2,?3,?4,'')",
        params![key(), skill, now - 300_000, now],
    )
    .unwrap();
    db.execute("INSERT INTO ritual_books VALUES(?1,'Book','','',100,12,'finished',NULL,'2026-12-04','',0,NULL,NULL,?2)",params![book,now]).unwrap();
    db.execute(
        "INSERT INTO ritual_sessions VALUES(?1,?2,NULL,'2026-12-04',25,12,'',?3,?4)",
        params![key(), book, focus, now],
    )
    .unwrap();
    db.execute(
        "INSERT INTO meditation_sessions VALUES(?1,5,?2,?3,'calm','bright')",
        params![key(), now - 300_000, now],
    )
    .unwrap();
    let data = snapshot(&db, query("today"), &Utc, now).unwrap();
    for (metric, value) in [
        ("focusMinutes", 25.),
        ("studyMinutes", 35.),
        ("practiceMinutes", 30.),
        ("activityMinutes", 45.),
        ("activitySessions", 4.),
        ("pages", 12.),
        ("meditationDays", 1.),
        ("books", 1.),
    ] {
        assert_eq!(data["totals"][metric].as_f64(), Some(value), "{metric}");
    }
    assert!(!data.to_string().contains("bright"));
    let missing = snapshot(
        &db,
        Query {
            subject: Some(key()),
            ..query("today")
        },
        &Utc,
        now,
    )
    .unwrap();
    assert_eq!(missing["totals"]["studyMinutes"].as_f64(), Some(0.0));
    let distinct = private_entries(
        &db,
        PrivateQuery {
            start: "2026-12-04".into(),
            end: "2026-12-04".into(),
            planner: false,
            journal: false,
            mood: true,
        },
        &Utc,
        now,
    )
    .unwrap();
    assert!(distinct.to_string().contains("bright"));
}

#[test]
fn migration_eleven_preserves_source_records_and_unlocks_once_across_restart() {
    let path = std::env::temp_dir().join(format!("ta-da-journey-{}.sqlite3", key()));
    let old = Connection::open(&path).unwrap();
    for migration in [
        include_str!("../../migrations/001_foundation.sql"),
        include_str!("../../migrations/002_star_garden.sql"),
        include_str!("../../migrations/003_reminders.sql"),
        include_str!("../../migrations/004_learning.sql"),
        include_str!("../../migrations/005_focus_started_at.sql"),
        include_str!("../../migrations/006_moonlight_meditation.sql"),
        include_str!("../../migrations/007_little_star.sql"),
        include_str!("../../migrations/008_dreamscape.sql"),
        include_str!("../../migrations/009_tiny_rituals.sql"),
        include_str!("../../migrations/010_monthly_plans.sql"),
    ] {
        old.execute_batch(migration).unwrap();
    }
    old.pragma_update(None, "user_version", 10).unwrap();
    let now = instant();
    let plan = key();
    let goal = key();
    let entry = key();
    old.execute("INSERT INTO monthly_plans VALUES(?1,'Studio','','2026-12-01','2026-12-04','mint','moon',1,'active',?2)",params![plan,now]).unwrap();
    old.execute("INSERT INTO plan_goals VALUES(?1,?2,'Sketch','','','normal','2026-12-01','2026-12-04',2,'pages','manual',NULL,NULL)",params![goal,plan]).unwrap();
    old.execute(
        "INSERT INTO plan_progress VALUES(?1,?2,'2026-12-04',2,'Private manual notes',?3)",
        params![entry, goal, now],
    )
    .unwrap();
    old.execute(
        "INSERT INTO plan_reflections VALUES(?1,'2026-12-04','day','PRIVATE REFLECTION',?2)",
        params![plan, now],
    )
    .unwrap();
    drop(old);
    let db = open(&path);
    assert_eq!(
        db.pragma_query_value(None, "user_version", |row| row.get::<_, u32>(0))
            .unwrap(),
        crate::storage::MAIN_VERSION as u32
    );
    let stats = snapshot(
        &db,
        Query {
            goal: Some(goal),
            ..query("week")
        },
        &Utc,
        now,
    )
    .unwrap();
    assert_eq!(stats["plans"][0]["goals"][0]["value"].as_f64(), Some(2.0));
    assert_eq!(stats["sources"][0]["id"], entry);
    assert!(stats["plans"][0]["done"].as_bool().unwrap());
    assert!(!stats.to_string().contains("PRIVATE REFLECTION"));
    assert!(!stats.to_string().contains("Private manual notes"));
    assert_eq!(stats["achievements"].as_array().unwrap().len(), 1);
    drop(db);
    let db = open(&path);
    let again = snapshot(&db, query("today"), &Utc, now).unwrap();
    assert_eq!(again["achievements"], stats["achievements"]);
    let private = private_entries(
        &db,
        PrivateQuery {
            start: "2026-12-04".into(),
            end: "2026-12-04".into(),
            planner: false,
            journal: false,
            mood: false,
        },
        &Utc,
        now,
    )
    .unwrap();
    assert!(private.as_array().unwrap().is_empty());
    drop(db);
    std::fs::remove_file(path).unwrap();
}
