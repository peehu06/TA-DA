use chrono::{LocalResult, NaiveDate, TimeDelta, TimeZone, Utc};

use super::{Reminder, Settings};

pub fn local_now<T: TimeZone>(tz: &T, instant: i64) -> chrono::DateTime<T> {
    Utc.timestamp_millis_opt(instant)
        .single()
        .expect("valid system timestamp")
        .with_timezone(tz)
}

pub fn resolve<T: TimeZone>(tz: &T, date: NaiveDate, minute: u32) -> Option<i64> {
    let wall = date.and_hms_opt(minute / 60, minute % 60, 0)?;
    // Windows time-zone gaps include skipped dates. The first valid minute is the policy.
    for shift in 0..=1440 {
        let wall = wall.checked_add_signed(TimeDelta::minutes(shift))?;
        match tz.from_local_datetime(&wall) {
            LocalResult::Single(value) => return Some(value.timestamp_millis()),
            LocalResult::Ambiguous(a, b) => {
                return Some(a.timestamp_millis().min(b.timestamp_millis()));
            }
            LocalResult::None => {}
        }
    }
    None
}

pub fn matches(reminder: &Reminder, date: NaiveDate) -> bool {
    use chrono::Datelike;
    if reminder.ends_on.is_some_and(|end| date > end) {
        return false;
    }
    match reminder.repeat.as_str() {
        "once" => date == reminder.local_date,
        "daily" => date >= reminder.local_date,
        "weekly" => {
            date >= reminder.local_date
                && reminder.weekdays & (1 << date.weekday().num_days_from_monday()) != 0
        }
        _ => false,
    }
}

pub fn candidate(reminder: &Reminder, start: NaiveDate, forward: bool) -> Option<NaiveDate> {
    let mut date = start;
    for _ in 0..7 {
        if matches(reminder, date) {
            return Some(date);
        }
        date = if forward {
            date.succ_opt()?
        } else {
            date.pred_opt()?
        };
    }
    None
}

// Recurring reminders retain their wall-clock hour as the machine's time zone changes.
pub fn first<T: TimeZone>(tz: &T, reminder: &Reminder, now: i64) -> Option<(NaiveDate, i64)> {
    if reminder.repeat == "once" {
        return resolve(tz, reminder.local_date, reminder.local_minute)
            .filter(|at| *at > now)
            .map(|at| (reminder.local_date, at));
    }
    let date = local_now(tz, now).date_naive().max(reminder.local_date);
    let mut target = candidate(reminder, date, true)?;
    let mut at = resolve(tz, target, reminder.local_minute)?;
    if at <= now {
        target = candidate(reminder, target.succ_opt()?, true)?;
        at = resolve(tz, target, reminder.local_minute)?;
    }
    Some((target, at))
}

pub fn quiet_until<T: TimeZone>(tz: &T, settings: &Settings, instant: i64) -> Option<i64> {
    if !settings.quiet_enabled || settings.quiet_start == settings.quiet_end {
        return None;
    }
    let today = local_now(tz, instant).date_naive();
    [today.pred_opt(), Some(today)]
        .into_iter()
        .flatten()
        .find_map(|date| {
            let end_date = if settings.quiet_start > settings.quiet_end {
                date.succ_opt()?
            } else {
                date
            };
            let start = resolve(tz, date, settings.quiet_start)?;
            let end = resolve(tz, end_date, settings.quiet_end)?;
            (start <= instant && instant < end).then_some(end)
        })
}
