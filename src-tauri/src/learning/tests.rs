use super::*;
use crate::focus;
use rusqlite::Connection;
use std::path::Path;

const NOW: i64 = 1_794_000_000_000;
const DAY: i64 = 86_400_000;

fn apply(db: &Connection, action: Action, now: i64) -> Snapshot {
    apply_at(db, action, &Utc, now).unwrap()
}

fn save(db: &Connection, id: Option<String>, record: RecordInput) -> Snapshot {
    apply(
        db,
        Action::Save {
            id,
            record,
            attachment: None,
            remove_attachment: None,
        },
        NOW,
    )
}

fn course(title: &str) -> RecordInput {
    RecordInput::Course(CourseInput {
        title: title.into(),
        description: String::new(),
        period: "2026–27".into(),
        archived: false,
        accent: "lavender".into(),
        icon: "lucide:book".into(),
        emblem: "shooting-star".into(),
    })
}

fn subject(course: &str, title: &str) -> RecordInput {
    RecordInput::Subject(SubjectInput {
        course_id: course.into(),
        semester_id: None,
        title: title.into(),
        color: "lavender".into(),
        icon: "book".into(),
        exam_on: None,
        weekly_minutes: 100,
        difficulty: "moderate".into(),
        notes: String::new(),
        resource: String::new(),
    })
}

fn topic(chapter: &str, name: &str, completed: bool) -> RecordInput {
    RecordInput::Topic(TopicInput {
        chapter_id: chapter.into(),
        title: name.into(),
        difficulty: "hard".into(),
        notes: String::new(),
        estimated_minutes: 90,
        revision_interval: 3,
        reminder_minute: Some(1080),
        completed,
    })
}

fn syllabus(db: &Connection) -> (String, String, String) {
    let course_id = save(db, None, course("Mathematics")).courses.remove(0).id;
    let subject_id = save(db, None, subject(&course_id, "Algebra"))
        .subjects
        .remove(0)
        .id;
    let unit_id = save(
        db,
        None,
        RecordInput::Unit(UnitInput {
            subject_id: subject_id.clone(),
            title: "Equations".into(),
        }),
    )
    .units
    .remove(0)
    .id;
    let chapter_id = save(
        db,
        None,
        RecordInput::Chapter(ChapterInput {
            unit_id,
            title: "Linear".into(),
        }),
    )
    .chapters
    .remove(0)
    .id;
    (course_id, subject_id, chapter_id)
}

#[test]
fn course_subject_and_topic_edits_reordering_and_delete() {
    let db = storage::open(Path::new(":memory:")).unwrap();
    let (course_id, subject_id, chapter_id) = syllabus(&db);
    let data = save(&db, Some(course_id.clone()), course("College"));
    assert_eq!(data.courses[0].input.title, "College");
    let data = save(
        &db,
        Some(subject_id.clone()),
        subject(&course_id, "Statistics"),
    );
    assert_eq!(data.subjects[0].input.title, "Statistics");
    let first = save(&db, None, topic(&chapter_id, "Vectors", false))
        .topics
        .remove(0)
        .id;
    let second = save(&db, None, topic(&chapter_id, "Matrices", false))
        .topics
        .remove(1)
        .id;
    let data = save(
        &db,
        Some(first.clone()),
        topic(&chapter_id, "Vectors", true),
    );
    assert!(data.topics[0].input.completed);
    let data = apply(
        &db,
        Action::Move {
            entity: Entity::Topic,
            id: second.clone(),
            direction: Direction::Up,
        },
        NOW,
    );
    assert_eq!(data.topics[0].id, second);
    let data = apply(
        &db,
        Action::Delete {
            entity: Entity::Subject,
            id: subject_id,
        },
        NOW,
    );
    assert!(data.topics.is_empty());
    assert!(data.subjects.is_empty());
    assert_eq!(data.courses.len(), 1);
    let data = apply(
        &db,
        Action::Delete {
            entity: Entity::Course,
            id: course_id,
        },
        NOW,
    );
    assert!(data.courses.is_empty());
}

#[test]
fn course_appearance_is_validated_and_saved_as_part_of_the_course() {
    let db = storage::open(Path::new(":memory:")).unwrap();
    let mut input = course("Astronomy");
    if let RecordInput::Course(course) = &mut input {
        course.accent = "sage".into();
        course.icon = "sticker:observatory".into();
        course.emblem = "lavender-sprig".into();
    }
    let saved = save(&db, None, input);
    assert_eq!(saved.courses[0].input.accent, "sage");
    assert_eq!(saved.courses[0].input.icon, "sticker:observatory");
    assert_eq!(saved.courses[0].input.emblem, "lavender-sprig");

    let mut invalid = course("Astronomy");
    if let RecordInput::Course(course) = &mut invalid {
        course.accent = "electric-green".into();
    }
    assert!(
        apply_at(
            &db,
            Action::Save {
                id: None,
                record: invalid,
                attachment: None,
                remove_attachment: None,
            },
            &Utc,
            NOW,
        )
        .is_err()
    );
}

#[test]
fn revisions_use_existing_reminder_schedule_and_keep_history() {
    let db = storage::open(Path::new(":memory:")).unwrap();
    let (_, _, chapter_id) = syllabus(&db);
    let mut data = save(&db, None, topic(&chapter_id, "Vectors", true));
    let id = data.topics.remove(0).id;
    let first = data.topic_schedules.remove(0);
    let due = local_day(&Utc, NOW + 3 * DAY).unwrap().to_string();
    assert_eq!(first.due_on.as_deref(), Some(due.as_str()));
    let old = first.reminder_id.unwrap();
    let day = date(&due)
        .unwrap()
        .and_hms_opt(18, 0, 0)
        .unwrap()
        .and_utc()
        .timestamp_millis();
    let at: i64 = db
        .query_row("SELECT next_at FROM reminders WHERE id=?1", [&old], |r| {
            r.get(0)
        })
        .unwrap();
    assert_eq!(at, day);
    data = apply(
        &db,
        Action::Revise {
            id: id.clone(),
            notes: "Reviewed examples".into(),
        },
        NOW + DAY,
    );
    assert_eq!(
        data.revisions[0].scheduled_on.as_deref(),
        Some(due.as_str())
    );
    assert_eq!(data.revisions[0].notes, "Reviewed examples");
    assert_ne!(
        data.topic_schedules[0].reminder_id.as_deref(),
        Some(old.as_str())
    );
    let next: Option<i64> = db
        .query_row("SELECT next_at FROM reminders WHERE id=?1", [old], |r| {
            r.get(0)
        })
        .unwrap();
    assert_eq!(next, None);
    let mut input = topic(&chapter_id, "Vectors", true);
    if let RecordInput::Topic(ref mut x) = input {
        x.revision_interval = 0;
    }
    let data = save(&db, Some(id), input);
    assert!(data.topic_schedules[0].due_on.is_none());
    assert_eq!(data.revisions.len(), 1);
}

fn focus_days() -> [i64; 8] {
    std::array::from_fn(|index| NOW + (index as i64 - 6) * DAY)
}

fn start(
    db: &Connection,
    task_id: Option<String>,
    subject_id: Option<String>,
    topic_id: Option<String>,
    skill_id: Option<String>,
) {
    focus::update(
        db,
        Some(focus::Action::Start {
            phase: focus::Phase::Focus,
            focus_minutes: 1,
            break_minutes: 1,
            task_id,
            subject_id,
            topic_id,
            skill_id,
        }),
        NOW,
        focus_days(),
        0,
    )
    .unwrap();
}

#[test]
fn manual_study_and_pomodoro_keep_one_record_per_completion_after_restart() {
    let path = std::env::temp_dir().join(format!("ta-da-learning-test-{}.sqlite3", Uuid::new_v4()));
    let db = storage::open(&path).unwrap();
    let (_, subject_id, chapter_id) = syllabus(&db);
    let topic_id = save(&db, None, topic(&chapter_id, "Vectors", false))
        .topics
        .remove(0)
        .id;
    save(
        &db,
        None,
        RecordInput::StudySession(StudySessionInput {
            subject_id: Some(subject_id.clone()),
            topic_id: Some(topic_id.clone()),
            started_at: NOW - 20 * MINUTE,
            ended_at: NOW,
            notes: "Practice derivation".into(),
        }),
    );
    let task_id = Uuid::new_v4().to_string();
    db.execute("INSERT INTO tasks (id,title,description,category,priority,created_at,updated_at) VALUES (?1,'Read notes','','','normal',?2,?2)",
        params![task_id,NOW]).unwrap();
    start(
        &db,
        Some(task_id.clone()),
        Some(subject_id.clone()),
        Some(topic_id.clone()),
        None,
    );
    drop(db);
    let db = storage::open(&path).unwrap();
    for time in [NOW + MINUTE, NOW + 2 * MINUTE] {
        focus::update(&db, None, time, focus_days(), 0).unwrap();
    }
    let data = snapshot(&db).unwrap();
    assert_eq!(data.study_sessions.len(), 1);
    assert_eq!(data.study_sessions[0].input.notes, "Practice derivation");
    assert_eq!(data.focus_sessions.len(), 1);
    assert_eq!(data.focus_sessions[0].started_at, Some(NOW));
    assert_eq!(
        data.focus_sessions[0].subject_id.as_deref(),
        Some(subject_id.as_str())
    );
    assert_eq!(
        data.focus_sessions[0].topic_id.as_deref(),
        Some(topic_id.as_str())
    );
    let associated: String = db
        .query_row("SELECT task_id FROM focus_sessions", [], |r| r.get(0))
        .unwrap();
    assert_eq!(associated, task_id);
    drop(db);
    std::fs::remove_file(path).unwrap();
}

fn skill(title: &str, archived: bool) -> RecordInput {
    RecordInput::Skill(SkillInput {
        title: title.into(),
        category: "Music".into(),
        description: String::new(),
        goal: "Play a piece".into(),
        deadline: None,
        weekly_minutes: 60,
        archived,
    })
}

#[test]
fn skill_milestones_practice_and_attachment() {
    let db = storage::open(Path::new(":memory:")).unwrap();
    let skill_id = save(&db, None, skill("Violin", false)).skills.remove(0).id;
    let data = save(&db, Some(skill_id.clone()), skill("Cello", false));
    assert_eq!(data.skills[0].input.title, "Cello");
    let build_milestone = |completed| {
        RecordInput::Milestone(MilestoneInput {
            skill_id: skill_id.clone(),
            title: "First scale".into(),
            target_on: None,
            completed,
            resource: String::new(),
            notes: String::new(),
        })
    };
    let id = save(&db, None, build_milestone(false))
        .milestones
        .remove(0)
        .id;
    let data = save(&db, Some(id), build_milestone(true));
    assert!(data.milestones[0].input.completed);
    save(
        &db,
        None,
        RecordInput::PracticeSession(PracticeSessionInput {
            skill_id: Some(skill_id.clone()),
            started_at: NOW - 30 * MINUTE,
            ended_at: NOW,
            notes: "Scales".into(),
        }),
    );
    start(&db, None, None, None, Some(skill_id.clone()));
    focus::update(&db, None, NOW + MINUTE, focus_days(), 0).unwrap();
    let data = apply(
        &db,
        Action::PracticeReminder {
            id: skill_id.clone(),
            local_date: local_day(&Utc, NOW).unwrap().to_string(),
            local_minute: 1080,
            repeat: "weekly".into(),
            weekdays: 5,
        },
        NOW,
    );
    assert_eq!(data.practice_reminders[0].weekdays, 5);
    assert_eq!(data.focus_sessions[0].duration_minutes, 1);
    assert_eq!(
        data.practice_sessions[0].input.ended_at - data.practice_sessions[0].input.started_at,
        30 * MINUTE
    );

    let cert = || {
        RecordInput::Certificate(CertificateInput {
            skill_id: skill_id.clone(),
            title: "Recital".into(),
            issuer: "School".into(),
            completed_on: "2026-01-01".into(),
            verification: String::new(),
        })
    };
    let action = |name: &str| Action::Save {
        id: None,
        record: cert(),
        attachment: Some(Attachment {
            name: name.into(),
            data: b"%PDF-example".to_vec(),
        }),
        remove_attachment: None,
    };
    assert!(apply_at(&db, action("bad.jpg"), &Utc, NOW).is_err());
    let id = apply(&db, action("recital.pdf"), NOW)
        .certificates
        .remove(0)
        .id;
    assert_eq!(attachment(&db, &id).unwrap().name, "recital.pdf");

    let data = save(&db, Some(skill_id.clone()), skill("Cello", true));
    assert!(data.skills[0].input.archived);
    assert!(data.practice_reminders.is_empty());
    let data = apply(
        &db,
        Action::Delete {
            entity: Entity::Skill,
            id: skill_id,
        },
        NOW,
    );
    assert!(data.skills.is_empty());
    assert!(data.certificates.is_empty());
    assert!(data.practice_sessions[0].input.skill_id.is_none());
}

#[test]
fn migrates_v3_without_changing_existing_focus_or_reminder_records() {
    let path = std::env::temp_dir().join(format!("ta-da-upgrade-test-{}.sqlite3", Uuid::new_v4()));
    let old = Connection::open(&path).unwrap();
    for migration in [
        include_str!("../../migrations/001_foundation.sql"),
        include_str!("../../migrations/002_star_garden.sql"),
        include_str!("../../migrations/003_reminders.sql"),
    ] {
        old.execute_batch(migration).unwrap();
    }
    old.pragma_update(None, "user_version", 3).unwrap();
    let focus_id = Uuid::new_v4().to_string();
    old.execute(
        "INSERT INTO focus_sessions (id,duration_minutes,completed_at) VALUES (?1,25,?2)",
        params![focus_id, NOW],
    )
    .unwrap();
    reminders::save_learning(
        &old,
        None,
        "Reading".into(),
        "daily".into(),
        "2026-11-10".into(),
        1080,
        0,
        &Utc,
        NOW,
    )
    .unwrap();
    drop(old);

    let db = storage::open(&path).unwrap();
    let row: (i64, Option<String>) = db
        .query_row(
            "SELECT duration_minutes,subject_id FROM focus_sessions WHERE id=?1",
            [&focus_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap();
    assert_eq!(row, (25, None));
    assert_eq!(
        db.query_row(
            "SELECT count(*) FROM reminders WHERE title='Reading'",
            [],
            |r| r.get::<_, i64>(0)
        )
        .unwrap(),
        1
    );
    assert!(
        db.pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))
            .unwrap()
            >= 4
    );
    assert!(snapshot(&db).unwrap().focus_sessions.is_empty());
    drop(db);
    std::fs::remove_file(path).unwrap();
}
