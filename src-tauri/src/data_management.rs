use crate::{
    backup,
    storage::{self, Result, StorageError},
};
use rusqlite::{Connection, Transaction, TransactionBehavior, types::ValueRef};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::{collections::BTreeSet, path::Path};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Group {
    Tasks,
    Study,
    Skills,
    Focus,
    Meditation,
    Habits,
    Reading,
    Plans,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Deserialize)]
#[serde(rename_all = "camelCase")]
enum PrivateGroup {
    Journal,
    Mood,
    Reflections,
    Letters,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Export {
    groups: BTreeSet<Group>,
    #[serde(default)]
    private: BTreeSet<PrivateGroup>,
    #[serde(default)]
    include_activity: bool,
}

fn rows(db: &Connection, sql: &str) -> Result<Vec<Value>> {
    let mut query = db.prepare(sql)?;
    let columns: Vec<_> = query
        .column_names()
        .into_iter()
        .map(str::to_owned)
        .collect();
    let rows = query.query_map([], |row| {
        let mut result = Map::new();
        for (index, name) in columns.iter().enumerate() {
            let value = match row.get_ref(index)? {
                ValueRef::Null => Value::Null,
                ValueRef::Integer(value) => json!(value),
                ValueRef::Real(value) => json!(value),
                ValueRef::Text(value) => json!(String::from_utf8_lossy(value)),
                ValueRef::Blob(_) => continue,
            };
            result.insert(name.clone(), value);
        }
        Ok(Value::Object(result))
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

pub(crate) fn export(db: &Connection, input: Export) -> Result<Value> {
    if !input.private.is_empty() || input.include_activity {
        return Err(StorageError::Message(
            "Use a password-protected backup to keep a copy of private records.",
        ));
    }
    if input.groups.is_empty() {
        return Err(StorageError::Message(
            "Select at least one type of record to export.",
        ));
    }
    let mut data = Map::new();
    let mut add = |label: &str, sql| -> Result<()> {
        data.insert(label.into(), json!(rows(db, sql)?));
        Ok(())
    };
    for group in input.groups {
        match group {
            Group::Tasks => add(
                "tasks",
                "SELECT id,priority,due_at,completed_at,created_at,updated_at FROM tasks ORDER BY created_at,id",
            )?,
            Group::Study => {
                add("courses", "SELECT id,archived FROM courses ORDER BY id")?;
                add(
                    "subjects",
                    "SELECT id,course_id,exam_on,weekly_minutes FROM subjects ORDER BY id",
                )?;
                add(
                    "studySessions",
                    "SELECT id,subject_id,topic_id,started_at,ended_at FROM study_sessions ORDER BY id",
                )?;
            }
            Group::Skills => {
                add(
                    "skills",
                    "SELECT id,deadline,weekly_minutes,archived FROM skills ORDER BY id",
                )?;
                add(
                    "skillMilestones",
                    "SELECT id,skill_id,target_on,completed FROM skill_milestones ORDER BY id",
                )?;
                add(
                    "practiceSessions",
                    "SELECT id,skill_id,started_at,ended_at FROM practice_sessions ORDER BY id",
                )?;
            }
            Group::Focus => add(
                "focusHistory",
                "SELECT id,task_id,subject_id,topic_id,skill_id,duration_minutes,completed_at FROM focus_sessions ORDER BY completed_at,id",
            )?,
            Group::Meditation => add(
                "meditationHistory",
                "SELECT id,duration_minutes,started_at,completed_at FROM meditation_sessions ORDER BY completed_at,id",
            )?,
            Group::Habits => {
                add(
                    "habits",
                    "SELECT id,starts_on,ends_on,weekdays,rest_days,target,archived_at FROM ritual_habits ORDER BY id",
                )?;
                add(
                    "habitHistory",
                    "SELECT habit_id,day,status,amount,moved_to FROM ritual_habit_logs ORDER BY day,habit_id",
                )?;
            }
            Group::Reading => {
                add(
                    "books",
                    "SELECT id,total_pages,current_page,status,starts_on,finished_on,goal_pages,archived_at FROM ritual_books ORDER BY id",
                )?;
                add(
                    "readingHistory",
                    "SELECT id,book_id,day,minutes,pages FROM ritual_sessions WHERE book_id IS NOT NULL ORDER BY day,id",
                )?;
            }
            Group::Plans => {
                add(
                    "plans",
                    "SELECT id,starts_on,ends_on,status FROM monthly_plans ORDER BY id",
                )?;
                add(
                    "planGoals",
                    "SELECT id,plan_id,starts_on,ends_on,target,completed_at FROM plan_goals ORDER BY id",
                )?;
                add(
                    "planActivities",
                    "SELECT id,plan_id,goal_id,task_id,day,minute,completed_at FROM plan_activities ORDER BY day,id",
                )?;
            }
        }
    }
    Ok(json!({"version":2,"createdAt":storage::now()?,"records":data}))
}

#[derive(Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
enum DeleteGroup {
    Journal,
    Mood,
    HabitHistory,
    FocusHistory,
    Planner,
    UnreferencedMedia,
    All,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Deletion {
    group: DeleteGroup,
    pub(crate) confirmed: bool,
    #[serde(default)]
    pub(crate) include_activity: bool,
    recovery_password: crate::protection::Secret,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Deleted {
    recovery_file: String,
}

pub(crate) fn delete(
    db: &mut Connection,
    root: &Path,
    activity: Option<&mut Connection>,
    input: Deletion,
) -> Result<Value> {
    if !input.confirmed {
        return Err(StorageError::Message("Confirm the deletion to continue."));
    }
    crate::protection::new_password(&input.recovery_password)?;
    if input.group == DeleteGroup::All {
        let archive = if input.include_activity {
            #[cfg(all(feature = "desktop", windows))]
            {
                backup::empty_with_activity()?
            }
            #[cfg(not(all(feature = "desktop", windows)))]
            return Err(StorageError::Message(
                "PC Activity is managed in the Windows app.",
            ));
        } else {
            backup::empty()?
        };
        let fingerprint = backup::inspect(&archive, input.include_activity, "")?.fingerprint;
        return serde_json::to_value(backup::restore(
            db,
            root,
            activity,
            &archive,
            true,
            &fingerprint,
            "",
            &input.recovery_password,
        )?)
        .map_err(|_| StorageError::Message("Could not finish the data reset."));
    }
    if input.include_activity {
        return Err(StorageError::Message(
            "Use the PC Activity screen to delete selected activity history.",
        ));
    }
    let recovery_file = backup::save_recovery(db, root, None, &input.recovery_password)?;
    let tx = Transaction::new_unchecked(db, TransactionBehavior::Immediate)?;
    match input.group {
        DeleteGroup::Journal => tx.execute_batch("DELETE FROM comfort_journal;")?,
        DeleteGroup::Mood => tx.execute_batch(
            "UPDATE comfort_journal SET mood=NULL WHERE mood IS NOT NULL;
             UPDATE meditation_timer SET mood_before=NULL WHERE mood_before IS NOT NULL;
             UPDATE meditation_sessions SET mood_before=NULL,mood_after=NULL WHERE mood_before IS NOT NULL OR mood_after IS NOT NULL;"
        )?,
        DeleteGroup::HabitHistory => tx.execute_batch("DELETE FROM ritual_habit_logs; DELETE FROM ritual_water_logs;")?,
        DeleteGroup::FocusHistory => tx.execute_batch("DELETE FROM focus_sessions;")?,
        DeleteGroup::Planner => {
            tx.execute(
                "UPDATE reminders SET next_at=NULL,next_day=NULL,completed_at=coalesce(completed_at,?1)
                 WHERE id IN (SELECT reminder_id FROM plan_reminders)", [storage::now()?],
            )?;
            tx.execute_batch(
                "UPDATE reminder_history SET status='dismissed'
                 WHERE status IN ('queued','snoozed','claimed','sent','failed')
                   AND reminder_id IN (SELECT reminder_id FROM plan_reminders);
                 DELETE FROM monthly_plans;"
            )?;
        }
        DeleteGroup::UnreferencedMedia => {},
        DeleteGroup::All => unreachable!(),
    }
    tx.commit()?;
    if input.group == DeleteGroup::UnreferencedMedia {
        crate::dreamscape::cleanup_backup_media(db, root)?;
    }
    serde_json::to_value(Deleted { recovery_file })
        .map_err(|_| StorageError::Message("Could not finish this deletion."))
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::params;
    use uuid::Uuid;

    #[test]
    fn exports_exclude_private_fields_and_mood_deletion_preserves_journal() {
        let root = std::env::temp_dir().join(format!("ta-da-export-{}", Uuid::new_v4()));
        std::fs::create_dir(&root).unwrap();
        let mut db = storage::open(&root.join("ta-da.sqlite3")).unwrap();
        let id = Uuid::new_v4().to_string();
        db.execute(
            "INSERT INTO comfort_journal VALUES (?1,'A page','Private text','calm','journal',1,1)",
            [&id],
        )
        .unwrap();
        db.execute(
            "INSERT INTO meditation_sessions VALUES (?1,5,1,2,'calm','bright')",
            params![Uuid::new_v4().to_string()],
        )
        .unwrap();
        db.execute(
            "INSERT INTO tasks (id,title,description,priority,created_at,updated_at) VALUES (?1,'Private title','Private note','normal',1,1)",
            [Uuid::new_v4().to_string()],
        )
        .unwrap();
        let normal = export(
            &db,
            serde_json::from_value(json!({"groups":["tasks","study","skills","focus","meditation","habits","reading","plans"]})).unwrap(),
        )
        .unwrap();
        assert!(!normal.to_string().contains("calm"));
        assert!(!normal.to_string().contains("Private text"));
        assert!(!normal.to_string().contains("Private title"));
        assert!(!normal.to_string().contains("Private note"));
        for input in [
            json!({"groups":[],"private":["journal"]}),
            json!({"groups":["tasks"],"includeActivity":true}),
        ] {
            assert!(export(&db, serde_json::from_value(input).unwrap()).is_err());
        }
        let deny = serde_json::from_value(json!({"group":"mood","confirmed":false,"recoveryPassword":"synthetic recovery password"})).unwrap();
        assert!(delete(&mut db, &root, None, deny).is_err());
        let allow = serde_json::from_value(json!({"group":"mood","confirmed":true,"recoveryPassword":"synthetic recovery password"})).unwrap();
        let saved = delete(&mut db, &root, None, allow).unwrap();
        let (body, mood): (String, Option<String>) = db
            .query_row(
                "SELECT body,mood FROM comfort_journal WHERE id=?1",
                [&id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(body, "Private text");
        assert_eq!(mood, None);
        assert!(
            root.join("recovery-backups")
                .join(saved["recoveryFile"].as_str().unwrap())
                .is_file()
        );
        drop(db);
        std::fs::remove_dir_all(root).unwrap();
    }
}
