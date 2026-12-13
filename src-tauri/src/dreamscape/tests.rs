use super::*;
use base64::{Engine, engine::general_purpose::STANDARD};
use chrono::Utc;
use image::{DynamicImage, ImageFormat};
use serde_json::json;
use std::{fs, io::Cursor, path::PathBuf};

struct Scratch(PathBuf);
impl Scratch {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!("ta-da-dreamscape-{}", Uuid::new_v4()));
        fs::create_dir(&dir).unwrap();
        Self(dir)
    }
}
impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn new(db: &Connection, folder: &Path, title: &str, template: &str) -> String {
    update(
        db,
        folder,
        Some(Action::CreateBoard {
            id: None,
            title: title.into(),
            description: "My plans".into(),
            template: template.into(),
        }),
    )
    .unwrap()
    .selected
    .unwrap()
}
fn png(width: u32, height: u32) -> Vec<u8> {
    let mut buffer = Cursor::new(vec![]);
    DynamicImage::new_rgba8(width, height)
        .write_to(&mut buffer, ImageFormat::Png)
        .unwrap();
    buffer.into_inner()
}
fn raw_board(db: &Connection, id: &str) -> Board {
    snapshot(db)
        .unwrap()
        .boards
        .into_iter()
        .find(|row| row.id == id)
        .unwrap()
}
fn sample(content: Content) -> Item {
    Item {
        id: Uuid::new_v4().to_string(),
        x: 183.,
        y: 161.,
        width: 480.,
        height: 270.,
        rotation: 14.,
        content,
        link: None,
    }
}

#[test]
fn boards_edit_duplicate_archive_restore_and_delete() {
    let base = Scratch::new();
    let db = storage::open(&base.0.join("local.sqlite3")).unwrap();
    let id = new(&db, &base.0, "Season of ideas", "moonlit");
    let first = raw_board(&db, &id);
    assert_eq!(first.layout.items.len(), 4);
    update(
        &db,
        &base.0,
        Some(Action::EditBoard {
            id: id.clone(),
            title: "New plans".into(),
            description: "Shall make space".into(),
        }),
    )
    .unwrap();
    let copy = update(
        &db,
        &base.0,
        Some(Action::Duplicate {
            id: id.clone(),
            new_id: None,
        }),
    )
    .unwrap()
    .selected
    .unwrap();
    let duplicate = raw_board(&db, &copy);
    assert_eq!(duplicate.title, "New plans copy");
    assert_ne!(duplicate.layout.items[0].id, first.layout.items[0].id);
    assert_eq!(
        duplicate.layout.items[0].content,
        first.layout.items[0].content
    );
    update(
        &db,
        &base.0,
        Some(Action::Archive {
            id: id.clone(),
            archived: true,
        }),
    )
    .unwrap();
    assert!(save_layout(&db, &id, 0, first.layout.clone()).is_err());
    assert!(raw_board(&db, &id).archived_at.is_some());
    update(
        &db,
        &base.0,
        Some(Action::Archive {
            id: id.clone(),
            archived: false,
        }),
    )
    .unwrap();
    update(&db, &base.0, Some(Action::DeleteBoard { id })).unwrap();
    assert_eq!(snapshot(&db).unwrap().boards.len(), 1);
    assert!(raw_board(&db, &copy).archived_at.is_none());
}

#[test]
fn scrapbook_templates_are_editable_and_favorites_persist() {
    let base = Scratch::new();
    let db = storage::open(&base.0.join("local.sqlite3")).unwrap();
    let templates = [
        "futureEra",
        "academicDreams",
        "careerVision",
        "littleThings",
        "peacefulLife",
        "creativeGoals",
        "blank",
    ];
    let mut ids = Vec::new();
    for template in templates {
        let id = new(&db, &base.0, template, template);
        let row = raw_board(&db, &id);
        assert!(!row.favorite);
        if template == "blank" {
            assert!(row.layout.items.is_empty());
        } else {
            assert!(row.layout.items.len() >= 4);
        }
        ids.push(id);
    }
    update(
        &db,
        &base.0,
        Some(Action::Favorite {
            id: ids[0].clone(),
            favorite: true,
        }),
    )
    .unwrap();
    assert!(raw_board(&db, &ids[0]).favorite);
    let copy = update(
        &db,
        &base.0,
        Some(Action::Duplicate {
            id: ids[0].clone(),
            new_id: None,
        }),
    )
    .unwrap()
    .selected
    .unwrap();
    assert!(!raw_board(&db, &copy).favorite);
}

#[test]
fn validates_and_references_local_images_across_copies_and_cleanup() {
    let base = Scratch::new();
    let db = storage::open(&base.0.join("local.sqlite3")).unwrap();
    let id = new(&db, &base.0, "Photos", "blank");
    let payload = STANDARD.encode(png(6, 12));
    assert!(import_image(&db, &base.0, &id, "photo.jpg", &payload).is_err());
    assert!(import_image(&db, &base.0, &id, "folder/photo.png", &payload).is_err());
    assert!(
        import_image(
            &db,
            &base.0,
            &id,
            "photo.png",
            &STANDARD.encode(png(4097, 1))
        )
        .is_err()
    );
    assert!(import_image(&db, &base.0, &id, "photo.png", "bad payload").is_err());
    let photo = import_image(&db, &base.0, &id, "photo.png", &payload).unwrap();
    assert_eq!((photo.width, photo.height), (6, 12));
    let file = base
        .0
        .join("dreamscape-media")
        .join(format!("{}.png", photo.id));
    assert!(!file.exists());
    assert_eq!(
        image::load_from_memory(&asset_bytes(&db, &base.0, &photo.id).unwrap())
            .unwrap()
            .width(),
        6
    );
    assert!(asset_bytes(&db, &base.0, "../photo").is_err());
    let mut layout = raw_board(&db, &id).layout;
    layout.items.push(sample(Content::Image {
        asset_id: photo.id.clone(),
        zoom: 1.7,
        crop_x: 0.3,
        crop_y: 0.8,
    }));
    save_layout(&db, &id, 0, layout).unwrap();
    update(
        &db,
        &base.0,
        Some(Action::Cover {
            id: id.clone(),
            asset_id: Some(photo.id.clone()),
        }),
    )
    .unwrap();
    assert!(
        update(
            &db,
            &base.0,
            Some(Action::RemoveAsset {
                id: id.clone(),
                asset_id: photo.id.clone()
            })
        )
        .is_err()
    );
    let copy = update(
        &db,
        &base.0,
        Some(Action::Duplicate {
            id: id.clone(),
            new_id: None,
        }),
    )
    .unwrap()
    .selected
    .unwrap();
    assert_eq!(
        raw_board(&db, &copy).cover_asset_id.as_deref(),
        Some(photo.id.as_str())
    );
    update(&db, &base.0, Some(Action::DeleteBoard { id })).unwrap();
    assert!(asset_bytes(&db, &base.0, &photo.id).is_ok());
    update(&db, &base.0, Some(Action::DeleteBoard { id: copy })).unwrap();
    assert!(!file.exists());
}

#[test]
fn imports_extensionless_images_and_jfif_without_trusting_extensions() {
    let base = Scratch::new();
    let db = storage::open(&base.0.join("local.sqlite3")).unwrap();
    let id = new(&db, &base.0, "Photos", "blank");
    let mut jpeg = std::io::Cursor::new(Vec::new());
    image::DynamicImage::new_rgb8(15, 9)
        .write_to(&mut jpeg, image::ImageFormat::Jpeg)
        .unwrap();
    let jpeg = STANDARD.encode(jpeg.into_inner());
    let png = STANDARD.encode(png(6, 12));
    for (name, payload, dimensions) in [
        ("Camera photo", &png, (6, 12)),
        ("Desk.JFIF", &jpeg, (15, 9)),
    ] {
        let asset = import_image(&db, &base.0, &id, name, payload).unwrap();
        assert_eq!((asset.width, asset.height), dimensions);
        assert_eq!(asset.name, name);
    }
    assert!(import_image(&db, &base.0, &id, "not-a-jpeg.jfif", &png).is_err());
    assert!(
        import_image(
            &db,
            &base.0,
            &id,
            "bodyless",
            &STANDARD.encode(b"plain text")
        )
        .is_err()
    );
}

#[test]
fn layouts_are_versioned_and_persist_positions_stickers_text_and_links() {
    let base = Scratch::new();
    let db = storage::open(&base.0.join("local.sqlite3")).unwrap();
    let id = new(&db, &base.0, "Learning", "blank");
    let skill = Uuid::new_v4().to_string();
    db.execute(
        "INSERT INTO skills(id,title,category,description,goal,weekly_minutes,archived)
        VALUES(?1,'Cello','Music','','Finish a short piece',60,0)",
        [&skill],
    )
    .unwrap();
    let mut layout = raw_board(&db, &id).layout;
    layout.appearance.guides = true;
    let mut item = sample(Content::Text {
        text: "My first song".into(),
        font: "sans".into(),
        size: 60,
        color: "#fff0ed".into(),
        align: "center".into(),
    });
    item.link = Some(Link {
        kind: LinkKind::Goal,
        id: skill.clone(),
    });
    layout.items.push(item);
    layout.items.push(sample(Content::Sticker {
        sticker: "moon".into(),
        color: "#dbc0fc".into(),
    }));
    let saved = save_layout(&db, &id, 0, layout.clone()).unwrap();
    assert_eq!(saved.revision, 1);
    assert_eq!(saved.layout, layout);
    assert!(save_layout(&db, &id, 0, layout.clone()).is_err());
    let mut invalid = layout.clone();
    invalid.items[0].x = 9000.;
    assert!(save_layout(&db, &id, 1, invalid).is_err());
    drop(db);
    let db = storage::open(&base.0.join("local.sqlite3")).unwrap();
    assert_eq!(raw_board(&db, &id).layout, layout);
    db.execute("DELETE FROM skills WHERE id=?1", [skill])
        .unwrap();
    assert!(raw_board(&db, &id).layout.items[0].link.is_none());
}

#[test]
fn future_letters_keep_private_text_out_of_reminders() {
    let db = storage::open(Path::new(":memory:")).unwrap();
    let now = 1_790_000_000_000;
    let edit = |id| Action::SaveLetter {
        id,
        title: "Private title".into(),
        body: "A **private** message".into(),
        written_on: "2026-09-01".into(),
        read_on: Some("2099-11-20".into()),
        reminder_minute: Some(1020),
    };
    mutate(&db, edit(None), &Utc, now).unwrap();
    let letters = snapshot(&db).unwrap().letters;
    let id = letters[0].id.clone();
    let reminder = letters[0].reminder_id.clone().unwrap();
    mutate(&db, edit(Some(id.clone())), &Utc, now).unwrap();
    assert_eq!(
        snapshot(&db).unwrap().letters[0].reminder_id.as_deref(),
        Some(reminder.as_str())
    );
    let title: String = db
        .query_row(
            "SELECT title FROM reminders WHERE id=?1",
            [&reminder],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(title, "Revisit a Dreamscape letter");
    mutate(&db, Action::DeleteLetter { id }, &Utc, now).unwrap();
    assert!(snapshot(&db).unwrap().letters.is_empty());
    let next: Option<i64> = db
        .query_row(
            "SELECT next_at FROM reminders WHERE id=?1",
            [reminder],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(next, None);
}

#[test]
fn connected_snapshot_excludes_private_letters_and_board_requests_are_revision_checked() {
    let base = Scratch::new();
    let db = storage::open(&base.0.join("local.sqlite3")).unwrap();
    mutate(
        &db,
        Action::SaveLetter {
            id: None,
            title: "A private local title".into(),
            body: "Never send this note to another workspace".into(),
            written_on: "2026-01-01".into(),
            read_on: None,
            reminder_minute: None,
        },
        &Utc,
        1_800_000_000_000,
    )
    .unwrap();

    let snapshot = connected_snapshot(&db).unwrap();
    assert_eq!(snapshot["letters"], json!([]));
    let serialized = snapshot.to_string();
    assert!(!serialized.contains("A private local title"));
    assert!(!serialized.contains("Never send this note"));

    let board_id = Uuid::new_v4().to_string();
    let request_id = Uuid::new_v4().to_string();
    let revision = snapshot["revision"].as_str().unwrap().to_owned();
    let action = json!({
        "type":"createBoard",
        "id":board_id,
        "title":"Connected synthetic board",
        "description":"Created in the remote workspace only",
        "template":"blank"
    });
    let first =
        connected_update(&db, action.clone(), revision.clone(), request_id.clone()).unwrap();
    let replay = connected_update(&db, action, revision, request_id).unwrap();
    assert_eq!(first["selected"], board_id);
    assert_eq!(replay["selected"], board_id);
    assert_eq!(replay["data"]["letters"], json!([]));
    assert_eq!(
        db.query_row("SELECT count(*) FROM dream_boards", [], |row| row
            .get::<_, i64>(0))
            .unwrap(),
        1
    );

    let current = replay["data"]["revision"].as_str().unwrap().to_owned();
    let blocked = json!({
        "type":"saveLetter","id":null,"title":"Private",
        "body":"must remain local","writtenOn":"2026-01-01",
        "readOn":null,"reminderMinute":null
    });
    assert!(connected_update(&db, blocked, current, Uuid::new_v4().to_string()).is_err());
}

#[test]
fn connected_two_clients_preserve_drafts_by_rejecting_stale_metadata_writes() {
    let base = Scratch::new();
    let path = base.0.join("shared.sqlite3");
    let first_client = storage::open(&path).unwrap();
    let second_client = storage::open(&path).unwrap();
    let revision = connected_snapshot(&first_client).unwrap()["revision"]
        .as_str()
        .unwrap()
        .to_owned();
    let board_id = Uuid::new_v4().to_string();
    let created = connected_update(
        &first_client,
        json!({
            "type":"createBoard","id":board_id,"title":"Shared board",
            "description":"Client one","template":"blank"
        }),
        revision.clone(),
        Uuid::new_v4().to_string(),
    )
    .unwrap();
    let stale_write = connected_update(
        &second_client,
        json!({
            "type":"editBoard","id":board_id,"title":"Stale overwrite",
            "description":"Client two"
        }),
        revision,
        Uuid::new_v4().to_string(),
    );
    assert!(stale_write.is_err());
    assert_eq!(
        board(&first_client, created["selected"].as_str().unwrap())
            .unwrap()
            .title,
        "Shared board"
    );
}

#[test]
fn connected_image_upload_is_bounded_atomic_and_idempotent() {
    let base = Scratch::new();
    let db = storage::open(&base.0.join("local.sqlite3")).unwrap();
    let board_id = Uuid::new_v4().to_string();
    let request_id = Uuid::new_v4().to_string();
    let create = json!({
        "type":"createBoard","id":board_id,"title":"Media board",
        "description":"Synthetic test","template":"blank"
    });
    let revision = connected_snapshot(&db).unwrap()["revision"]
        .as_str()
        .unwrap()
        .to_owned();
    let created = connected_update(&db, create, revision, request_id).unwrap();
    let board_id = created["selected"].as_str().unwrap().to_owned();
    let revision = created["data"]["revision"].as_str().unwrap().to_owned();
    let asset_id = Uuid::new_v4().to_string();
    let payload = STANDARD.encode(png(8, 5));
    let request_id = Uuid::new_v4().to_string();
    let first = connected_import_image(
        &db,
        &base.0,
        &board_id,
        &asset_id,
        "synthetic.png",
        &payload,
        revision.clone(),
        request_id.clone(),
    )
    .unwrap();
    let replay = connected_import_image(
        &db,
        &base.0,
        &board_id,
        &asset_id,
        "synthetic.png",
        &payload,
        revision,
        request_id.clone(),
    )
    .unwrap();
    assert_eq!(first["asset"]["id"], asset_id);
    assert_eq!(replay["asset"]["id"], asset_id);
    assert_eq!(
        db.query_row("SELECT count(*) FROM dream_assets", [], |row| row
            .get::<_, i64>(0))
            .unwrap(),
        1
    );
    assert!(
        !connected_asset_bytes(&db, &base.0, &asset_id)
            .unwrap()
            .is_empty()
    );

    db.execute_batch(
        "CREATE TEMP TRIGGER abort_synthetic_media_receipt BEFORE INSERT ON academic_requests BEGIN SELECT RAISE(ABORT,'synthetic interruption'); END;",
    )
    .unwrap();
    let interrupted_asset = Uuid::new_v4().to_string();
    assert!(
        connected_import_image(
            &db,
            &base.0,
            &board_id,
            &interrupted_asset,
            "interrupted.png",
            &STANDARD.encode(png(3, 7)),
            replay["revision"].as_str().unwrap().into(),
            Uuid::new_v4().to_string(),
        )
        .is_err()
    );
    assert_eq!(
        db.query_row(
            "SELECT count(*) FROM dream_assets WHERE id=?1",
            [&interrupted_asset],
            |row| row.get::<_, i64>(0),
        )
        .unwrap(),
        0
    );
    db.execute_batch("DROP TRIGGER abort_synthetic_media_receipt;")
        .unwrap();

    let tampered_retry = connected_import_image(
        &db,
        &base.0,
        &board_id,
        &asset_id,
        "synthetic.png",
        &STANDARD.encode(png(9, 5)),
        created["data"]["revision"].as_str().unwrap().to_owned(),
        request_id,
    );
    assert!(tampered_retry.is_err());
}

#[test]
fn connected_media_cleanup_is_scoped_to_the_explicitly_changed_board() {
    let base = Scratch::new();
    let db = storage::open(&base.0.join("local.sqlite3")).unwrap();
    let create_board = |title: &str| {
        let revision = connected_snapshot(&db).unwrap()["revision"]
            .as_str()
            .unwrap()
            .to_owned();
        let id = Uuid::new_v4().to_string();
        connected_update(
            &db,
            json!({
                "type":"createBoard","id":id,"title":title,
                "description":"Synthetic media cleanup test","template":"blank"
            }),
            revision,
            Uuid::new_v4().to_string(),
        )
        .unwrap()["selected"]
            .as_str()
            .unwrap()
            .to_owned()
    };
    let first_board = create_board("Synthetic first board");
    let second_board = create_board("Synthetic second board");
    let revision = connected_snapshot(&db).unwrap()["revision"]
        .as_str()
        .unwrap()
        .to_owned();
    let asset_id = Uuid::new_v4().to_string();
    connected_import_image(
        &db,
        &base.0,
        &first_board,
        &asset_id,
        "synthetic.png",
        &STANDARD.encode(png(8, 5)),
        revision,
        Uuid::new_v4().to_string(),
    )
    .unwrap();

    // Synthetic shared reference: removing it from one board must keep the
    // asset while another board still references it.
    db.execute(
        "INSERT INTO dream_board_assets(board_id,asset_id) VALUES(?1,?2)",
        rusqlite::params![second_board, asset_id],
    )
    .unwrap();
    let unrelated_orphan = Uuid::new_v4().to_string();
    db.execute(
        "INSERT INTO dream_assets VALUES(?1,?2,?3,?4,?5,?6)",
        rusqlite::params![
            unrelated_orphan,
            format!("{unrelated_orphan}.png"),
            "unrelated-synthetic.png",
            8,
            5,
            storage::now().unwrap()
        ],
    )
    .unwrap();
    db.execute(
        "INSERT INTO dream_asset_blobs VALUES(?1,?2)",
        rusqlite::params![unrelated_orphan, png(8, 5)],
    )
    .unwrap();

    let revision = connected_snapshot(&db).unwrap()["revision"]
        .as_str()
        .unwrap()
        .to_owned();
    connected_update(
        &db,
        json!({"type":"removeAsset","id":first_board,"assetId":asset_id}),
        revision,
        Uuid::new_v4().to_string(),
    )
    .unwrap();
    assert_eq!(
        db.query_row(
            "SELECT count(*) FROM dream_assets WHERE id=?1",
            [&asset_id],
            |row| row.get::<_, i64>(0),
        )
        .unwrap(),
        1
    );
    assert_eq!(
        db.query_row(
            "SELECT count(*) FROM dream_assets WHERE id=?1",
            [&unrelated_orphan],
            |row| row.get::<_, i64>(0),
        )
        .unwrap(),
        1
    );

    let revision = connected_snapshot(&db).unwrap()["revision"]
        .as_str()
        .unwrap()
        .to_owned();
    connected_update(
        &db,
        json!({"type":"deleteBoard","id":second_board}),
        revision,
        Uuid::new_v4().to_string(),
    )
    .unwrap();
    assert_eq!(
        db.query_row(
            "SELECT count(*) FROM dream_assets WHERE id=?1",
            [&asset_id],
            |row| row.get::<_, i64>(0),
        )
        .unwrap(),
        0
    );
    assert_eq!(
        db.query_row(
            "SELECT count(*) FROM dream_assets WHERE id=?1",
            [&unrelated_orphan],
            |row| row.get::<_, i64>(0),
        )
        .unwrap(),
        1,
        "unrelated legacy orphans must not be swept during a board deletion"
    );
    assert!(connected_asset_bytes(&db, &base.0, "../outside.png").is_err());
}

#[test]
fn export_validates_png_resolution_and_selected_path() {
    let base = Scratch::new();
    let png = png(1600, 1000);
    assert_eq!(media::export_bytes(&STANDARD.encode(&png)).unwrap(), png);
    assert!(media::export_bytes(&STANDARD.encode(super::tests::png(150, 100))).is_err());
    assert!(media::export_bytes(&STANDARD.encode(b"not a PNG")).is_err());
    assert!(media::write_export(Path::new("relative.png"), &png).is_err());
    assert!(media::write_export(&base.0.join("unsafe.exe"), &png).is_err());
    let path = base.0.join("chosen.png");
    media::write_export(&path, &png).unwrap();
    assert_eq!(fs::read(path).unwrap(), png);
}
