use super::*;
use chrono::Utc;

fn database() -> Connection {
    crate::storage::open(std::path::Path::new(":memory:")).unwrap()
}

fn instant() -> i64 {
    Utc.with_ymd_and_hms(2026, 12, 4, 8, 0, 0)
        .unwrap()
        .timestamp_millis()
}

fn execute(db: &Connection, action: Value) -> Result<Snapshot> {
    update(
        db,
        Some(serde_json::from_value(action).unwrap()),
        &Utc,
        instant(),
    )
}

fn habit(db: &Connection) -> String {
    execute(db,json!({"type":"saveHabit","input":{
        "name":"Practice words","description":"","category":"Language","icon":"📚","color":"lavender",
        "startsOn":"2026-12-01","weekdays":31,"restDays":2,"target":null,"unit":""}})).unwrap().selected.unwrap()
}

#[test]
fn habitat_crud_schedule_rest_and_idempotent_logging() {
    let db = database();
    assert_eq!(
        db.pragma_query_value(None, "user_version", |row| row.get::<_, u32>(0))
            .unwrap(),
        crate::storage::MAIN_VERSION as u32
    );
    let id = habit(&db);
    let log = |day, status| json!({"type":"logHabit","id":id,"day":day,"status":status});
    assert!(execute(&db, log("2026-12-01", Some("complete"))).is_err());
    assert!(execute(&db, log("2026-12-05", Some("complete"))).is_err());
    let done = log("2026-12-04", Some("complete"));
    execute(&db, done.clone()).unwrap();
    assert_eq!(execute(&db, done).unwrap().logs.len(), 1);
    db.execute(
        "UPDATE ritual_habits SET starts_on='2026-12-05' WHERE id=?1",
        [&id],
    )
    .unwrap();
    let corrected = execute(&db, log("2026-12-04", Some("partial"))).unwrap();
    assert_eq!(corrected.logs[0]["status"], "partial");
    assert!(
        execute(&db, log("2026-12-04", None::<&str>))
            .unwrap()
            .logs
            .is_empty()
    );
    let rest = execute(&db, log("2026-12-07", Some("rest"))).unwrap();
    assert_eq!(rest.logs[0]["status"], "rest");
    let archived = execute(
        &db,
        json!({"type":"archive","kind":"habit","id":id,"archived":true}),
    )
    .unwrap();
    assert!(archived.habits[0]["archivedAt"].is_number());
    let empty = execute(&db, json!({"type":"delete","kind":"habit","id":id})).unwrap();
    assert!(empty.habits.is_empty() && empty.logs.is_empty());
}

#[test]
fn completed_activity_sources_can_only_be_attributed_once() {
    let db = database();
    let first = habit(&db);
    let second = habit(&db);
    let meditation = uuid();
    db.execute("INSERT INTO meditation_sessions(id,duration_minutes,started_at,completed_at) VALUES(?1,5,?2,?3)",params![meditation,instant()-300_000,instant()]).unwrap();
    let complete = |id| json!({"type":"logHabit","id":id,"day":"2026-12-04","status":"complete","meditationId":meditation});
    assert_eq!(execute(&db, complete(first)).unwrap().logs.len(), 1);
    assert!(execute(&db, complete(second)).is_err());
    let hobby=execute(&db,json!({"type":"saveHobby","input":{"name":"Drawing","description":"","icon":"","goals":"","notes":"","weekdays":0}})).unwrap().selected.unwrap();
    let focus = uuid();
    db.execute("INSERT INTO focus_sessions(id,duration_minutes,started_at,completed_at) VALUES(?1,25,?2,?3)",params![focus,instant()-1_500_000,instant()]).unwrap();
    let practice = |id| json!({"type":"logSession","kind":"hobby","ownerId":hobby,"id":id,"day":"2026-12-04","minutes":0,"pages":0,"notes":"","focusId":focus});
    assert_eq!(
        execute(&db, practice(uuid())).unwrap().sessions[0]["minutes"],
        25
    );
    assert!(execute(&db, practice(uuid())).is_err());
}

#[test]
fn linked_and_water_schedules_share_the_reminder_engine() {
    let db = database();
    let id = habit(&db);
    let habit_reminder = execute(
        &db,
        json!({"type":"saveReminder","kind":"habit","id":id,"input":{
        "enabled":true,"weekdays":127,"startMinute":600,"endMinute":600,"intervalMinutes":0}}),
    )
    .unwrap();
    assert_eq!(
        habit_reminder.reminders[0]["nextAt"],
        instant() + 120 * 60000
    );
    let water = |enabled| {
        json!({"type":"saveReminder","kind":"water","input":{
        "enabled":enabled,"weekdays":31,"startMinute":570,"endMinute":691,"intervalMinutes":60}})
    };
    execute(&db, water(true)).unwrap();
    assert_eq!(
        db.query_row(
            "SELECT count(*) FROM reminders WHERE kind='water' AND next_at IS NOT NULL",
            [],
            |r| r.get::<_, u32>(0)
        )
        .unwrap(),
        3
    );
    execute(&db, water(false)).unwrap();
    assert_eq!(
        db.query_row(
            "SELECT count(*) FROM reminders WHERE kind='water' AND next_at IS NOT NULL",
            [],
            |r| r.get::<_, u32>(0)
        )
        .unwrap(),
        0
    );
    execute(&db, water(true)).unwrap();
    assert_eq!(
        db.query_row(
            "SELECT count(*) FROM reminders WHERE kind='water'",
            [],
            |r| r.get::<_, u32>(0)
        )
        .unwrap(),
        3
    );
}

#[test]
fn completed_water_occurrences_are_logged_once_when_opted_in() {
    let db = database();
    execute(&db,json!({"type":"saveReminder","kind":"water","input":{
        "enabled":true,"weekdays":31,"startMinute":570,"endMinute":691,"intervalMinutes":60,"logCompletion":true}})).unwrap();
    let at = instant() + 90 * 60_000;
    let due = crate::reminders::reconcile(&db, &Utc, at).unwrap();
    let reminder = &due.deliveries[0];
    for _ in 0..2 {
        crate::reminders::respond(
            &db,
            &reminder.id,
            crate::reminders::Response::Complete,
            Some(reminder.attempt),
            at,
        )
        .unwrap();
    }
    assert_eq!(update(&db, None, &Utc, at).unwrap().water_logs.len(), 1);
}

#[test]
fn reading_and_practice_persist_with_sanitized_private_cover() {
    use base64::{Engine, engine::general_purpose::STANDARD};
    let path = std::env::temp_dir().join(format!("rituals-{}.sqlite3", uuid()));
    let db = crate::storage::open(&path).unwrap();
    let book=execute(&db,json!({"type":"saveBook","input":{
        "title":"Night skies","author":"","genre":"","totalPages":72,"currentPage":20,"status":"want","notes":"","favorite":false}})).unwrap().selected.unwrap();
    let reading = json!({"type":"logSession","kind":"book","ownerId":book,"id":uuid(),"day":"2026-12-04","minutes":15,"pages":12,"notes":""});
    execute(&db, reading.clone()).unwrap();
    assert_eq!(execute(&db, reading).unwrap().books[0]["currentPage"], 32);
    let mut png = std::io::Cursor::new(Vec::new());
    image::DynamicImage::new_rgb8(15, 12)
        .write_to(&mut png, image::ImageFormat::Png)
        .unwrap();
    execute(&db,json!({"type":"saveImage","kind":"book","id":book,"name":"cover.png","payload":STANDARD.encode(png.into_inner())})).unwrap();
    let hobby=execute(&db,json!({"type":"saveHobby","input":{
        "name":"Sketching","description":"","icon":"🎨","goals":"Try watercolors","notes":"","weekdays":32}})).unwrap().selected.unwrap();
    execute(&db,json!({"type":"logSession","kind":"hobby","ownerId":hobby,"id":uuid(),"day":"2026-12-04","minutes":20,"pages":0,"notes":"Little roses"})).unwrap();
    drop(db);
    let db = crate::storage::open(&path).unwrap();
    let saved = update(&db, None, &Utc, instant()).unwrap();
    assert_eq!(saved.sessions.len(), 2);
    assert_eq!(saved.books[0]["currentPage"], 32);
    let cover = saved.books[0]["imageId"].as_str().unwrap();
    assert_eq!(
        image::guess_format(&image(&db, cover).unwrap()).unwrap(),
        image::ImageFormat::Png
    );
    drop(db);
    std::fs::remove_file(path).unwrap();
}
