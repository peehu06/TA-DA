#[cfg(any(feature = "sync-server", test))]
use crate::protection::Secret;
use crate::{
    backup,
    protection::DataKey,
    storage::{self, Result, StorageError},
};
use rusqlite::{Connection, OpenFlags};
use std::{fs, io::Read, path::Path};
use zeroize::Zeroizing;

const LOCKED: StorageError = StorageError::Message(
    "The database encryption key is unavailable or did not unlock this workspace.",
);
const FILE: StorageError = StorageError::Message(
    "Could not safely replace the database. The original or its encrypted recovery backup is still available.",
);
const HEADER: &[u8; 16] = b"SQLite format 3\0";

#[derive(Clone)]
pub(crate) enum KeySource {
    Legacy,
    #[cfg(all(feature = "desktop", windows))]
    Windows,
    #[cfg(any(feature = "sync-server", test))]
    Server(std::sync::Arc<Secret>),
}

impl KeySource {
    fn configured(&self) -> bool {
        !matches!(self, Self::Legacy)
    }

    pub(crate) fn key(&self, _path: &Path, _allow_create: bool) -> Result<DataKey> {
        match self {
            Self::Legacy => Err(LOCKED),
            #[cfg(all(feature = "desktop", windows))]
            Self::Windows => windows_key(_path, _allow_create),
            #[cfg(any(feature = "sync-server", test))]
            Self::Server(hex) => parse_hex(hex),
        }
    }
}

#[cfg(any(feature = "sync-server", test))]
fn parse_hex(hex: &str) -> Result<DataKey> {
    if hex.len() != 64 || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(LOCKED);
    }
    let mut key = Zeroizing::new([0; 32]);
    for (i, byte) in key.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&hex[i * 2..i * 2 + 2], 16).map_err(|_| LOCKED)?;
    }
    Ok(key)
}

#[cfg(feature = "sync-server")]
pub(crate) fn server_source(public: &Path, data: &Path) -> std::result::Result<KeySource, String> {
    let Some(path) = std::env::var_os("TA_DA_SYNC_DATABASE_KEY_FILE") else {
        return Ok(KeySource::Legacy);
    };
    let path = std::path::PathBuf::from(path);
    if !path.is_absolute() {
        return Err("TA_DA_SYNC_DATABASE_KEY_FILE must be an absolute path.".into());
    }
    let path = path
        .canonicalize()
        .map_err(|_| "Could not locate the protected workspace key file.")?;
    if path.starts_with(public) || path.starts_with(data) {
        return Err(
            "Keep the database key outside the served web folder and workspace data folder.".into(),
        );
    }
    let mut source = Secret::new(String::new());
    fs::File::open(path)
        .and_then(|f| f.take(1025).read_to_string(&mut source))
        .map_err(|_| "Could not read the protected workspace key file.")?;
    let secret = Secret::new(source.trim().to_owned());
    parse_hex(&secret).map_err(StorageError::for_ui)?;
    Ok(KeySource::Server(std::sync::Arc::new(secret)))
}

fn on_disk(path: &Path) -> Result<Option<bool>> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.file_type().is_file() => {
            if metadata.len() < HEADER.len() as u64 {
                return Err(LOCKED);
            }
            let mut prefix = [0; 16];
            fs::File::open(path)
                .and_then(|mut f| f.read_exact(&mut prefix))
                .map_err(|_| FILE)?;
            Ok(Some(&prefix != HEADER))
        }
        Ok(_) => Err(FILE),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(_) => Err(FILE),
    }
}

fn unlock(db: &Connection, key: &DataKey) -> Result<()> {
    let mut raw = Zeroizing::new(String::from("x'"));
    for byte in key.iter() {
        use std::fmt::Write;
        let _ = write!(raw, "{byte:02x}");
    }
    raw.push('\'');
    // sqlite3_key copies the key and must be called before any page reads.
    let result =
        unsafe { rusqlite::ffi::sqlite3_key(db.handle(), raw.as_ptr().cast(), raw.len() as i32) };
    if result != rusqlite::ffi::SQLITE_OK {
        return Err(LOCKED);
    }
    let version: String = db
        .pragma_query_value(None, "cipher_version", |r| r.get(0))
        .map_err(|_| LOCKED)?;
    if version.is_empty() {
        return Err(LOCKED);
    }
    db.query_row("SELECT count(*) FROM sqlite_schema", [], |_r| Ok(()))
        .map_err(|_| LOCKED)
}

fn initialize(db: Connection, activity: bool) -> Result<Connection> {
    db.pragma_update(None, "temp_store", "MEMORY")?;
    storage::migrate(db, activity)
}

pub(crate) fn connect(path: &Path, source: &KeySource, activity: bool) -> Result<Connection> {
    let existing = on_disk(path)?;
    let keyed = match existing {
        Some(keyed) => keyed,
        None => source.configured(),
    };
    let key = keyed
        .then(|| source.key(path, existing.is_none()))
        .transpose()?;
    if existing.is_none()
        && let Some(key) = key.as_ref()
    {
        let parent = path.parent().ok_or(FILE)?;
        let stage = tempfile::Builder::new()
            .prefix(".tada-new-")
            .tempfile_in(parent)
            .map_err(|_| FILE)?
            .into_temp_path();
        {
            let db = Connection::open(&stage)?;
            unlock(&db, key)?;
            let db = initialize(db, activity)?;
            backup::check_database(&db)?;
        }
        stage.persist_noclobber(path).map_err(|_| FILE)?;
    }
    let db = Connection::open(path)?;
    if let Some(key) = key.as_ref() {
        unlock(&db, key)?;
    }
    initialize(db, activity)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Status {
    pub(crate) encrypted: bool,
    pub(crate) upgrade_available: bool,
    legacy_media_files: usize,
}

pub(crate) fn status(path: &Path, source: &KeySource) -> Result<Status> {
    let encrypted = on_disk(path)?.unwrap_or(source.configured());
    Ok(Status {
        encrypted,
        upgrade_available: !encrypted && source.configured(),
        legacy_media_files: if path.file_name().is_some_and(|name| name == "ta-da.sqlite3") {
            path.parent()
                .and_then(|root| fs::read_dir(root.join("dreamscape-media")).ok())
                .map_or(0, |items| {
                    items
                        .flatten()
                        .filter(|entry| {
                            entry
                                .path()
                                .extension()
                                .is_some_and(|ext| ext.eq_ignore_ascii_case("png"))
                        })
                        .count()
                })
        } else {
            0
        },
    })
}

pub(crate) fn upgrade(
    slot: &mut Option<Connection>,
    path: &Path,
    source: &KeySource,
    activity: bool,
    save_recovery: impl FnOnce(&Connection) -> Result<String>,
) -> Result<Option<String>> {
    if !status(path, source)?.upgrade_available {
        return if status(path, source)?.encrypted {
            Ok(None)
        } else {
            Err(LOCKED)
        };
    }
    if slot.is_none() {
        *slot = Some(connect(path, source, activity)?);
    }
    let old = slot.as_mut().ok_or(FILE)?;
    let key = source.key(path, true)?;
    let recovery = save_recovery(old)?;
    let parent = path.parent().ok_or(FILE)?;
    let stage = tempfile::Builder::new()
        .prefix(".tada-cipher-")
        .tempfile_in(parent)
        .map_err(|_| FILE)?
        .into_temp_path();
    let snapshot = backup::snapshot(old)?;
    let photos = if activity {
        backup::Media::new()
    } else {
        backup::legacy_media(old, parent)?
    };
    {
        let encrypted = Connection::open(&stage)?;
        unlock(&encrypted, &key)?;
        let mut encrypted = initialize(encrypted, activity)?;
        backup::replace(&mut encrypted, &snapshot, &photos)?;
        backup::check_database(&encrypted)?;
    }
    {
        let check = Connection::open_with_flags(&stage, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        unlock(&check, &key)?;
        backup::check_database(&check)?;
        if on_disk(&stage)? != Some(true) {
            return Err(FILE);
        }
    }
    // Checkpoint and leave no legacy WAL that could be mistaken for a WAL
    // belonging to the replacement database. A busy external reader aborts.
    let busy: i32 = old.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |r| r.get(0))?;
    if busy != 0 {
        return Err(FILE);
    }
    let mode: String = old.query_row("PRAGMA journal_mode=DELETE", [], |r| r.get(0))?;
    if mode != "delete" {
        return Err(FILE);
    }
    drop(slot.take());
    stage.persist(path).map_err(|_| FILE)?;
    *slot = Some(connect(path, source, activity)?);
    if !activity {
        backup::remove_legacy_media(parent, photos.into_keys());
    }
    Ok(Some(recovery))
}

#[cfg(all(feature = "desktop", windows))]
fn windows_key(path: &Path, create: bool) -> Result<DataKey> {
    let file = path.with_extension("dpapi");
    if create && !file.exists() {
        let key = crate::protection::random_key()?;
        let sealed = dpapi(key.as_ref(), true)?;
        if backup::write_new(&file, &sealed).is_err() && !file.exists() {
            return Err(LOCKED);
        }
    }
    let mut wrapped = Vec::new();
    fs::File::open(file)
        .and_then(|f| f.take(4097).read_to_end(&mut wrapped))
        .map_err(|_| LOCKED)?;
    if wrapped.is_empty() || wrapped.len() > 4096 {
        return Err(LOCKED);
    }
    let raw = dpapi(&wrapped, false)?;
    let mut key = Zeroizing::new([0; 32]);
    if raw.len() != key.len() {
        return Err(LOCKED);
    }
    key.copy_from_slice(&raw);
    Ok(key)
}

#[cfg(all(feature = "desktop", windows))]
pub(crate) fn dpapi(bytes: &[u8], protect: bool) -> Result<Zeroizing<Vec<u8>>> {
    use windows::{
        Win32::{
            Foundation::{HLOCAL, LocalFree},
            Security::Cryptography::{
                CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN, CryptProtectData, CryptUnprotectData,
            },
        },
        core::PCWSTR,
    };
    let input = CRYPT_INTEGER_BLOB {
        cbData: bytes.len() as u32,
        pbData: bytes.as_ptr().cast_mut(),
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    // DPAPI synchronously reads the supplied buffer and owns the output allocation.
    unsafe {
        let result = if protect {
            CryptProtectData(
                &input,
                PCWSTR::null(),
                None,
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptUnprotectData(
                &input,
                None,
                None,
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        result.map_err(|_| LOCKED)?;
        if output.pbData.is_null() {
            return Err(LOCKED);
        }
        let output_bytes = std::slice::from_raw_parts_mut(output.pbData, output.cbData as usize);
        let copy = Zeroizing::new(output_bytes.to_vec());
        zeroize::Zeroize::zeroize(output_bytes);
        let _ = LocalFree(Some(HLOCAL(output.pbData.cast())));
        Ok(copy)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::protection;

    fn key_source() -> KeySource {
        let key = protection::random_key().unwrap();
        let mut hex = Secret::new(String::new());
        for byte in key.iter() {
            use std::fmt::Write;
            write!(hex, "{byte:02x}").unwrap();
        }
        KeySource::Server(std::sync::Arc::new(hex))
    }

    #[test]
    fn startup_uses_the_correct_key_and_never_falls_back_after_an_error() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("ta-da.sqlite3");
        let key = key_source();
        let db = connect(&path, &key, false).unwrap();
        db.execute(
            "UPDATE preferences SET display_name='Synthetic encrypted fixture'",
            [],
        )
        .unwrap();
        drop(db);
        let original = fs::read(&path).unwrap();
        assert!(!original.starts_with(HEADER));
        let label = b"Synthetic encrypted fixture";
        assert!(!original.windows(label.len()).any(|bytes| bytes == label));
        assert!(connect(&path, &key_source(), false).is_err());
        assert!(connect(&path, &KeySource::Legacy, false).is_err());
        assert_eq!(original, fs::read(&path).unwrap());
        let reopened = connect(&path, &key, false).unwrap();
        let name: String = reopened
            .query_row("SELECT display_name FROM preferences", [], |r| r.get(0))
            .unwrap();
        assert_eq!(name, "Synthetic encrypted fixture");
    }

    #[test]
    fn encrypted_sqlite_backup_is_portable_and_restore_keeps_the_destination_key() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let path = root.join("ta-da.sqlite3");
        let key = key_source();
        let password = "portable synthetic backup password";
        let mut db = connect(&path, &key, false).unwrap();
        db.execute(
            "UPDATE preferences SET display_name='Original private name'",
            [],
        )
        .unwrap();
        let archive = backup::create(&db, root, None, password).unwrap();
        let summary = backup::inspect(&archive, false, password).unwrap();
        db.execute(
            "UPDATE preferences SET display_name='Other private name'",
            [],
        )
        .unwrap();
        backup::restore(
            &mut db,
            root,
            None,
            &archive,
            true,
            &summary.fingerprint,
            password,
            password,
        )
        .unwrap();
        drop(db);
        let reopened = connect(&path, &key, false).unwrap();
        let name: String = reopened
            .query_row("SELECT display_name FROM preferences", [], |row| row.get(0))
            .unwrap();
        assert_eq!(name, "Original private name");
        assert_eq!(on_disk(&path).unwrap(), Some(true));
    }

    #[test]
    fn explicit_upgrade_requires_a_recoverable_snapshot_and_preserves_wal_rows() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("ta-da.sqlite3");
        let key = key_source();
        let db = connect(&path, &KeySource::Legacy, false).unwrap();
        let _: String = db
            .query_row("PRAGMA journal_mode=WAL", [], |r| r.get(0))
            .unwrap();
        db.execute(
            "UPDATE preferences SET display_name='Pre-migration fixture'",
            [],
        )
        .unwrap();
        let mut slot = Some(db);
        assert!(upgrade(&mut slot, &path, &key, false, |_| Err(FILE)).is_err());
        assert_eq!(on_disk(&path).unwrap(), Some(false));
        let reader = Connection::open(&path).unwrap();
        reader.execute_batch("BEGIN").unwrap();
        reader
            .query_row("SELECT display_name FROM preferences", [], |_| Ok(()))
            .unwrap();
        let db = slot.as_mut().unwrap();
        db.busy_timeout(std::time::Duration::ZERO).unwrap();
        db.execute(
            "UPDATE preferences SET display_name='Committed during WAL'",
            [],
        )
        .unwrap();
        let password = "synthetic migration recovery";
        let mut interrupted_archive = None;
        assert!(
            upgrade(&mut slot, &path, &key, false, |db| {
                let saved = backup::save_recovery(db, dir.path(), None, password)?;
                interrupted_archive = Some(saved.clone());
                Ok(saved)
            })
            .is_err()
        );
        assert_eq!(on_disk(&path).unwrap(), Some(false));
        let recovery_path = dir.path().join("recovery-backups");
        let bytes = fs::read(recovery_path.join(interrupted_archive.unwrap())).unwrap();
        assert!(backup::inspect(&bytes, false, password).is_ok());
        drop(reader);
        drop(slot.take());
        slot = Some(connect(&path, &key, false).unwrap());
        let archive = upgrade(&mut slot, &path, &key, false, |db| {
            backup::save_recovery(db, dir.path(), None, password)
        })
        .unwrap()
        .unwrap();
        assert_eq!(on_disk(&path).unwrap(), Some(true));
        let bytes = fs::read(dir.path().join("recovery-backups").join(archive)).unwrap();
        assert!(backup::inspect(&bytes, false, password).is_ok());
        drop(slot);
        let reopened = connect(&path, &key, false).unwrap();
        let name: String = reopened
            .query_row("SELECT display_name FROM preferences", [], |r| r.get(0))
            .unwrap();
        assert_eq!(name, "Committed during WAL");
    }

    #[cfg(all(feature = "desktop", windows))]
    #[test]
    fn windows_dpapi_key_opens_activity_database_after_relaunch() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("pc-activity.sqlite3");
        let db = connect(&path, &KeySource::Windows, true).unwrap();
        db.execute(
            "INSERT INTO activity_goals(id,title) VALUES('fixture','Synthetic activity goal')",
            [],
        )
        .unwrap();
        drop(db);
        assert!(!fs::read(&path).unwrap().starts_with(HEADER));
        assert!(path.with_extension("dpapi").is_file());
        let db = connect(&path, &KeySource::Windows, true).unwrap();
        assert_eq!(
            db.query_row("SELECT title FROM activity_goals", [], |r| r
                .get::<_, String>(0))
                .unwrap(),
            "Synthetic activity goal"
        );
    }
}
