use super::*;
use serde_json::json;
fn setup() -> (tempfile::TempDir, Connection) {
    let temp = tempfile::tempdir().unwrap();
    let key = crate::database_protection::KeySource::Server(std::sync::Arc::new(
        crate::protection::Secret::new("c".repeat(64)),
    ));
    let db =
        crate::database_protection::connect(&temp.path().join("synthetic.sqlite3"), &key, false)
            .unwrap();
    (temp, db)
}
fn act(db: &Connection, domain: &str, selected: Option<String>, action: Value) -> Value {
    let rev = read(db, domain, selected.clone()).unwrap()["revision"]
        .as_str()
        .unwrap()
        .to_owned();
    update(
        db,
        domain,
        selected,
        action,
        rev,
        uuid::Uuid::new_v4().to_string(),
    )
    .unwrap()
}
fn habit(db: &Connection) -> Value {
    act(
        db,
        "rituals",
        None,
        json!({"type":"saveHabit","id":null,"input":{"name":"Synthetic habit","description":"","category":"Reading","icon":"","color":"lavender","startsOn":"2020-01-01","endsOn":null,"weekdays":127,"restDays":0,"target":10,"unit":"pages"}}),
    )
}

#[test]
fn habits_schedule_partial_undo_rest_pause_and_duplicate_completion() {
    let (_temp, db) = setup();
    let data = habit(&db);
    let id = data["selected"].clone();
    let day = data["today"].clone();
    let action = json!({"type":"logHabit","id":id,"day":day,"status":"complete","amount":10,"movedTo":null,"meditationId":null});
    let rev = data["revision"].as_str().unwrap().to_owned();
    let request = uuid::Uuid::new_v4().to_string();
    update(
        &db,
        "rituals",
        None,
        action.clone(),
        rev.clone(),
        request.clone(),
    )
    .unwrap();
    assert!(
        update(
            &db,
            "rituals",
            None,
            action.clone(),
            rev.clone(),
            uuid::Uuid::new_v4().to_string()
        )
        .is_err()
    );
    let replay = update(&db, "rituals", None, action.clone(), rev, request).unwrap();
    assert_eq!(replay["logs"].as_array().unwrap().len(), 1);
    let same = act(&db, "rituals", None, action);
    assert_eq!(same["logs"].as_array().unwrap().len(), 1);
    let partial = act(
        &db,
        "rituals",
        None,
        json!({"type":"logHabit","id":id,"day":day,"status":"partial","amount":4}),
    );
    assert_eq!(partial["logs"][0]["status"], "partial");
    let undo = act(
        &db,
        "rituals",
        None,
        json!({"type":"logHabit","id":id,"day":day,"status":null}),
    );
    assert!(undo["logs"].as_array().unwrap().is_empty());
    let rest = act(
        &db,
        "rituals",
        None,
        json!({"type":"logHabit","id":id,"day":day,"status":"rest"}),
    );
    assert_eq!(rest["logs"][0]["status"], "rest");
    for paused in [true, false] {
        let value = act(
            &db,
            "rituals",
            None,
            json!({"type":"archive","kind":"habit","id":id,"archived":paused}),
        );
        assert_eq!(value["habits"][0]["archivedAt"].is_null(), !paused);
    }
    let reminder = act(
        &db,
        "rituals",
        None,
        json!({"type":"saveReminder","kind":"habit","id":id,"input":{"enabled":true,"weekdays":127,"startMinute":600,"endMinute":600,"intervalMinutes":0,"logCompletion":false}}),
    );
    assert_eq!(reminder["reminders"].as_array().unwrap().len(), 1);
    let deleted = act(
        &db,
        "rituals",
        None,
        json!({"type":"delete","kind":"habit","id":id}),
    );
    assert!(deleted["habits"].as_array().unwrap().is_empty());
}

#[test]
fn reading_hobby_receipts_and_private_notes_are_preserved_without_transmission() {
    let (temp, db) = setup();
    let data = act(
        &db,
        "rituals",
        None,
        json!({"type":"saveBook","id":null,"input":{"title":"Synthetic book","author":"Author","genre":"","totalPages":100,"currentPage":20,"status":"reading","startsOn":null,"finishedOn":null,"notes":"","favorite":false,"goalPages":10}}),
    );
    let book = data["selected"].as_str().unwrap().to_owned();
    let day = data["today"].clone();
    db.execute(
        "UPDATE ritual_books SET notes='Synthetic private reading note' WHERE id=?1",
        [&book],
    )
    .unwrap();
    let readback = read(&db, "rituals", None).unwrap();
    assert_eq!(readback["books"][0]["notes"], "");
    let mut input = readback["books"][0].clone();
    for key in ["id", "archivedAt", "imageId"] {
        input.as_object_mut().unwrap().remove(key);
    }
    input["currentPage"] = 5.into();
    act(
        &db,
        "rituals",
        None,
        json!({"type":"saveBook","id":book,"input":input}),
    );
    assert_eq!(
        db.query_row("SELECT notes FROM ritual_books WHERE id=?1", [&book], |r| r
            .get::<_, String>(0))
            .unwrap(),
        "Synthetic private reading note"
    );
    let data = act(
        &db,
        "rituals",
        None,
        json!({"type":"saveHobby","id":null,"input":{"name":"Painting","description":"","icon":"","goals":"Practice","notes":"","weekdays":127}}),
    );
    let hobby = data["selected"].clone();
    for (kind, owner, pages) in [("book", json!(book), 3), ("hobby", hobby, 0)] {
        let rev = read(&db, "rituals", None).unwrap()["revision"]
            .as_str()
            .unwrap()
            .to_owned();
        let request = uuid::Uuid::new_v4().to_string();
        let action = json!({"type":"logSession","kind":kind,"ownerId":owner,"id":uuid::Uuid::new_v4().to_string(),"day":day,"minutes":15,"pages":pages,"notes":"","focusId":null});
        update(
            &db,
            "rituals",
            None,
            action.clone(),
            rev.clone(),
            request.clone(),
        )
        .unwrap();
        update(&db, "rituals", None, action, rev, request).unwrap();
    }
    let data = read(&db, "rituals", None).unwrap();
    assert_eq!(data["sessions"].as_array().unwrap().len(), 2);
    assert_eq!(data["books"][0]["currentPage"], 8);
    assert!(!data.to_string().contains("Synthetic private reading note"));
    assert_ne!(
        &std::fs::read(temp.path().join("synthetic.sqlite3")).unwrap()[..16],
        b"SQLite format 3\0"
    );
}

#[test]
fn planner_goals_milestones_activity_conflicts_and_private_reflections() {
    let (_temp, db) = setup();
    let day = read(&db, "planner", None).unwrap()["today"].clone();
    let data = act(
        &db,
        "planner",
        None,
        json!({"type":"savePlan","id":null,"template":"coding","input":{"title":"Synthetic plan","description":"","startsOn":day,"endsOn":day,"color":"lavender","cover":"moon","rewards":true}}),
    );
    let plan = data["detail"]["id"].as_str().unwrap().to_owned();
    let goal = data["detail"]["goals"][0]["id"].clone();
    let milestone = data["detail"]["milestones"][0]["id"].clone();
    let rev = data["revision"].as_str().unwrap().to_owned();
    let action = json!({"type":"completeMilestone","id":milestone,"completed":true});
    let request = uuid::Uuid::new_v4().to_string();
    update(
        &db,
        "planner",
        Some(plan.clone()),
        action.clone(),
        rev.clone(),
        request.clone(),
    )
    .unwrap();
    update(
        &db,
        "planner",
        Some(plan.clone()),
        action.clone(),
        rev.clone(),
        request,
    )
    .unwrap();
    assert!(
        update(
            &db,
            "planner",
            Some(plan.clone()),
            action,
            rev,
            uuid::Uuid::new_v4().to_string()
        )
        .is_err()
    );
    act(
        &db,
        "planner",
        Some(plan.clone()),
        json!({"type":"completeGoal","id":goal,"completed":true}),
    );
    let data = act(
        &db,
        "planner",
        Some(plan.clone()),
        json!({"type":"completeGoal","id":goal,"completed":false}),
    );
    assert!(data["detail"]["goals"][0]["completedAt"].is_null());
    let data = act(
        &db,
        "planner",
        Some(plan.clone()),
        json!({"type":"saveActivity","planId":plan,"id":null,"input":{"title":"Ordinary activity","kind":"study","notes":"","day":day,"minute":null,"priority":"normal","goalId":goal,"taskId":null}}),
    );
    let activity = data["detail"]["activities"][0]["id"].clone();
    act(
        &db,
        "planner",
        Some(plan.clone()),
        json!({"type":"completeActivity","id":activity,"completed":true}),
    );
    act(
        &db,
        "planner",
        Some(plan.clone()),
        json!({"type":"saveDay","planId":plan,"day":day,"rest":true,"notes":""}),
    );
    db.execute("INSERT INTO plan_reflections(plan_id,day,period,body,updated_at) VALUES(?1,?2,'day','Synthetic private reflection',0)",rusqlite::params![plan,day.as_str()]).unwrap();
    let visible = read(&db, "planner", Some(plan.clone())).unwrap();
    assert!(
        visible["detail"]["reflections"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    assert!(!visible.to_string().contains("Synthetic private reflection"));
    let deleted = act(
        &db,
        "planner",
        Some(plan.clone()),
        json!({"type":"deletePlan","id":plan}),
    );
    assert!(deleted["plans"].as_array().unwrap().is_empty());
}

#[test]
fn rejects_private_media_receipt_reuse_and_rolls_back_interrupted_writes() {
    let (_temp, db) = setup();
    let data = habit(&db);
    assert!(validate(
        "rituals",
        &json!({"type":"saveImage","kind":"book","id":uuid::Uuid::new_v4().to_string(),"name":"cover.png","payload":"AA=="})
    )
    .is_ok());
    for (domain, action) in [
        (
            "rituals",
            json!({"type":"saveImage","kind":"hobby","id":uuid::Uuid::new_v4().to_string(),"name":"private.png","payload":"AA=="}),
        ),
        (
            "planner",
            json!({"type":"saveReflection","planId":uuid::Uuid::new_v4().to_string(),"day":data["today"],"period":"day","body":""}),
        ),
    ] {
        assert!(validate(domain, &action).is_err());
    }
    assert!(contains_private_text(&json!({"input":{"notes":"private"}})));
    db.execute_batch("CREATE TEMP TRIGGER interrupt_daily BEFORE INSERT ON academic_requests BEGIN SELECT RAISE(ABORT,'synthetic interruption'); END;").unwrap();
    let action = json!({"type":"archive","kind":"habit","id":data["selected"],"archived":true});
    assert!(
        update(
            &db,
            "rituals",
            None,
            action,
            data["revision"].as_str().unwrap().into(),
            uuid::Uuid::new_v4().to_string()
        )
        .is_err()
    );
    assert!(read(&db, "rituals", None).unwrap()["habits"][0]["archivedAt"].is_null());
}

#[test]
fn connected_reading_shelf_covers_persist_but_hobby_images_remain_private() {
    use base64::Engine;
    let (_temp, db) = setup();
    let data = act(
        &db,
        "rituals",
        None,
        json!({"type":"saveBook","id":null,"input":{"title":"Synthetic cover book","author":"","genre":"","totalPages":null,"currentPage":0,"status":"want","startsOn":null,"finishedOn":null,"notes":"","favorite":false,"goalPages":null}}),
    );
    let book_id = data["selected"].as_str().unwrap().to_owned();
    let mut image = std::io::Cursor::new(Vec::new());
    image::DynamicImage::new_rgba8(12, 8)
        .write_to(&mut image, image::ImageFormat::Png)
        .unwrap();
    let payload = base64::engine::general_purpose::STANDARD.encode(image.into_inner());
    let revision = read(&db, "rituals", None).unwrap()["revision"]
        .as_str()
        .unwrap()
        .to_owned();
    let saved = update(
        &db,
        "rituals",
        None,
        json!({"type":"saveImage","kind":"book","id":book_id,"name":"cover.png","payload":payload}),
        revision,
        uuid::Uuid::new_v4().to_string(),
    )
    .unwrap();
    let image_id = saved["books"][0]["imageId"].as_str().unwrap();
    assert!(
        !crate::rituals::connected_book_image(&db, image_id)
            .unwrap()
            .is_empty()
    );
    assert!(validate(
        "rituals",
        &json!({"type":"saveImage","kind":"hobby","id":uuid::Uuid::new_v4().to_string(),"name":"hobby.png","payload":"AA=="})
    )
    .is_err());

    let mut visible =
        json!({"books":[{"imageId":"book-cover"}],"hobbies":[{"imageId":"private-hobby"}]});
    redact(&mut visible);
    assert_eq!(visible["books"][0]["imageId"], "book-cover");
    assert!(visible["hobbies"][0]["imageId"].is_null());
}

#[test]
fn receipt_capacity_pauses_new_writes_without_evicting_replay_protection() {
    let (_temp, db) = setup();
    let rev = read(&db, "rituals", None).unwrap()["revision"]
        .as_str()
        .unwrap()
        .to_owned();
    let request = uuid::Uuid::new_v4().to_string();
    let action =
        serde_json::json!({"type":"logWater","id":uuid::Uuid::new_v4().to_string(),"undo":false});
    update(
        &db,
        "rituals",
        None,
        action.clone(),
        rev.clone(),
        request.clone(),
    )
    .unwrap();
    db.execute_batch("WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<99999) INSERT INTO academic_requests SELECT 'synthetic-'||x,'synthetic',0 FROM n;").unwrap();
    update(&db, "rituals", None, action, rev, request).unwrap();
    let current = read(&db, "rituals", None).unwrap()["revision"]
        .as_str()
        .unwrap()
        .to_owned();
    assert!(update(&db,"rituals",None,serde_json::json!({"type":"logWater","id":uuid::Uuid::new_v4().to_string(),"undo":false}),current,uuid::Uuid::new_v4().to_string()).is_err());
    assert_eq!(
        db.query_row("SELECT count(*) FROM ritual_water_logs", [], |r| r
            .get::<_, i64>(0))
            .unwrap(),
        1
    );
}
