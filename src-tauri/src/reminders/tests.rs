use super::*;
use chrono::{FixedOffset, Utc};
use std::path::Path;

fn db() -> Connection {
    crate::storage::open(Path::new(":memory:")).unwrap()
}

fn time(value: &str) -> i64 {
    chrono::DateTime::parse_from_rfc3339(value)
        .unwrap()
        .timestamp_millis()
}

fn save_example(
    db: &Connection,
    repeat: &str,
    weekdays: u8,
    day: &str,
    minute: u32,
    now: i64,
) -> String {
    apply(
        db,
        Action::Save {
            id: None,
            input: Input {
                title: "Read a chapter".to_owned(),
                description: "".to_owned(),
                kind: "reading".to_owned(),
                repeat: repeat.to_owned(),
                weekdays,
                local_date: day.to_owned(),
                local_minute: minute,
            },
        },
        &Utc,
        now,
    )
    .unwrap()
    .reminders
    .into_iter()
    .find(|entry| entry.local_date.to_string() == day)
    .unwrap()
    .id
}

#[test]
fn one_time_is_claimed_once_and_survives_a_restart() {
    let path = std::env::temp_dir().join(format!("ta-da-reminders-{}.sqlite3", Uuid::new_v4()));
    let first = crate::storage::open(&path).unwrap();
    let now = time("2026-11-30T09:00:00Z");
    save_example(&first, "once", 0, "2026-11-30", 9 * 60 + 5, now);
    assert!(reconcile(&first, &Utc, now).unwrap().deliveries.is_empty());
    let due = now + 5 * MINUTE;
    let deliveries = reconcile(&first, &Utc, due).unwrap().deliveries;
    assert_eq!(deliveries.len(), 1);
    assert_eq!(snapshot(&first).unwrap().history[0].status, "claimed");
    drop(first);
    let restarted = crate::storage::open(&path).unwrap();
    assert!(
        reconcile(&restarted, &Utc, due + MINUTE)
            .unwrap()
            .deliveries
            .is_empty()
    );
    let data = snapshot(&restarted).unwrap();
    assert_eq!(data.history.len(), 1);
    assert_eq!(data.reminders[0].next_at, None);
    drop(restarted);
    std::fs::remove_file(path).unwrap();
}

#[test]
fn daily_uses_next_local_day_and_recomputes_after_time_zone_change() {
    let db = db();
    let now = time("2026-11-30T09:00:00Z");
    save_example(&db, "daily", 0, "2026-11-30", 9 * 60 + 1, now);
    let first = reconcile(&db, &Utc, now + MINUTE).unwrap();
    assert_eq!(first.deliveries.len(), 1);
    assert_eq!(
        snapshot(&db).unwrap().reminders[0].next_at,
        Some(time("2026-12-01T09:01:00Z"))
    );
    let west = FixedOffset::west_opt(7200).unwrap();
    assert!(reconcile(&db, &west, now).unwrap().deliveries.is_empty());
    assert_eq!(
        snapshot(&db).unwrap().reminders[0].next_at,
        Some(time("2026-12-01T11:01:00Z"))
    );
    assert_eq!(
        reconcile(&db, &west, time("2026-12-01T11:01:00Z"))
            .unwrap()
            .deliveries
            .len(),
        1
    );
}

#[test]
fn weekly_runs_only_on_selected_days() {
    let db = db();
    let now = time("2026-11-30T09:00:00Z");
    save_example(&db, "weekly", 1 | 4, "2026-11-30", 600, now);
    assert_eq!(
        reconcile(&db, &Utc, time("2026-11-30T10:00:00Z"))
            .unwrap()
            .deliveries
            .len(),
        1
    );
    assert_eq!(
        snapshot(&db).unwrap().reminders[0].next_at,
        Some(time("2026-12-02T10:00:00Z"))
    );
    assert!(
        reconcile(&db, &Utc, time("2026-12-01T10:00:00Z"))
            .unwrap()
            .deliveries
            .is_empty()
    );
    assert_eq!(
        reconcile(&db, &Utc, time("2026-12-02T10:00:00Z"))
            .unwrap()
            .deliveries
            .len(),
        1
    );
    assert_eq!(
        snapshot(&db).unwrap().reminders[0].next_at,
        Some(time("2026-12-07T10:00:00Z"))
    );
}

#[test]
fn snooze_reuses_occurrence_and_rejects_stale_toast_actions() {
    let db = db();
    let now = time("2026-11-30T09:00:00Z");
    save_example(&db, "once", 0, "2026-11-30", 541, now);
    let due = now + MINUTE;
    let initial = reconcile(&db, &Utc, due).unwrap().deliveries.pop().unwrap();
    finish_delivery(&db, &initial, true).unwrap();
    respond(&db, &initial.id, Response::Snooze, Some(1), due).unwrap();
    assert!(
        reconcile(&db, &Utc, due + 9 * MINUTE)
            .unwrap()
            .deliveries
            .is_empty()
    );
    let second = reconcile(&db, &Utc, due + 10 * MINUTE)
        .unwrap()
        .deliveries
        .pop()
        .unwrap();
    assert_eq!(second.attempt, 2);
    assert_eq!(second.id, initial.id);
    respond(
        &db,
        &initial.id,
        Response::Complete,
        Some(1),
        due + 10 * MINUTE,
    )
    .unwrap();
    assert_eq!(snapshot(&db).unwrap().history[0].status, "claimed");
    respond(
        &db,
        &initial.id,
        Response::Complete,
        Some(2),
        due + 10 * MINUTE,
    )
    .unwrap();
    finish_delivery(&db, &second, true).unwrap();
    let data = snapshot(&db).unwrap();
    assert_eq!(data.history.len(), 1);
    assert_eq!(data.history[0].status, "completed");
    assert!(data.reminders[0].completed_at.is_some());
}

#[test]
fn completing_recurring_occurrence_keeps_the_next_one_and_deleting_cascades() {
    let db = db();
    let now = time("2026-11-30T09:00:00Z");
    let id = save_example(&db, "daily", 0, "2026-11-30", 541, now);
    let after = apply(&db, Action::CompleteNext { id: id.clone() }, &Utc, now).unwrap();
    assert_eq!(after.history[0].status, "completed");
    assert_eq!(
        after.reminders[0].next_at,
        Some(time("2026-12-01T09:01:00Z"))
    );
    assert!(
        reconcile(&db, &Utc, now + MINUTE)
            .unwrap()
            .deliveries
            .is_empty()
    );
    let data = apply(&db, Action::Delete { id }, &Utc, now).unwrap();
    assert!(data.reminders.is_empty() && data.history.is_empty());
}

#[test]
fn overnight_quiet_hours_defer_a_reminder_until_morning() {
    let db = db();
    let now = time("2026-11-30T20:00:00Z");
    apply(
        &db,
        Action::Settings {
            input: Settings {
                snooze_minutes: None,
                recover_missed: None,
                sound: None,
                enabled: true,
                quiet_enabled: true,
                quiet_start: 1320,
                quiet_end: 420,
            },
        },
        &Utc,
        now,
    )
    .unwrap();
    save_example(&db, "once", 0, "2026-11-30", 23 * 60, now);
    assert!(
        reconcile(&db, &Utc, time("2026-11-30T23:00:00Z"))
            .unwrap()
            .deliveries
            .is_empty()
    );
    assert!(
        reconcile(&db, &Utc, time("2026-12-01T06:59:00Z"))
            .unwrap()
            .deliveries
            .is_empty()
    );
    assert_eq!(
        reconcile(&db, &Utc, time("2026-12-01T07:00:00Z"))
            .unwrap()
            .deliveries
            .len(),
        1
    );
}

#[test]
fn recovery_collapses_old_occurrences_and_limits_toast_bursts() {
    let db = db();
    let now = time("2026-11-30T09:00:00Z");
    for _ in 0..5 {
        save_example(&db, "daily", 0, "2026-11-30", 541, now);
    }
    let wake = time("2026-12-03T09:08:00Z");
    assert_eq!(reconcile(&db, &Utc, wake).unwrap().deliveries.len(), 3);
    assert!(
        reconcile(&db, &Utc, wake + MINUTE)
            .unwrap()
            .deliveries
            .is_empty()
    );
    assert_eq!(
        snapshot(&db)
            .unwrap()
            .history
            .iter()
            .filter(|h| h.status == "missed")
            .count(),
        5
    );
    assert_eq!(
        reconcile(&db, &Utc, wake + 5 * MINUTE)
            .unwrap()
            .deliveries
            .len(),
        2
    );
    assert!(
        reconcile(&db, &Utc, wake + 6 * MINUTE)
            .unwrap()
            .deliveries
            .is_empty()
    );
}

#[test]
fn very_old_one_time_reminders_are_kept_in_history_without_delivery() {
    let db = db();
    let now = time("2026-11-30T09:00:00Z");
    save_example(&db, "once", 0, "2026-11-30", 541, now);
    assert!(
        reconcile(&db, &Utc, now + 32 * MINUTE)
            .unwrap()
            .deliveries
            .is_empty()
    );
    assert_eq!(snapshot(&db).unwrap().history[0].status, "missed");
}

#[derive(Clone)]
struct DaylightSavingFixture;

impl TimeZone for DaylightSavingFixture {
    type Offset = FixedOffset;

    fn from_offset(_: &Self::Offset) -> Self {
        Self
    }

    fn offset_from_local_date(&self, day: &NaiveDate) -> chrono::LocalResult<Self::Offset> {
        self.offset_from_local_datetime(&day.and_hms_opt(0, 0, 0).unwrap())
    }

    fn offset_from_local_datetime(
        &self,
        time: &chrono::NaiveDateTime,
    ) -> chrono::LocalResult<Self::Offset> {
        use chrono::LocalResult::{Ambiguous, None, Single};
        let standard = FixedOffset::west_opt(5 * 3600).unwrap();
        let daylight = FixedOffset::west_opt(4 * 3600).unwrap();
        let spring = NaiveDate::from_ymd_opt(2027, 3, 14).unwrap();
        let fall = NaiveDate::from_ymd_opt(2027, 11, 7).unwrap();
        if *time < spring.and_hms_opt(2, 0, 0).unwrap() {
            Single(standard)
        } else if *time < spring.and_hms_opt(3, 0, 0).unwrap() {
            None
        } else if *time < fall.and_hms_opt(1, 0, 0).unwrap() {
            Single(daylight)
        } else if *time < fall.and_hms_opt(2, 0, 0).unwrap() {
            Ambiguous(standard, daylight)
        } else {
            Single(standard)
        }
    }

    fn offset_from_utc_date(&self, _: &NaiveDate) -> Self::Offset {
        unreachable!("This fixture only resolves local schedules")
    }

    fn offset_from_utc_datetime(&self, _: &chrono::NaiveDateTime) -> Self::Offset {
        unreachable!("This fixture only resolves local schedules")
    }
}

#[test]
fn daylight_saving_gaps_roll_forward_and_repeated_hours_use_the_first_instant() {
    let zone = DaylightSavingFixture;
    let spring = NaiveDate::from_ymd_opt(2027, 3, 14).unwrap();
    let fall = NaiveDate::from_ymd_opt(2027, 11, 7).unwrap();
    assert_eq!(
        calendar::resolve(&zone, spring, 150),
        Some(time("2027-03-14T07:00:00Z"))
    );
    assert_eq!(
        calendar::resolve(&zone, fall, 90),
        Some(time("2027-11-07T05:30:00Z"))
    );
}
