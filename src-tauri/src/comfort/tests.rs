use super::*;
use std::path::Path;

fn db() -> Connection {
    storage::open(Path::new(":memory:")).unwrap()
}

#[test]
fn journal_crud_and_release_are_local_and_distinct() {
    let db = db();
    let initial = update(&db, None).unwrap();
    assert!(initial.journal.is_empty());
    let data = update(
        &db,
        Some(Action::SaveJournal {
            id: None,
            title: "Morning".into(),
            body: "A quiet walk".into(),
            mood: Some("steady".into()),
        }),
    )
    .unwrap();
    let id = data.journal[0].id.clone();
    assert_eq!(data.journal[0].source, "journal");
    let data = update(
        &db,
        Some(Action::SaveThought {
            body: "Something on my mind".into(),
        }),
    )
    .unwrap();
    assert_eq!(
        data.journal
            .iter()
            .filter(|entry| entry.source == "thought")
            .count(),
        1
    );
    let data = update(
        &db,
        Some(Action::SaveJournal {
            id: Some(id.clone()),
            title: "Evening".into(),
            body: "A quiet walk at dusk".into(),
            mood: None,
        }),
    )
    .unwrap();
    assert_eq!(
        data.journal
            .iter()
            .find(|entry| entry.id == id)
            .unwrap()
            .title,
        "Evening"
    );
    let data = update(&db, Some(Action::DeleteJournal { id: id.clone() })).unwrap();
    assert_eq!(data.journal.len(), 1);
    assert_eq!(data.journal[0].body, "Something on my mind");
    assert!(update(&db, Some(Action::DeleteJournal { id })).is_err());
}

#[test]
fn shelf_and_settings_persist_after_reopening() {
    let path = std::env::temp_dir().join(format!("ta-da-comfort-{}.sqlite3", Uuid::new_v4()));
    let db = storage::open(&path).unwrap();
    let data = update(
        &db,
        Some(Action::SaveShelf {
            id: None,
            kind: "quote".into(),
            title: "A note".into(),
            body: "Make time for a walk".into(),
            attribution: "Personal notes".into(),
        }),
    )
    .unwrap();
    let id = data
        .shelf
        .iter()
        .find(|row| row.title == "A note")
        .unwrap()
        .id
        .clone();
    update(
        &db,
        Some(Action::FavoriteShelf {
            id: id.clone(),
            favorite: true,
        }),
    )
    .unwrap();
    let mut prefs = data.preferences;
    prefs.reduced_motion = true;
    prefs.retain_journal = false;
    prefs.breath_seconds = 6;
    update(&db, Some(Action::Preferences { input: prefs })).unwrap();
    update(
        &db,
        Some(Action::SaveThought {
            body: "Keep this reflection".into(),
        }),
    )
    .unwrap();
    drop(db);
    let db = storage::open(&path).unwrap();
    let data = update(&db, None).unwrap();
    assert_eq!(data.journal[0].body, "Keep this reflection");
    assert!(data.preferences.reduced_motion);
    assert!(!data.preferences.retain_journal);
    assert_eq!(data.preferences.breath_seconds, 6);
    assert_eq!(data.shelf[0].id, id);
    assert!(data.shelf[0].favorite);
    let data = update(
        &db,
        Some(Action::SaveShelf {
            id: Some(id.clone()),
            kind: "activity".into(),
            title: "An activity".into(),
            body: "Notice the light".into(),
            attribution: String::new(),
        }),
    )
    .unwrap();
    assert!(data.shelf[0].favorite);
    let data = update(&db, Some(Action::DeleteShelf { id })).unwrap();
    assert_eq!(data.shelf.len(), 3);
    drop(db);
    std::fs::remove_file(path).unwrap();
}

#[test]
fn rejects_invalid_text_moods_and_settings_without_saving() {
    let db = db();
    for body in [" ".to_owned(), "a".repeat(4001), "invalid\0text".to_owned()] {
        assert!(update(&db, Some(Action::SaveThought { body })).is_err());
    }
    assert!(
        update(
            &db,
            Some(Action::SaveJournal {
                id: None,
                title: String::new(),
                body: "Journal".into(),
                mood: Some("other".into())
            })
        )
        .is_err()
    );
    assert!(
        update(
            &db,
            Some(Action::DeleteJournal {
                id: "invalid".into()
            })
        )
        .is_err()
    );
    let mut prefs = update(&db, None).unwrap().preferences;
    prefs.volume = 101;
    assert!(update(&db, Some(Action::Preferences { input: prefs })).is_err());
    let end = update(&db, None).unwrap();
    assert!(end.journal.is_empty());
    assert_eq!(end.preferences.volume, 35);
}

#[test]
fn upgrades_existing_version_six_without_changing_meditation_records() {
    let path =
        std::env::temp_dir().join(format!("ta-da-comfort-upgrade-{}.sqlite3", Uuid::new_v4()));
    let old = Connection::open(&path).unwrap();
    for script in [
        include_str!("../../migrations/001_foundation.sql"),
        include_str!("../../migrations/002_star_garden.sql"),
        include_str!("../../migrations/003_reminders.sql"),
        include_str!("../../migrations/004_learning.sql"),
        include_str!("../../migrations/005_focus_started_at.sql"),
        include_str!("../../migrations/006_moonlight_meditation.sql"),
    ] {
        old.execute_batch(script).unwrap();
    }
    old.pragma_update(None, "user_version", 6).unwrap();
    let id = Uuid::new_v4().to_string();
    old.execute("INSERT INTO meditation_sessions(id,duration_minutes,started_at,completed_at) VALUES (?1,5,0,300000)",[&id]).unwrap();
    drop(old);
    let db = storage::open(&path).unwrap();
    assert_eq!(
        db.pragma_query_value(None, "user_version", |row| row.get::<_, i64>(0))
            .unwrap(),
        i64::from(crate::storage::MAIN_VERSION)
    );
    assert_eq!(
        db.query_row(
            "SELECT duration_minutes FROM meditation_sessions WHERE id=?1",
            [id],
            |row| row.get::<_, i64>(0)
        )
        .unwrap(),
        5
    );
    assert!(update(&db, None).unwrap().journal.is_empty());
    drop(db);
    std::fs::remove_file(path).unwrap();
}
