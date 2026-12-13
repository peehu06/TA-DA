use crate::{
    backup,
    database_protection::{self, KeySource},
    storage::StorageError,
};
use rusqlite::{Connection, OpenFlags};
use std::{
    error::Error,
    fs,
    io::{self, Read},
    path::Path,
};

pub(super) fn copy_workspace(
    source: &Path,
    target: &Path,
    key: &KeySource,
) -> Result<(), Box<dyn Error>> {
    if matches!(key, KeySource::Legacy) {
        return Err("Configure the shared database key before importing records.".into());
    }
    if target.exists() {
        return Err(
            "Choose a new destination directory so no shared workspace is overwritten.".into(),
        );
    }
    let source = source.canonicalize()?;
    let mut header = [0; 16];
    fs::File::open(source.join("ta-da.sqlite3"))?.read_exact(&mut header)?;
    if &header != b"SQLite format 3\0" {
        return Err(
            "Use a password-protected TA-DA backup to transfer an encrypted Windows workspace."
                .into(),
        );
    }
    let original = Connection::open_with_flags(
        source.join("ta-da.sqlite3"),
        OpenFlags::SQLITE_OPEN_READ_ONLY,
    )?;
    original.pragma_update(None, "trusted_schema", false)?;
    let parent = target
        .parent()
        .filter(|path| !path.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let stage = tempfile::Builder::new()
        .prefix(".ta-da-import-")
        .tempdir_in(parent)?;
    let redact = |error: StorageError| io::Error::other(error.for_ui());
    let snapshot = backup::snapshot(&original).map_err(redact)?;
    let upgraded = backup::upgrade_snapshot(&snapshot).map_err(redact)?;
    let source_db = backup::in_memory(&upgraded).map_err(redact)?;
    let media = backup::legacy_media(&source_db, &source).map_err(redact)?;
    let database = stage.path().join("ta-da.sqlite3");
    {
        let mut imported = database_protection::connect(&database, key, false).map_err(redact)?;
        backup::replace(&mut imported, &upgraded, &media).map_err(redact)?;
        backup::check_database(&imported).map_err(redact)?;
    }
    if target.exists() {
        return Err("The destination was created during import. Choose another directory.".into());
    }
    fs::rename(stage.path(), target)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    #[test]
    fn imports_a_copy_without_overwriting_source_or_destination() {
        let root = std::env::temp_dir().join(format!("ta-da-import-test-{}", Uuid::new_v4()));
        let desktop = root.join("desktop");
        let shared = root.join("shared");
        fs::create_dir_all(&desktop).unwrap();
        let local = crate::storage::open(&desktop.join("ta-da.sqlite3")).unwrap();
        local
            .execute(
                "UPDATE preferences SET display_name='Shared test' WHERE id=1",
                [],
            )
            .unwrap();
        local
            .execute(
                "INSERT INTO comfort_journal(id,title,body,mood,source,created_at,updated_at)
                 VALUES('synthetic-private-journal','Synthetic fixture','Synthetic restricted journal sentinel','low','journal',1,2)",
                [],
            )
            .unwrap();
        let image = Uuid::new_v4();
        let board = Uuid::new_v4();
        let file_name = format!("{image}.png");
        let media = desktop.join("dreamscape-media");
        fs::create_dir(&media).unwrap();
        image::RgbaImage::new(1, 1)
            .save(media.join(&file_name))
            .unwrap();
        let photo = fs::read(media.join(&file_name)).unwrap();
        local
            .execute(
                "INSERT INTO dream_boards(id,title,description,background,accent,gradient,stars,guides,created_at,updated_at)
                 VALUES(?1,'Synthetic board','Synthetic transfer fixture','#211832','#634680',1,1,0,1,2)",
                [board.to_string()],
            )
            .unwrap();
        let activity = crate::storage::open_activity(&desktop.join("pc-activity.sqlite3")).unwrap();
        activity
            .execute(
                "INSERT INTO activity_goals(id,title) VALUES('fixture','Private goal')",
                [],
            )
            .unwrap();
        local.execute(
            "INSERT INTO dream_assets(id,file_name,name,width,height,created_at) VALUES(?1,?2,'Fixture',1,1,1)",
            rusqlite::params![image.to_string(), file_name],
        ).unwrap();
        local
            .execute(
                "INSERT INTO dream_board_assets(board_id,asset_id) VALUES(?1,?2)",
                rusqlite::params![board.to_string(), image.to_string()],
            )
            .unwrap();
        use std::fmt::Write;
        let mut hex = crate::protection::Secret::new(String::new());
        for byte in crate::protection::random_key().unwrap().iter() {
            write!(hex, "{byte:02x}").unwrap();
        }
        let key = KeySource::Server(std::sync::Arc::new(hex));
        copy_workspace(&desktop, &shared, &key).unwrap();
        assert!(!shared.join("pc-activity.sqlite3").exists());
        assert!(desktop.join("pc-activity.sqlite3").exists());
        assert!(!shared.join("dreamscape-media").exists());
        assert!(copy_workspace(&desktop, &shared, &key).is_err());
        let path = shared.join("ta-da.sqlite3");
        assert!(!fs::read(&path).unwrap().starts_with(b"SQLite format 3\0"));
        let server = database_protection::connect(&path, &key, false).unwrap();
        let uploaded: Vec<u8> = server
            .query_row("SELECT png FROM dream_asset_blobs", [], |r| r.get(0))
            .unwrap();
        assert_eq!(uploaded, photo);
        use sha2::{Digest, Sha256};
        assert_eq!(Sha256::digest(&uploaded), Sha256::digest(&photo));
        assert_eq!(
            server
                .query_row(
                    "SELECT count(*) FROM dream_board_assets WHERE board_id=?1 AND asset_id=?2",
                    rusqlite::params![board.to_string(), image.to_string()],
                    |row| row.get::<_, i64>(0),
                )
                .unwrap(),
            1
        );
        assert_eq!(
            server
                .query_row(
                    "SELECT body FROM comfort_journal WHERE id='synthetic-private-journal'",
                    [],
                    |row| row.get::<_, String>(0),
                )
                .unwrap(),
            "Synthetic restricted journal sentinel"
        );
        let name: String = server
            .query_row(
                "SELECT display_name FROM preferences WHERE id=1",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(name, "Shared test");
        server
            .execute(
                "UPDATE preferences SET display_name='Changed' WHERE id=1",
                [],
            )
            .unwrap();
        let original: String = local
            .query_row(
                "SELECT display_name FROM preferences WHERE id=1",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(original, "Shared test");
        drop(local);
        drop(activity);
        drop(server);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn failed_legacy_import_cleans_staging_and_keeps_the_source_readable() {
        let root = std::env::temp_dir().join(format!("ta-da-import-failure-{}", Uuid::new_v4()));
        let desktop = root.join("desktop");
        let shared = root.join("shared");
        fs::create_dir_all(&desktop).unwrap();
        let source_path = desktop.join("ta-da.sqlite3");
        let source = crate::storage::open(&source_path).unwrap();
        let asset_id = Uuid::new_v4().to_string();
        let file_name = format!("{asset_id}.png");
        source
            .execute(
                "INSERT INTO dream_assets(id,file_name,name,width,height,created_at) VALUES(?1,?2,'Synthetic missing media',1,1,1)",
                rusqlite::params![asset_id, file_name],
            )
            .unwrap();
        drop(source);

        use std::fmt::Write;
        let mut hex = crate::protection::Secret::new(String::new());
        for byte in crate::protection::random_key().unwrap().iter() {
            write!(hex, "{byte:02x}").unwrap();
        }
        let key = KeySource::Server(std::sync::Arc::new(hex));
        assert!(copy_workspace(&desktop, &shared, &key).is_err());
        assert!(!shared.exists());
        assert!(source_path.is_file());
        let stage_remains = fs::read_dir(&root)
            .unwrap()
            .filter_map(Result::ok)
            .any(|entry| {
                entry
                    .file_name()
                    .to_string_lossy()
                    .starts_with(".ta-da-import-")
            });
        assert!(!stage_remains);
        assert_eq!(
            crate::storage::open(&source_path)
                .unwrap()
                .query_row(
                    "SELECT file_name FROM dream_assets WHERE id=?1",
                    [asset_id],
                    |row| row.get::<_, String>(0),
                )
                .unwrap(),
            file_name
        );
        fs::remove_dir_all(root).unwrap();
    }
}
