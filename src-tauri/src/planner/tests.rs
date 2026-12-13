use super::*;

fn now() -> i64 {
    Utc.with_ymd_and_hms(2026, 12, 4, 12, 0, 0)
        .unwrap()
        .timestamp_millis()
}
fn act(db: &Connection, id: Option<&str>, action: Value) -> Result<Value> {
    update(
        db,
        id.map(str::to_owned),
        Some(serde_json::from_value(action).unwrap()),
        &Utc,
        now(),
    )
}
fn id(value: &Value) -> String {
    value.as_str().unwrap().to_owned()
}

#[test]
fn upgrades_an_existing_version_nine_workspace_and_reopens_reflections() {
    let path = std::env::temp_dir().join(format!("ta-da-plan-{}.sqlite3", uuid()));
    let old = Connection::open(&path).unwrap();
    for script in [
        include_str!("../../migrations/001_foundation.sql"),
        include_str!("../../migrations/002_star_garden.sql"),
        include_str!("../../migrations/003_reminders.sql"),
        include_str!("../../migrations/004_learning.sql"),
        include_str!("../../migrations/005_focus_started_at.sql"),
        include_str!("../../migrations/006_moonlight_meditation.sql"),
        include_str!("../../migrations/007_little_star.sql"),
        include_str!("../../migrations/008_dreamscape.sql"),
        include_str!("../../migrations/009_tiny_rituals.sql"),
    ] {
        old.execute_batch(script).unwrap();
    }
    old.pragma_update(None, "user_version", 9).unwrap();
    old.execute(
        "UPDATE preferences SET display_name='Saved name' WHERE id=1",
        [],
    )
    .unwrap();
    old.execute("INSERT INTO ritual_books VALUES(?1,'Book from stage two','','',100,23,'reading',NULL,NULL,'',0,NULL,NULL,?2)",params![uuid(),now()]).unwrap();
    drop(old);
    let db = crate::storage::open(&path).unwrap();
    let version = db
        .pragma_query_value(None, "user_version", |r| r.get::<_, u32>(0))
        .unwrap();
    assert_eq!(version, crate::storage::MAIN_VERSION as u32);
    assert_eq!(
        db.query_row("SELECT current_page FROM ritual_books", [], |r| r
            .get::<_, u32>(0))
            .unwrap(),
        23
    );
    assert_eq!(
        db.query_row("SELECT display_name FROM preferences", [], |r| r
            .get::<_, String>(0))
            .unwrap(),
        "Saved name"
    );
    let created=act(&db,None,json!({"type":"savePlan","input":{"title":"Next steps","description":"","startsOn":"2026-12-04","endsOn":"2026-12-10","color":"gold","cover":"ribbon","rewards":false}})).unwrap();
    let plan = id(&created["detail"]["id"]);
    act(&db,Some(&plan),json!({"type":"saveReflection","planId":plan,"day":"2026-12-04","period":"day","body":"For later"})).unwrap();
    drop(db);
    let db = crate::storage::open(&path).unwrap();
    assert_eq!(
        update(&db, Some(plan), None, &Utc, now()).unwrap()["detail"]["reflections"][0]["body"],
        "For later"
    );
    drop(db);
    std::fs::remove_file(path).unwrap();
}

#[test]
fn plans_dates_milestones_copy_and_manual_records() {
    let db = crate::storage::open(std::path::Path::new(":memory:")).unwrap();
    let input = json!({"title":"Winter notes","description":"","startsOn":"2026-12-01","endsOn":"2026-12-17","color":"mint","cover":"garden","rewards":true});
    let created = act(
        &db,
        None,
        json!({"type":"savePlan","input":input,"template":"coding"}),
    )
    .unwrap();
    let plan = id(&created["detail"]["id"]);
    let goal = id(&created["detail"]["goals"][0]["id"]);
    assert_eq!(created["plans"][0]["dayCount"], 17);
    let progress = json!({"type":"saveProgress","goalId":goal,"id":uuid(),"day":"2026-12-02","amount":2,"notes":""});
    act(&db, Some(&plan), progress.clone()).unwrap();
    let value = act(&db, Some(&plan), progress).unwrap();
    assert_eq!(value["detail"]["goals"][0]["value"].as_f64(), Some(2.0));
    let milestone = id(&created["detail"]["milestones"][0]["id"]);
    assert!(
        act(
            &db,
            Some(&plan),
            json!({"type":"completeMilestone","id":milestone,"completed":true})
        )
        .unwrap()["detail"]["milestones"][0]["completedAt"]
            .is_number()
    );
    let rest = act(
        &db,
        Some(&plan),
        json!({"type":"saveDay","planId":plan,"day":"2026-12-06","rest":true,"notes":""}),
    )
    .unwrap();
    assert_eq!(rest["detail"]["days"][0]["rest"], true);
    let reminder = act(
        &db,
        Some(&plan),
        json!({"type":"saveReminder","planId":plan,"kind":"daily","enabled":true,"minute":900}),
    )
    .unwrap();
    assert!(reminder["detail"]["reminders"][0]["nextAt"].is_number());
    let paused = act(
        &db,
        Some(&plan),
        json!({"type":"setStatus","id":plan,"status":"paused"}),
    )
    .unwrap();
    assert!(paused["detail"]["reminders"][0]["nextAt"].is_null());
    let copy = act(
        &db,
        Some(&plan),
        json!({"type":"duplicate","id":plan,"startsOn":"2027-01-02","title":"New month"}),
    )
    .unwrap();
    assert_eq!(copy["detail"]["goals"][0]["startsOn"], "2027-01-02");
    assert_eq!(copy["detail"]["goals"][0]["value"].as_f64(), Some(0.0));
    assert_eq!(copy["detail"]["days"][0]["rest"], true);
    let archived = act(
        &db,
        Some(&plan),
        json!({"type":"setStatus","id":plan,"status":"archived"}),
    )
    .unwrap();
    assert!(
        archived["plans"]
            .as_array()
            .unwrap()
            .iter()
            .any(|row| row["id"] == plan && row["status"] == "archived")
    );
    assert_eq!(
        act(&db, Some(&plan), json!({"type":"deletePlan","id":plan})).unwrap()["plans"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
}

#[test]
fn accepts_each_stage_seven_e_cover_style_and_rejects_unknown_styles() {
    let db = crate::storage::open(std::path::Path::new(":memory:")).unwrap();
    for cover in [
        "celestialNight",
        "lavenderJournal",
        "botanicalGarden",
        "peachDaydream",
        "minimalCream",
    ] {
        let created = act(
            &db,
            None,
            json!({
                "type":"savePlan",
                "input":{
                    "title":format!("{cover} plan"),
                    "description":"",
                    "startsOn":"2026-12-04",
                    "endsOn":"2026-12-10",
                    "color":"lavender",
                    "cover":cover,
                    "rewards":true
                }
            }),
        )
        .unwrap();
        let plan_id = id(&created["detail"]["id"]);
        let saved_cover = db
            .query_row(
                "SELECT cover FROM monthly_plans WHERE id=?1",
                [plan_id],
                |row| row.get::<_, String>(0),
            )
            .unwrap();
        assert_eq!(saved_cover, cover);
    }
    let rejected = act(
        &db,
        None,
        json!({
            "type":"savePlan",
            "input":{
                "title":"Unknown cover",
                "description":"",
                "startsOn":"2026-12-04",
                "endsOn":"2026-12-10",
                "color":"lavender",
                "cover":"unknown",
                "rewards":true
            }
        }),
    );
    assert!(rejected.is_err());
}

#[test]
fn persisted_activity_dates_and_source_ids_drive_progress() {
    let db = crate::storage::open(std::path::Path::new(":memory:")).unwrap();
    let focus = uuid();
    let book = uuid();
    let habit = uuid();
    let task = uuid();
    db.execute(
        "INSERT INTO tasks VALUES(?1,'Notes','','','normal',NULL,?2,?2,?2)",
        params![task, now()],
    )
    .unwrap();
    db.execute(
        "INSERT INTO focus_sessions(id,duration_minutes,completed_at,task_id) VALUES(?1,25,?2,?3)",
        params![focus, now(), task],
    )
    .unwrap();
    db.execute("INSERT INTO ritual_books VALUES(?1,'Moon','','',100,12,'reading',NULL,NULL,'',0,NULL,NULL,?2)",params![book,now()]).unwrap();
    db.execute(
        "INSERT INTO ritual_sessions VALUES(?1,?2,NULL,'2026-12-04',25,12,'',?3,?4)",
        params![uuid(), book, focus, now()],
    )
    .unwrap();
    db.execute("INSERT INTO ritual_habits VALUES(?1,'Quiet time','','','','lavender','2026-12-01',NULL,127,0,NULL,'',1,NULL,?2)",params![habit,now()]).unwrap();
    db.execute(
        "INSERT INTO ritual_habit_logs VALUES(?1,'2026-12-02','complete',NULL,NULL,NULL,?2)",
        params![habit, now()],
    )
    .unwrap();
    for _ in 0..2 {
        db.execute("INSERT INTO meditation_sessions(id,duration_minutes,started_at,completed_at) VALUES(?1,5,?2,?3)",params![uuid(),now()-300_000,now()]).unwrap();
    }
    let events = progress::events(&db, &Utc).unwrap();
    let first = day("2026-12-01").unwrap();
    let fourth = day("2026-12-04").unwrap();
    assert_eq!(
        progress::automatic(&events, "activitySessions", None, first, fourth),
        3.0
    );
    assert_eq!(
        progress::automatic(&events, "activityMinutes", None, first, fourth),
        35.0
    );
    assert_eq!(
        progress::automatic(&events, "pages", Some(&book), first, fourth),
        12.0
    );
    assert_eq!(
        progress::automatic(&events, "habitCompletions", Some(&habit), first, fourth),
        1.0
    );
    assert_eq!(
        progress::automatic(&events, "habitCompletions", Some(&habit), fourth, fourth),
        0.0
    );
    assert_eq!(
        progress::automatic(&events, "meditationDays", None, first, fourth),
        1.0
    );
    assert_eq!(
        progress::automatic(&events, "tasks", Some(&task), first, fourth),
        1.0
    );
    db.execute("UPDATE tasks SET completed_at=NULL WHERE id=?1", [&task])
        .unwrap();
    assert_eq!(
        progress::automatic(
            &progress::events(&db, &Utc).unwrap(),
            "tasks",
            Some(&task),
            first,
            fourth
        ),
        0.0
    );
    db.execute("DELETE FROM tasks WHERE id=?1", [&task])
        .unwrap();
    assert_eq!(
        progress::automatic(
            &progress::events(&db, &Utc).unwrap(),
            "tasks",
            Some(&task),
            first,
            fourth
        ),
        0.0
    );
}
