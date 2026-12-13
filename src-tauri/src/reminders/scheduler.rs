use super::{MINUTE, Settings, advance, calendar, list, record, set_next, settings};
use crate::storage::Result;
use chrono::TimeZone;
use rusqlite::{Connection, Transaction, TransactionBehavior, params};

const RECOVERY: i64 = 30 * MINUTE;
const DELIVERY_WINDOW: i64 = 5 * MINUTE;
const MAX_DELIVERIES: i64 = 3;

pub struct Delivery {
    pub id: String,
    #[cfg_attr(not(feature = "desktop"), allow(dead_code))]
    pub title: String,
    #[cfg_attr(not(feature = "desktop"), allow(dead_code))]
    pub description: String,
    pub attempt: i64,
}

pub struct Reconciliation {
    #[cfg_attr(not(feature = "desktop"), allow(dead_code))]
    pub changed: bool,
    #[cfg_attr(not(any(feature = "desktop", test)), allow(dead_code))]
    pub deliveries: Vec<Delivery>,
}

#[cfg(any(feature = "desktop", test))]
pub fn reconcile<T: TimeZone>(db: &Connection, tz: &T, now: i64) -> Result<Reconciliation> {
    reconcile_due(db, tz, now, true, None)
}

#[cfg(any(test, all(feature = "desktop", windows)))]
pub fn reconcile_with_settings<T: TimeZone>(
    db: &Connection,
    tz: &T,
    now: i64,
    prefs: &Settings,
) -> Result<Reconciliation> {
    reconcile_due(db, tz, now, true, Some(prefs))
}

#[cfg(feature = "sync-server")]
pub fn reconcile_in_app<T: TimeZone>(db: &Connection, tz: &T, now: i64) -> Result<()> {
    let _ = reconcile_due(db, tz, now, false, None)?;
    Ok(())
}

fn reconcile_due<T: TimeZone>(
    db: &Connection,
    tz: &T,
    now: i64,
    deliver_native: bool,
    override_settings: Option<&Settings>,
) -> Result<Reconciliation> {
    let tx = Transaction::new_unchecked(db, TransactionBehavior::Immediate)?;
    let prefs = match override_settings {
        Some(prefs) => prefs.clone(),
        None => settings(&tx)?,
    };
    let recovery = if prefs.recover_missed.unwrap_or(true) {
        RECOVERY
    } else {
        90_000
    };
    let today = calendar::local_now(tz, now).date_naive();
    let mut changed = false;
    for reminder in list(&tx)? {
        let Some(cursor) = reminder.next_day else {
            continue;
        };
        let Some(cursor_at) = calendar::resolve(tz, cursor, reminder.local_minute) else {
            continue;
        };
        if cursor_at > now {
            if reminder.next_at != Some(cursor_at) {
                set_next(&tx, &reminder.id, Some((cursor, cursor_at)))?;
                changed = true;
            }
            continue;
        }
        let mut day = cursor;
        let mut at = cursor_at;
        if reminder.repeat != "once" {
            let latest = calendar::candidate(&reminder, today, false);
            let due = latest.and_then(|date| {
                let at = calendar::resolve(tz, date, reminder.local_minute)?;
                if at <= now {
                    Some((date, at))
                } else {
                    let earlier = calendar::candidate(&reminder, date.pred_opt()?, false)?;
                    Some((
                        earlier,
                        calendar::resolve(tz, earlier, reminder.local_minute)?,
                    ))
                }
            });
            if let Some((latest, latest_at)) = due.filter(|(date, _)| *date >= cursor) {
                day = latest;
                at = latest_at;
            }
        }
        if day > cursor {
            record(&tx, &reminder, cursor, cursor_at, "missed")?;
        }
        let eligible = calendar::quiet_until(tz, &prefs, at).unwrap_or(at);
        let status = if now - eligible > recovery {
            "missed"
        } else if !prefs.enabled {
            "muted"
        } else {
            "queued"
        };
        record(&tx, &reminder, day, at, status)?;
        advance(&tx, &reminder, day, tz)?;
        changed = true;
    }

    changed |= tx.execute(
        "UPDATE reminder_history AS h SET status='dismissed'
         WHERE h.status IN ('queued','snoozed') AND EXISTS (
           SELECT 1 FROM ritual_reminder_slots l
           JOIN ritual_reminder_settings s ON s.id=l.setting_id
           JOIN ritual_habit_logs d ON d.habit_id=s.habit_id AND d.day=h.local_date
           WHERE l.reminder_id=h.reminder_id AND d.status IN ('rest','skipped','rescheduled')
         )",
        [],
    )? != 0;

    let mut budget = MAX_DELIVERIES
        - tx.query_row(
            "SELECT count(*) FROM reminder_history WHERE attempted_at>?1 AND attempted_at<=?2",
            [now - DELIVERY_WINDOW, now],
            |row| row.get::<_, i64>(0),
        )?;
    let pending = {
        let mut query = tx.prepare(
            "SELECT h.id,r.title,r.description,h.attempt,h.deliver_at FROM reminder_history h
             JOIN reminders r ON r.id=h.reminder_id WHERE h.status IN ('queued','snoozed') AND h.deliver_at<=?1
             ORDER BY h.deliver_at,h.id",
        )?;
        query
            .query_map([now], |row| {
                Ok((
                    Delivery {
                        id: row.get(0)?,
                        title: row.get(1)?,
                        description: row.get(2)?,
                        attempt: row.get::<_, i64>(3)? + 1,
                    },
                    row.get::<_, i64>(4)?,
                ))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?
    };
    let mut deliveries = Vec::new();
    for (delivery, requested) in pending {
        let eligible = calendar::quiet_until(tz, &prefs, requested).unwrap_or(requested);
        if now - eligible > recovery || !prefs.enabled {
            tx.execute(
                "UPDATE reminder_history SET status=?2 WHERE id=?1",
                params![delivery.id, if !prefs.enabled { "muted" } else { "missed" }],
            )?;
            changed = true;
            continue;
        }
        if !deliver_native
            || eligible > now
            || calendar::quiet_until(tz, &prefs, now).is_some()
            || budget <= 0
        {
            continue;
        }
        // Persist the claim before handing the toast to the OS. An interrupted claim is never sent again.
        tx.execute(
            "UPDATE reminder_history SET status='claimed',attempt=?2,attempted_at=?3 WHERE id=?1",
            params![delivery.id, delivery.attempt, now],
        )?;
        deliveries.push(delivery);
        budget -= 1;
        changed = true;
    }
    tx.commit()?;
    Ok(Reconciliation {
        changed,
        deliveries,
    })
}

#[cfg(any(feature = "desktop", test))]
pub fn finish_delivery(db: &Connection, delivery: &Delivery, sent: bool) -> Result<()> {
    db.execute(
        "UPDATE reminder_history SET status=?3 WHERE id=?1 AND attempt=?2 AND status='claimed'",
        params![
            delivery.id,
            delivery.attempt,
            if sent { "sent" } else { "failed" }
        ],
    )?;
    Ok(())
}
