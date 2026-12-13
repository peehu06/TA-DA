use super::*;
use crate::storage;
use std::path::Path;

fn time(value: &str) -> i64 {
    DateTime::parse_from_rfc3339(value)
        .unwrap()
        .timestamp_millis()
}

fn db() -> Connection {
    storage::open(Path::new(":memory:")).unwrap()
}

fn start(minutes: i64, mood: Option<&str>) -> Option<Action> {
    Some(Action::Start {
        duration_minutes: minutes,
        mood_before: mood.map(str::to_owned),
    })
}

#[test]
fn reaches_the_exact_deadline_and_never_adds_a_duplicate() {
    let db = db();
    let now = time("2026-11-29T10:00:00Z");
    let id = update(&db, start(7, Some("tired")), &Utc, now)
        .unwrap()
        .active
        .unwrap()
        .id;
    let deadline = now + 7 * MINUTE;
    let early = update(&db, start(3, None), &Utc, deadline - 1).unwrap();
    assert_eq!(early.active.unwrap().id, id);
    assert!(early.sessions.is_empty());

    for tick in [deadline, deadline + 10, deadline + 90 * MINUTE] {
        let data = update(&db, None, &Utc, tick).unwrap();
        assert!(data.active.is_none());
        assert_eq!(data.sessions.len(), 1);
        let session = &data.sessions[0];
        assert_eq!(session.id, id);
        assert_eq!(session.duration_minutes, 7);
        assert_eq!(session.completed_at, deadline);
        assert_eq!(session.started_at, now);
        assert_eq!(session.mood_before.as_deref(), Some("tired"));
        assert!(session.mood_after.is_none());
    }
}

#[test]
fn pause_resume_and_stop_are_persistent_and_isolated_from_focus() {
    let path = std::env::temp_dir().join(format!("ta-da-meditation-{}.sqlite3", Uuid::new_v4()));
    let db = storage::open(&path).unwrap();
    let now = time("2026-11-29T10:00:00Z");
    let focus_before: (String, i64) = db
        .query_row("SELECT phase,focus_minutes FROM focus_timer", [], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })
        .unwrap();
    let id = update(&db, start(1, None), &Utc, now)
        .unwrap()
        .active
        .unwrap()
        .id;
    let paused = update(
        &db,
        Some(Action::Pause { id: id.clone() }),
        &Utc,
        now + 12_345,
    )
    .unwrap()
    .active
    .unwrap();
    assert_eq!(paused.paused_ms, Some(47_655));
    drop(db);

    let db = storage::open(&path).unwrap();
    let later = now + 4 * MINUTE;
    let saved = update(&db, None, &Utc, later).unwrap();
    assert_eq!(saved.active.unwrap().paused_ms, paused.paused_ms);
    assert!(saved.sessions.is_empty());
    let resumed = update(&db, Some(Action::Resume { id: id.clone() }), &Utc, later)
        .unwrap()
        .active
        .unwrap();
    let deadline = later + 47_655;
    assert_eq!(resumed.ends_at, Some(deadline));
    drop(db);

    let db = storage::open(&path).unwrap();
    let result = update(&db, None, &Utc, deadline + MINUTE).unwrap();
    assert_eq!(result.sessions[0].completed_at, deadline);
    let data = update(
        &db,
        Some(Action::MoodAfter {
            id: id.clone(),
            mood: Some("steady".into()),
        }),
        &Utc,
        deadline + MINUTE,
    )
    .unwrap();
    assert_eq!(data.sessions[0].mood_after.as_deref(), Some("steady"));
    let next = update(&db, start(3, Some("bright")), &Utc, deadline + 2 * MINUTE)
        .unwrap()
        .active
        .unwrap();
    let data = update(&db, Some(Action::Stop { id }), &Utc, deadline + 2 * MINUTE).unwrap();
    assert_eq!(data.active.unwrap().id, next.id);
    let data = update(
        &db,
        Some(Action::Stop { id: next.id }),
        &Utc,
        deadline + 2 * MINUTE,
    )
    .unwrap();
    assert!(data.active.is_none());
    assert_eq!(data.sessions.len(), 1);
    assert_eq!(
        db.query_row("SELECT count(*) FROM focus_sessions", [], |r| r
            .get::<_, i64>(0))
            .unwrap(),
        0
    );
    assert_eq!(
        db.query_row("SELECT phase,focus_minutes FROM focus_timer", [], |row| Ok(
            (row.get(0)?, row.get(1)?)
        ))
        .unwrap(),
        focus_before
    );
    drop(db);
    std::fs::remove_file(path).unwrap();
}

#[test]
fn daily_reminder_uses_existing_quiet_hours_and_snooze() {
    let db = db();
    let now = time("2026-11-29T20:00:00Z");
    reminders::apply(
        &db,
        reminders::Action::Settings {
            input: reminders::Settings {
                snooze_minutes: None,
                recover_missed: None,
                sound: None,
                enabled: true,
                quiet_enabled: true,
                quiet_start: 22 * 60,
                quiet_end: 7 * 60,
            },
        },
        &Utc,
        now,
    )
    .unwrap();
    let enable = || {
        Some(Action::Reminder {
            enabled: true,
            minute: 23 * 60,
        })
    };
    let data = update(&db, enable(), &Utc, now).unwrap();
    assert_eq!(data.reminder.next_at, Some(time("2026-11-29T23:00:00Z")));
    let id = data.reminder.id.unwrap();
    assert_eq!(
        update(&db, enable(), &Utc, now + MINUTE)
            .unwrap()
            .reminder
            .id
            .as_deref(),
        Some(id.as_str())
    );
    let saved: (String, String) = db
        .query_row(
            "SELECT kind,repeat FROM reminders WHERE id=?1",
            [&id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert_eq!(saved, ("meditation".into(), "daily".into()));
    assert!(
        reminders::reconcile(&db, &Utc, time("2026-11-29T23:00:00Z"))
            .unwrap()
            .deliveries
            .is_empty()
    );

    let quiet_end = time("2026-11-30T07:00:00Z");
    let delivery = reminders::reconcile(&db, &Utc, quiet_end)
        .unwrap()
        .deliveries
        .pop()
        .unwrap();
    reminders::finish_delivery(&db, &delivery, true).unwrap();
    reminders::respond(
        &db,
        &delivery.id,
        reminders::Response::Snooze,
        Some(delivery.attempt),
        quiet_end,
    )
    .unwrap();
    assert!(
        reminders::reconcile(&db, &Utc, quiet_end + 9 * MINUTE)
            .unwrap()
            .deliveries
            .is_empty()
    );
    let repeat = reminders::reconcile(&db, &Utc, quiet_end + 10 * MINUTE)
        .unwrap()
        .deliveries
        .pop()
        .unwrap();
    assert_eq!(delivery.id, repeat.id);

    let after = update(
        &db,
        Some(Action::Reminder {
            enabled: false,
            minute: 23 * 60,
        }),
        &Utc,
        quiet_end + 11 * MINUTE,
    )
    .unwrap();
    assert!(after.reminder.id.is_none());
    assert_eq!(after.reminder.minute, 23 * 60);
    assert_eq!(
        db.query_row(
            "SELECT count(*) FROM reminder_history WHERE reminder_id=?1",
            [&id],
            |r| r.get::<_, i64>(0)
        )
        .unwrap(),
        1
    );
    assert!(
        reminders::reconcile(&db, &Utc, time("2026-11-30T23:00:00Z"))
            .unwrap()
            .deliveries
            .is_empty()
    );
    assert_ne!(
        update(&db, enable(), &Utc, quiet_end + 12 * MINUTE)
            .unwrap()
            .reminder
            .id
            .as_deref(),
        Some(id.as_str())
    );
}

#[test]
fn validates_custom_durations_moods_and_sound_settings() {
    let db = db();
    let now = time("2026-11-29T10:00:00Z");
    for invalid in [0, 181] {
        assert!(update(&db, start(invalid, None), &Utc, now).is_err());
    }
    assert!(update(&db, start(2, Some("invalid")), &Utc, now).is_err());
    let input = Preferences {
        default_minutes: 12,
        breath_seconds: 7,
        animate: false,
        celebrate: false,
    };
    update(&db, Some(Action::Preferences { input }), &Utc, now).unwrap();
    let tracks = SOUNDS.map(|sound| Track {
        sound: sound.to_owned(),
        enabled: sound == "ocean",
        volume: 23,
    });
    let data = update(
        &db,
        Some(Action::Sound {
            tracks,
            muted: true,
        }),
        &Utc,
        now,
    )
    .unwrap();
    assert_eq!(data.preferences.default_minutes, 12);
    assert_eq!(data.preferences.breath_seconds, 7);
    assert!(!data.preferences.animate);
    assert!(data.muted);
    assert!(
        data.tracks
            .iter()
            .any(|track| track.sound == "ocean" && track.enabled && track.volume == 23)
    );
    assert!(data.active.is_none());
}
