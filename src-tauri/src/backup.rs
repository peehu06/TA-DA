use crate::{
    protection,
    storage::{self, Result, StorageError},
};
use rusqlite::{Connection, MAIN_DB, Transaction, TransactionBehavior, config::DbConfig};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
};
use uuid::Uuid;
use zeroize::Zeroizing;

const MAGIC: &[u8; 8] = b"TADABAK1";
pub(crate) const LIMIT: usize = 256 * 1024 * 1024;
pub(crate) const ARCHIVE_LIMIT: usize = LIMIT + protection::OVERHEAD;
const MANIFEST_LIMIT: usize = 1024 * 1024;
const MEDIA_LIMIT: u64 = 70 * 1024 * 1024;
const PRIMARY: &str = "ta-da.sqlite3";
const ACTIVITY: &str = "pc-activity.sqlite3";
const MEDIA: &str = "dreamscape-media/";
const INVALID: StorageError = StorageError::Message("The TA-DA backup is invalid or damaged.");
const FILES: StorageError =
    StorageError::Message("Could not access the selected backup or the local data directory.");

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Entry {
    path: String,
    size: usize,
    sha256: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Manifest {
    version: u32,
    created_at: i64,
    app_version: String,
    schema_version: i32,
    files: Vec<Entry>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Summary {
    pub(crate) fingerprint: String,
    created_at: i64,
    app_version: String,
    schema_version: i32,
    media_count: u32,
    pub(crate) includes_pc_activity: bool,
    bytes: usize,
    encrypted: bool,
}

struct Temp(PathBuf);
impl Temp {
    #[cfg(test)]
    fn new(root: &Path) -> Result<Self> {
        fs::create_dir_all(root).map_err(|_| FILES)?;
        let path = root.join(format!(".ta-da-backup-{}", Uuid::new_v4()));
        fs::create_dir(&path).map_err(|_| FILES)?;
        Ok(Self(path))
    }
}
impl Drop for Temp {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn digest(bytes: &[u8]) -> String {
    use std::fmt::Write;
    let mut hex = String::with_capacity(64);
    for byte in Sha256::digest(bytes) {
        let _ = write!(hex, "{byte:02x}");
    }
    hex
}

fn regular_file(path: &Path, limit: u64) -> Result<Vec<u8>> {
    let meta = fs::symlink_metadata(path).map_err(|_| FILES)?;
    if !meta.file_type().is_file() || meta.len() == 0 || meta.len() > limit {
        return Err(FILES);
    }
    let mut data = Vec::new();
    fs::File::open(path)
        .and_then(|file| file.take(limit + 1).read_to_end(&mut data))
        .map_err(|_| FILES)?;
    if data.len() as u64 > limit {
        return Err(FILES);
    }
    Ok(data)
}

#[cfg(any(test, all(feature = "desktop", windows)))]
pub(crate) fn read_archive(path: &Path) -> Result<Vec<u8>> {
    regular_file(path, ARCHIVE_LIMIT as u64)
}

pub(crate) fn write_new(path: &Path, bytes: &[u8]) -> Result<()> {
    let parent = path.parent().ok_or(FILES)?;
    let mut staged = tempfile::Builder::new()
        .prefix(".ta-da-write-")
        .tempfile_in(parent)
        .map_err(|_| FILES)?;
    staged
        .write_all(bytes)
        .and_then(|_| staged.as_file().sync_all())
        .map_err(|_| FILES)?;
    staged.persist_noclobber(path).map_err(|_| {
        StorageError::Message("Could not create the file. Choose a new name in a writable folder.")
    })?;
    Ok(())
}

fn media_folder(root: &Path, create: bool) -> Result<PathBuf> {
    let path = root.join("dreamscape-media");
    if create && !path.exists() {
        fs::create_dir(&path).map_err(|_| FILES)?;
    }
    if !fs::symlink_metadata(&path).is_ok_and(|meta| meta.file_type().is_dir()) {
        return Err(FILES);
    }
    let root = root.canonicalize().map_err(|_| FILES)?;
    let path = path.canonicalize().map_err(|_| FILES)?;
    if path.parent() != Some(root.as_path()) {
        return Err(FILES);
    }
    Ok(path)
}

fn is_media_name(name: &str) -> bool {
    name.strip_suffix(".png")
        .and_then(|id| Uuid::parse_str(id).ok())
        .is_some_and(|uuid| format!("{uuid}.png") == name)
}

fn files_in_database(db: &Connection) -> Result<BTreeSet<String>> {
    let supported = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE name='dream_asset_blobs')",
        [],
        |r| r.get::<_, bool>(0),
    )?;
    let sql = if supported {
        "SELECT id,file_name FROM dream_assets a WHERE NOT EXISTS (SELECT 1 FROM dream_asset_blobs b WHERE b.asset_id=a.id)"
    } else {
        "SELECT id,file_name FROM dream_assets"
    };
    let mut query = db.prepare(sql)?;
    let mut names = BTreeSet::new();
    for result in query.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })? {
        let (id, name) = result?;
        if !is_media_name(&name)
            || name.strip_suffix(".png") != Some(id.as_str())
            || !names.insert(name)
        {
            return Err(INVALID);
        }
    }
    Ok(names)
}

pub(crate) type Media = BTreeMap<String, Zeroizing<Vec<u8>>>;

pub(crate) fn legacy_media(db: &Connection, root: &Path) -> Result<Media> {
    let files = files_in_database(db)?;
    let mut photos = Media::new();
    if !files.is_empty() {
        let directory = media_folder(root, false)?;
        let mut remaining = LIMIT;
        for name in files {
            let bytes = Zeroizing::new(regular_file(
                &directory.join(&name),
                MEDIA_LIMIT.min(remaining as u64),
            )?);
            crate::dreamscape::check_backup_image(&bytes)?;
            remaining -= bytes.len();
            photos.insert(name, bytes);
        }
    }
    Ok(photos)
}

pub(crate) fn remove_legacy_media(root: &Path, names: impl IntoIterator<Item = String>) {
    if let Ok(dir) = media_folder(root, false) {
        for name in names {
            let path = dir.join(name);
            if fs::symlink_metadata(&path).is_ok_and(|meta| meta.file_type().is_file()) {
                let _ = fs::remove_file(path);
            }
        }
    }
}

pub(crate) fn snapshot(db: &Connection) -> Result<Zeroizing<Vec<u8>>> {
    // Copy through a read transaction so committed WAL changes are included.
    // Keep the portable SQLite snapshot in memory, independent of the pager's key.
    let count: i64 = db.pragma_query_value(None, "page_count", |row| row.get(0))?;
    let page_size = db.pragma_query_value(None, "page_size", |row| {
        let value = row.get_ref(0)?;
        // SQLCipher returns the configured cipher page size as text.
        Ok(value
            .as_i64()
            .ok()
            .or_else(|| value.as_str().ok()?.parse::<i64>().ok()))
    })?;
    let page_size = page_size.filter(|size| *size > 0).ok_or(INVALID)?;
    if count.saturating_mul(page_size) > LIMIT as i64 {
        return Err(FILES);
    }
    let source = Transaction::new_unchecked(db, TransactionBehavior::Deferred)?;
    let version: i64 = source.pragma_query_value(None, "user_version", |row| row.get(0))?;
    let objects = schema(&source)?;
    let mut portable = Connection::open_in_memory()?;
    portable.pragma_update(None, "trusted_schema", false)?;
    portable.pragma_update(None, "temp_store", "MEMORY")?;
    portable.pragma_update(None, "foreign_keys", false)?;
    let output = portable.transaction()?;
    for (kind, name, _, sql) in &objects {
        if kind == "table"
            && let Some(sql) = sql
        {
            output.execute(sql, [])?;
            copy_table(&source, &output, name)?;
        }
    }
    for (kind, _, _, sql) in &objects {
        if kind != "table"
            && let Some(sql) = sql
        {
            output.execute(sql, [])?;
        }
    }
    output.pragma_update(None, "user_version", version)?;
    output.commit()?;
    source.commit()?;
    let mut data = portable.serialize(MAIN_DB)?;
    let bytes = if (1..=LIMIT).contains(&data.len()) {
        Ok(Zeroizing::new(data.to_vec()))
    } else {
        Err(FILES)
    };
    if let rusqlite::serialize::Data::Owned(data) = &mut data {
        zeroize::Zeroize::zeroize(&mut **data);
    }
    bytes
}

pub(crate) fn create(
    db: &Connection,
    root: &Path,
    activity: Option<&Connection>,
    password: &str,
) -> Result<Vec<u8>> {
    protection::new_password(password)?;
    protection::seal(bundle(db, root, activity)?, password)
}

fn bundle(
    db: &Connection,
    root: &Path,
    activity: Option<&Connection>,
) -> Result<Zeroizing<Vec<u8>>> {
    let mut files = vec![(PRIMARY.to_owned(), snapshot(db)?)];
    let mut size = files[0].1.len();
    if let Some(activity) = activity {
        let bytes = snapshot(activity)?;
        size = size
            .checked_add(bytes.len())
            .filter(|size| *size < LIMIT)
            .ok_or(FILES)?;
        files.push((ACTIVITY.to_owned(), bytes));
    }
    let names = files_in_database(db)?;
    if !names.is_empty() {
        let folder = media_folder(root, false)?;
        for name in names {
            let bytes = regular_file(&folder.join(&name), MEDIA_LIMIT.min((LIMIT - size) as u64))?;
            crate::dreamscape::check_backup_image(&bytes)?;
            size += bytes.len();
            files.push((format!("{MEDIA}{name}"), Zeroizing::new(bytes)));
        }
    }
    encode(files)
}

fn encode(files: Vec<(String, Zeroizing<Vec<u8>>)>) -> Result<Zeroizing<Vec<u8>>> {
    encode_with_schema(files, storage::MAIN_VERSION)
}

fn encode_with_schema(
    files: Vec<(String, Zeroizing<Vec<u8>>)>,
    schema_version: i32,
) -> Result<Zeroizing<Vec<u8>>> {
    let manifest = Manifest {
        version: 1,
        created_at: storage::now()?,
        app_version: env!("CARGO_PKG_VERSION").to_owned(),
        schema_version,
        files: files
            .iter()
            .map(|(path, bytes)| Entry {
                path: path.clone(),
                size: bytes.len(),
                sha256: digest(bytes),
            })
            .collect(),
    };
    let header = serde_json::to_vec(&manifest).map_err(|_| INVALID)?;
    let size = 12 + header.len() + manifest.files.iter().map(|entry| entry.size).sum::<usize>();
    if size > LIMIT || header.len() > MANIFEST_LIMIT {
        return Err(StorageError::Message(
            "This backup exceeds the 256 MiB size limit.",
        ));
    }
    let mut output = Zeroizing::new(Vec::with_capacity(size));
    output.extend(MAGIC);
    output.extend((header.len() as u32).to_le_bytes());
    output.extend_from_slice(&header);
    for (_, bytes) in files {
        output.extend_from_slice(bytes.as_slice());
    }
    Ok(output)
}

struct Validated {
    summary: Summary,
    primary: Zeroizing<Vec<u8>>,
    activity: Option<Zeroizing<Vec<u8>>>,
    media: Media,
}

fn schema(db: &Connection) -> Result<Vec<(String, String, String, Option<String>)>> {
    let mut query =
        db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name")?;
    let rows = query.query_map([], |row| {
        Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

fn copy_table(source: &Connection, target: &Connection, name: &str) -> Result<()> {
    let quoted = format!("\"{}\"", name.replace('"', "\"\""));
    let mut read = source.prepare(&format!("SELECT * FROM {quoted}"))?;
    let count = read.column_count();
    let parameters = vec!["?"; count].join(",");
    let mut write = target.prepare(&format!("INSERT INTO {quoted} VALUES ({parameters})"))?;
    let mut rows = read.query([])?;
    while let Some(row) = rows.next()? {
        for index in 0..count {
            write.raw_bind_parameter(
                index + 1,
                rusqlite::types::ToSqlOutput::Borrowed(row.get_ref(index)?),
            )?;
        }
        write.raw_execute()?;
    }
    Ok(())
}

pub(crate) fn in_memory(bytes: &[u8]) -> Result<Connection> {
    load_memory(bytes, true)
}

pub(crate) fn upgrade_snapshot(bytes: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
    snapshot(&storage::migrate(load_memory(bytes, false)?, false)?)
}

fn load_memory(bytes: &[u8], read_only: bool) -> Result<Connection> {
    if bytes.get(..16) != Some(b"SQLite format 3\0") {
        return Err(INVALID);
    }
    let mut db = Connection::open_in_memory()?;
    db.pragma_update(None, "trusted_schema", false)?;
    db.pragma_update(None, "temp_store", "MEMORY")?;
    if bytes.get(18..20) == Some(&[2, 2]) {
        // The online snapshot contains committed pages, not a separate WAL.
        let mut snapshot = Zeroizing::new(bytes.to_vec());
        snapshot[18..20].copy_from_slice(&[1, 1]);
        db.deserialize_read_exact(MAIN_DB, snapshot.as_slice(), bytes.len(), read_only)?;
    } else {
        db.deserialize_read_exact(MAIN_DB, bytes, bytes.len(), read_only)?;
    }
    Ok(db)
}

fn validate_database(bytes: &[u8], expected: &Connection) -> Result<Connection> {
    let db = in_memory(bytes)?;
    let version =
        |db: &Connection| db.pragma_query_value(None, "user_version", |row| row.get::<_, i32>(0));
    if version(&db)? != version(expected)? || schema(&db)? != schema(expected)? {
        return Err(StorageError::Message(
            "This backup contains a different or unsupported database schema.",
        ));
    }
    check_database(&db)?;
    Ok(db)
}

pub(crate) fn check_database(db: &Connection) -> Result<()> {
    let status: String = db.pragma_query_value(None, "integrity_check", |row| row.get(0))?;
    if status != "ok" || db.prepare("PRAGMA foreign_key_check")?.exists([])? {
        return Err(INVALID);
    }
    Ok(())
}

fn validate(archive: &[u8], allow_activity: bool, password: &str) -> Result<Validated> {
    if archive.len() > ARCHIVE_LIMIT {
        return Err(INVALID);
    }
    let encrypted = archive.starts_with(protection::MAGIC);
    let decoded;
    let bytes = if encrypted {
        decoded = protection::open(archive, password)?;
        decoded.as_slice()
    } else {
        archive
    };
    if bytes.len() > LIMIT || bytes.get(..8) != Some(MAGIC) {
        return Err(INVALID);
    }
    let length = u32::from_le_bytes(
        bytes
            .get(8..12)
            .ok_or(INVALID)?
            .try_into()
            .map_err(|_| INVALID)?,
    ) as usize;
    if !(1..=MANIFEST_LIMIT).contains(&length) {
        return Err(INVALID);
    }
    let mut cursor = 12 + length;
    let manifest: Manifest =
        serde_json::from_slice(bytes.get(12..cursor).ok_or(INVALID)?).map_err(|_| INVALID)?;
    if manifest.version != 1
        || !matches!(manifest.schema_version, 14 | storage::MAIN_VERSION)
        || manifest.app_version.len() > 32
        || manifest.created_at <= 0
    {
        return Err(StorageError::Message(
            "This backup uses an unsupported format or database version.",
        ));
    }
    let mut paths = BTreeSet::new();
    let mut media = Media::new();
    let mut primary = None;
    let mut activity = None;
    for entry in manifest.files {
        if entry.path == ACTIVITY && !allow_activity {
            return Err(StorageError::Message(
                "A backup with PC Activity can only be opened in the Windows edition.",
            ));
        }
        if entry.path != PRIMARY && entry.path != ACTIVITY {
            let name = entry
                .path
                .strip_prefix(MEDIA)
                .filter(|name| is_media_name(name))
                .ok_or(INVALID)?;
            if entry.size as u64 > MEDIA_LIMIT {
                return Err(INVALID);
            }
            let _ = name;
        }
        if !paths.insert(entry.path.clone()) || entry.size == 0 {
            return Err(INVALID);
        }
        let end = cursor.checked_add(entry.size).ok_or(INVALID)?;
        let part = bytes.get(cursor..end).ok_or(INVALID)?;
        if digest(part) != entry.sha256 {
            return Err(INVALID);
        }
        cursor = end;
        if entry.path == PRIMARY {
            primary = Some(Zeroizing::new(part.to_vec()));
        } else if entry.path == ACTIVITY {
            activity = Some(Zeroizing::new(part.to_vec()));
        } else if let Some(name) = entry.path.strip_prefix(MEDIA) {
            crate::dreamscape::check_backup_image(part)?;
            media.insert(name.to_owned(), Zeroizing::new(part.to_vec()));
        }
    }
    if cursor != bytes.len() || !paths.contains(PRIMARY) {
        return Err(INVALID);
    }
    let legacy = manifest.schema_version == 14;
    let expected = if legacy {
        storage::legacy_archive_reference()?
    } else {
        storage::open(Path::new(":memory:"))?
    };
    let mut primary = primary.ok_or(INVALID)?;
    let check = validate_database(&primary, &expected)?;
    let media_count = check.query_row("SELECT count(*) FROM dream_assets", [], |row| row.get(0))?;
    if files_in_database(&check)?.iter().ne(media.keys()) {
        return Err(INVALID);
    }
    drop(check);
    if legacy {
        primary = upgrade_snapshot(&primary)?;
    }
    let includes_pc_activity = paths.contains(ACTIVITY);
    if includes_pc_activity {
        #[cfg(any(test, all(feature = "desktop", windows)))]
        validate_database(
            activity.as_deref().ok_or(INVALID)?,
            &storage::open_activity(Path::new(":memory:"))?,
        )?;
        #[cfg(not(any(test, all(feature = "desktop", windows))))]
        return Err(INVALID);
    }
    Ok(Validated {
        primary,
        activity,
        media,
        summary: Summary {
            fingerprint: digest(archive),
            created_at: manifest.created_at,
            app_version: manifest.app_version,
            schema_version: manifest.schema_version,
            media_count,
            includes_pc_activity,
            bytes: archive.len(),
            encrypted,
        },
    })
}

pub(crate) fn inspect(bytes: &[u8], allow_activity: bool, password: &str) -> Result<Summary> {
    Ok(validate(bytes, allow_activity, password)?.summary)
}

pub(crate) fn save_recovery(
    db: &Connection,
    root: &Path,
    activity: Option<&Connection>,
    password: &str,
) -> Result<String> {
    let dir = root.join("recovery-backups");
    if !dir.exists() {
        fs::create_dir(&dir).map_err(|_| FILES)?;
    }
    if !fs::symlink_metadata(&dir).is_ok_and(|entry| entry.file_type().is_dir())
        || dir.canonicalize().map_err(|_| FILES)?.parent()
            != Some(root.canonicalize().map_err(|_| FILES)?.as_path())
    {
        return Err(FILES);
    }
    let name = format!("recovery-{}-{}.tada", storage::now()?, Uuid::new_v4());
    let bytes = create(db, root, activity, password)?;
    inspect(&bytes, activity.is_some(), password)?;
    write_new(&dir.join(&name), &bytes)?;
    Ok(name)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RestoreResult {
    recovery_file: String,
}

pub(crate) fn replace(db: &mut Connection, bytes: &[u8], media: &Media) -> Result<()> {
    let source = in_memory(bytes)?;
    let tables = {
        let mut query = db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")?;
        let names = query.query_map([], |row| row.get::<_, String>(0))?;
        names.collect::<rusqlite::Result<Vec<_>>>()?
    };
    let version: i64 = db.pragma_query_value(None, "user_version", |row| row.get(0))?;
    let foreign_keys = DbConfig::SQLITE_DBCONFIG_ENABLE_FKEY;
    let triggers = DbConfig::SQLITE_DBCONFIG_ENABLE_TRIGGER;
    let prior_fk = db.db_config(foreign_keys)?;
    let prior_triggers = db.db_config(triggers)?;
    let result = (|| {
        let incoming: i64 = source.pragma_query_value(None, "user_version", |row| row.get(0))?;
        if incoming != version {
            return Err(INVALID);
        }
        db.set_db_config(foreign_keys, false)?;
        db.set_db_config(triggers, false)?;
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        for name in tables {
            let quoted = format!("\"{}\"", name.replace('"', "\"\""));
            tx.execute(&format!("DELETE FROM main.{quoted}"), [])?;
            copy_table(&source, &tx, &name)?;
        }
        for (name, png) in media {
            let id = name.strip_suffix(".png").ok_or(INVALID)?;
            tx.execute(
                "INSERT INTO dream_asset_blobs(asset_id,png) VALUES(?1,?2)",
                rusqlite::params![id, png.as_slice()],
            )?;
        }
        check_database(&tx)?;
        tx.commit()?;
        Ok(())
    })();
    let reset_fk = db.set_db_config(foreign_keys, prior_fk);
    let reset_triggers = db.set_db_config(triggers, prior_triggers);
    result?;
    reset_fk?;
    reset_triggers?;
    Ok(())
}

pub(crate) fn restore(
    db: &mut Connection,
    root: &Path,
    activity: Option<&mut Connection>,
    bytes: &[u8],
    confirmed: bool,
    fingerprint: &str,
    password: &str,
    recovery_password: &str,
) -> Result<RestoreResult> {
    if !confirmed {
        return Err(StorageError::Message(
            "Confirm replacement after reviewing the backup.",
        ));
    }
    let incoming = validate(bytes, activity.is_some(), password)?;
    if incoming.summary.fingerprint != fingerprint {
        return Err(StorageError::Message(
            "The selected backup changed. Review it again before restoring.",
        ));
    }
    let previous_media = files_in_database(db)?;
    let recovery_file = save_recovery(db, root, activity.as_deref(), recovery_password)?;
    let previous = snapshot(db)?;
    let mut activity = activity.filter(|_| incoming.summary.includes_pc_activity);
    let previous_activity = activity.as_deref().map(snapshot).transpose()?;
    let mut main_replaced = false;
    let mut activity_replaced = false;
    let result = (|| -> Result<()> {
        replace(db, &incoming.primary, &incoming.media)?;
        main_replaced = true;
        if let Some(activity) = activity.as_deref_mut() {
            replace(
                activity,
                incoming.activity.as_deref().ok_or(INVALID)?,
                &Media::new(),
            )?;
            activity_replaced = true;
            check_database(activity)?;
        }
        check_database(db)?;
        if !files_in_database(db)?.is_empty() {
            return Err(INVALID);
        }
        Ok(())
    })();
    if let Err(error) = result {
        let main_ok = !main_replaced || replace(db, &previous, &Media::new()).is_ok();
        let activity_ok = !activity_replaced
            || activity
                .zip(previous_activity)
                .is_some_and(|(db, bytes)| replace(db, &bytes, &Media::new()).is_ok());
        if !main_ok || !activity_ok {
            return Err(StorageError::Message(
                "Automatic rollback could not finish. Your recovery backup is in recovery-backups.",
            ));
        }
        return Err(error);
    }
    remove_legacy_media(root, previous_media);
    Ok(RestoreResult { recovery_file })
}

pub(crate) fn empty() -> Result<Zeroizing<Vec<u8>>> {
    let db = storage::open(Path::new(":memory:"))?;
    encode(vec![(PRIMARY.to_owned(), snapshot(&db)?)])
}

#[cfg(all(feature = "desktop", windows))]
pub(crate) fn empty_with_activity() -> Result<Zeroizing<Vec<u8>>> {
    let primary = storage::open(Path::new(":memory:"))?;
    let activity = storage::open_activity(Path::new(":memory:"))?;
    encode(vec![
        (PRIMARY.to_owned(), snapshot(&primary)?),
        (ACTIVITY.to_owned(), snapshot(&activity)?),
    ])
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::{OpenFlags, params};
    const PASSWORD: &str = "a synthetic backup password";

    fn add_task(db: &Connection, title: &str) {
        db.execute(
            "INSERT INTO tasks(id,title,description,category,priority,created_at,updated_at)
             VALUES(?1,?2,'','','normal',1,1)",
            params![Uuid::new_v4().to_string(), title],
        )
        .unwrap();
    }

    fn expect_task(db: &Connection, title: &str) {
        let count: i64 = db
            .query_row(
                "SELECT count(*) FROM tasks WHERE title=?1",
                [title],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn snapshot_captures_committed_wal_and_restore_keeps_a_verified_recovery_backup() {
        let home = Temp::new(&std::env::temp_dir()).unwrap();
        let mut open = storage::open(&home.0.join(PRIMARY)).unwrap();
        let wal: String = open
            .query_row("PRAGMA journal_mode=WAL", [], |row| row.get(0))
            .unwrap();
        assert_eq!(wal, "wal");
        add_task(&open, "Committed in WAL");
        let bytes = bundle(&open, &home.0, None).unwrap();
        let summary = inspect(&bytes, false, "").unwrap();
        assert!(!summary.includes_pc_activity);
        add_task(&open, "Added after snapshot");
        assert!(
            restore(
                &mut open,
                &home.0,
                None,
                &bytes,
                false,
                &summary.fingerprint,
                "",
                PASSWORD
            )
            .is_err()
        );
        assert!(
            restore(
                &mut open,
                &home.0,
                None,
                &bytes,
                true,
                "wrong fingerprint",
                "",
                PASSWORD
            )
            .is_err()
        );
        expect_task(&open, "Added after snapshot");
        let restored = restore(
            &mut open,
            &home.0,
            None,
            &bytes,
            true,
            &summary.fingerprint,
            "",
            PASSWORD,
        )
        .unwrap();
        expect_task(&open, "Committed in WAL");
        let count: i64 = open
            .query_row("SELECT count(*) FROM tasks", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 1);
        let recovery =
            read_archive(&home.0.join("recovery-backups").join(restored.recovery_file)).unwrap();
        let staged = validate(&recovery, false, PASSWORD).unwrap();
        let db = in_memory(&staged.primary).unwrap();
        expect_task(&db, "Added after snapshot");
    }

    #[test]
    fn encrypted_backup_restores_synthetic_dreamscape_media_blobs() {
        use base64::{Engine as _, engine::general_purpose::STANDARD};
        use std::io::Cursor;

        let home = Temp::new(&std::env::temp_dir()).unwrap();
        let mut db = storage::open(&home.0.join(PRIMARY)).unwrap();
        let board_id = Uuid::new_v4().to_string();
        crate::dreamscape::update(
            &db,
            &home.0,
            Some(crate::dreamscape::Action::CreateBoard {
                id: Some(board_id.clone()),
                title: "Synthetic backup board".into(),
                description: "Synthetic media recovery fixture".into(),
                template: "blank".into(),
            }),
        )
        .unwrap();
        let mut png = Cursor::new(Vec::new());
        image::DynamicImage::new_rgba8(8, 5)
            .write_to(&mut png, image::ImageFormat::Png)
            .unwrap();
        let png_bytes = png.into_inner();
        let imported = crate::dreamscape::import_image(
            &db,
            &home.0,
            &board_id,
            "synthetic.png",
            &STANDARD.encode(&png_bytes),
        )
        .unwrap();
        let asset_id: String = db
            .query_row(
                "SELECT asset_id FROM dream_board_assets WHERE board_id=?1",
                [&board_id],
                |row| row.get(0),
            )
            .unwrap();
        drop(imported);

        // Populate linked synthetic records from the supported workspace families.
        add_task(&db, "Synthetic recovery task");
        let task_id: String = db
            .query_row(
                "SELECT id FROM tasks WHERE title='Synthetic recovery task'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let course_id = Uuid::new_v4().to_string();
        let subject_id = Uuid::new_v4().to_string();
        let unit_id = Uuid::new_v4().to_string();
        let chapter_id = Uuid::new_v4().to_string();
        let topic_id = Uuid::new_v4().to_string();
        let skill_id = Uuid::new_v4().to_string();
        let milestone_id = Uuid::new_v4().to_string();
        let certificate_id = Uuid::new_v4().to_string();
        db.execute_batch(&format!(
            "INSERT INTO courses(id,title,description,period,archived) VALUES('{course_id}','Synthetic course','','2026',0);
             INSERT INTO subjects(id,course_id,title,color,icon,exam_on,weekly_minutes,difficulty,notes,resource)
                 VALUES('{subject_id}','{course_id}','Synthetic subject','#8b75a9','lucide:book','2026-12-20',60,'normal','','');
             INSERT INTO study_units(id,subject_id,title) VALUES('{unit_id}','{subject_id}','Synthetic unit');
             INSERT INTO chapters(id,unit_id,title) VALUES('{chapter_id}','{unit_id}','Synthetic chapter');
             INSERT INTO topics(id,chapter_id,title,difficulty,notes,estimated_minutes,revision_interval,completed,position)
                 VALUES('{topic_id}','{chapter_id}','Synthetic topic','normal','',25,7,0,0);
             INSERT INTO revisions(id,topic_id,completed_at,scheduled_on,notes)
                 VALUES('synthetic-revision','{topic_id}',10,'2026-12-12','');
             INSERT INTO exams(id,subject_id,title,exam_on,scope,status)
                 VALUES('synthetic-exam','{subject_id}','Synthetic exam','2026-12-20','Synthetic scope','planned');
             INSERT INTO study_sessions(id,subject_id,topic_id,started_at,ended_at,notes)
                 VALUES('synthetic-study-session','{subject_id}','{topic_id}',10,20,'');
             INSERT INTO skills(id,title,category,description,goal,weekly_minutes,archived)
                 VALUES('{skill_id}','Synthetic skill','Learning','','Practice',30,0);
             INSERT INTO skill_milestones(id,skill_id,title,target_on,completed,resource,notes)
                 VALUES('{milestone_id}','{skill_id}','Synthetic milestone','2026-12-31',0,'','');
             INSERT INTO skill_steps(id,milestone_id,title,completed,resource,notes)
                 VALUES('synthetic-skill-step','{milestone_id}','Synthetic step',0,'','');
             INSERT INTO practice_sessions(id,skill_id,started_at,ended_at,notes)
                 VALUES('synthetic-practice-session','{skill_id}',10,20,'');
             INSERT INTO certificates(id,skill_id,title,issuer,completed_on,verification)
                 VALUES('{certificate_id}','{skill_id}','Synthetic certificate','Synthetic issuer','2026-12-01','');
             INSERT INTO focus_sessions(id,task_id,duration_minutes,completed_at,subject_id,topic_id,skill_id)
                 VALUES('synthetic-focus-session','{task_id}',25,30,'{subject_id}','{topic_id}','{skill_id}');
             INSERT INTO meditation_sessions(id,duration_minutes,started_at,completed_at,mood_before,mood_after)
                 VALUES('synthetic-meditation-session',5,10,20,'steady','calm');
             INSERT INTO reminders(id,title,description,kind,repeat,weekdays,local_date,local_minute,next_day,next_at)
                 VALUES('synthetic-reminder','Synthetic reminder','','reading','weekly',5,'2026-12-11',600,'2026-12-11',1797076800000);
             INSERT INTO reminder_history(id,reminder_id,local_date,scheduled_at,deliver_at,status)
                 VALUES('synthetic-reminder-history','synthetic-reminder','2026-12-11',1797076800000,1797076800000,'queued');
             INSERT INTO ritual_habits(id,name,description,category,icon,color,starts_on,weekdays,rest_days,unit,rank,updated_at)
                 VALUES('synthetic-habit','Synthetic habit','','wellbeing','sparkles','lavender','2026-12-01',127,0,'times',0,1);
             INSERT INTO ritual_habit_logs(habit_id,day,status,amount,meditation_id,updated_at)
                 VALUES('synthetic-habit','2026-12-11','complete',1,'synthetic-meditation-session',2);
             INSERT INTO ritual_books(id,title,author,genre,total_pages,current_page,status,notes,favorite,updated_at)
                 VALUES('synthetic-book','Synthetic book','Synthetic author','Learning',100,5,'reading','',1,2);
             INSERT INTO ritual_hobbies(id,name,description,icon,goals,notes,weekdays,updated_at)
                 VALUES('synthetic-hobby','Synthetic hobby','','palette','','',127,2);
             INSERT INTO ritual_sessions(id,book_id,day,minutes,pages,notes,created_at)
                 VALUES('synthetic-reading-session','synthetic-book','2026-12-11',15,5,'',2);
             INSERT INTO ritual_sessions(id,hobby_id,day,minutes,pages,notes,created_at)
                 VALUES('synthetic-hobby-session','synthetic-hobby','2026-12-11',30,0,'',2);
             INSERT INTO monthly_plans(id,title,description,starts_on,ends_on,color,cover,rewards,status,updated_at)
                 VALUES('synthetic-plan','Synthetic plan','','2026-12-01','2026-12-31','lavender','',1,'active',2);
             INSERT INTO plan_goals(id,plan_id,title,description,category,priority,starts_on,ends_on,target,unit,metric)
                 VALUES('synthetic-plan-goal','synthetic-plan','Synthetic goal','','study','normal','2026-12-01','2026-12-31',4,'sessions','count');
             INSERT INTO plan_reflections(plan_id,day,period,body,updated_at)
                 VALUES('synthetic-plan','2026-12-11','day','Synthetic private reflection',2);
             INSERT INTO journey_achievements(id,earned_on,recorded_at)
                 VALUES('synthetic-achievement','2026-12-11',2);
             INSERT INTO comfort_journal(id,title,body,mood,source,created_at,updated_at)
                 VALUES('synthetic-private-journal','Synthetic note','Synthetic private journal sentinel','low','journal',1,2);
             INSERT INTO dream_letters(id,title,body,written_on,updated_at)
                 VALUES('synthetic-private-letter','Synthetic letter','Synthetic private letter sentinel','2026-12-11',2);
             UPDATE preferences SET display_name='Synthetic backup profile' WHERE id=1;"
        ))
        .unwrap();
        let certificate_bytes = b"%PDF-1.7\nSynthetic certificate attachment";
        db.execute(
            "INSERT INTO certificate_attachments(certificate_id,name,data) VALUES(?1,'synthetic.pdf',?2)",
            rusqlite::params![certificate_id, certificate_bytes.as_slice()],
        )
        .unwrap();
        let cover_id = Uuid::new_v4().to_string();
        db.execute(
            "INSERT INTO ritual_images(id,book_id,png) VALUES(?1,'synthetic-book',?2)",
            rusqlite::params![cover_id, png_bytes.as_slice()],
        )
        .unwrap();

        let archive = create(&db, &home.0, None, PASSWORD).unwrap();
        let summary = inspect(&archive, false, PASSWORD).unwrap();
        assert!(summary.encrypted);
        let wrong_password = match inspect(&archive, false, "incorrect synthetic password") {
            Err(error) => error,
            Ok(_) => panic!("the synthetic wrong password was accepted"),
        };
        assert!(
            !wrong_password
                .for_ui()
                .contains("incorrect synthetic password")
        );
        let mut tampered = archive.clone();
        let final_byte = tampered.len() - 1;
        tampered[final_byte] ^= 1;
        assert!(inspect(&tampered, false, PASSWORD).is_err());
        assert!(inspect(&archive[..archive.len() - 1], false, PASSWORD).is_err());
        assert_eq!(
            crate::dreamscape::asset_bytes(&db, &home.0, &asset_id).unwrap(),
            crate::dreamscape::connected_asset_bytes(&db, &home.0, &asset_id).unwrap()
        );

        add_task(&db, "Synthetic change after backup");
        restore(
            &mut db,
            &home.0,
            None,
            &archive,
            true,
            &summary.fingerprint,
            PASSWORD,
            PASSWORD,
        )
        .unwrap();
        let restored = crate::dreamscape::asset_bytes(&db, &home.0, &asset_id).unwrap();
        assert_eq!(digest(&restored), digest(&png_bytes));
        assert_eq!(
            restored,
            crate::dreamscape::connected_asset_bytes(&db, &home.0, &asset_id).unwrap()
        );
        assert!(
            db.query_row(
                "SELECT EXISTS(SELECT 1 FROM dream_board_assets WHERE board_id=?1 AND asset_id=?2)",
                rusqlite::params![board_id, asset_id],
                |row| row.get::<_, bool>(0),
            )
            .unwrap()
        );
        check_database(&db).unwrap();
        assert_eq!(
            db.query_row(
                "SELECT png FROM ritual_images WHERE id=?1 AND book_id='synthetic-book'",
                [&cover_id],
                |row| row.get::<_, Vec<u8>>(0),
            )
            .unwrap(),
            png_bytes
        );
        assert_eq!(
            db.query_row(
                "SELECT data FROM certificate_attachments WHERE certificate_id=?1",
                [&certificate_id],
                |row| row.get::<_, Vec<u8>>(0),
            )
            .unwrap(),
            certificate_bytes
        );
        for (table, id) in [
            ("courses", course_id.as_str()),
            ("subjects", subject_id.as_str()),
            ("topics", topic_id.as_str()),
            ("exams", "synthetic-exam"),
            ("revisions", "synthetic-revision"),
            ("skill_milestones", milestone_id.as_str()),
            ("certificates", certificate_id.as_str()),
            ("focus_sessions", "synthetic-focus-session"),
            ("meditation_sessions", "synthetic-meditation-session"),
            ("reminders", "synthetic-reminder"),
            ("ritual_habits", "synthetic-habit"),
            ("ritual_books", "synthetic-book"),
            ("ritual_hobbies", "synthetic-hobby"),
            ("monthly_plans", "synthetic-plan"),
            ("journey_achievements", "synthetic-achievement"),
            ("comfort_journal", "synthetic-private-journal"),
            ("dream_letters", "synthetic-private-letter"),
        ] {
            let exists: bool = db
                .query_row(
                    &format!("SELECT EXISTS(SELECT 1 FROM {table} WHERE id=?1)"),
                    [id],
                    |row| row.get(0),
                )
                .unwrap();
            assert!(exists, "synthetic record in {table} should be restored");
        }
        assert_eq!(
            db.query_row(
                "SELECT body FROM plan_reflections WHERE plan_id='synthetic-plan' AND day='2026-12-11' AND period='day'",
                [],
                |row| row.get::<_, String>(0),
            )
            .unwrap(),
            "Synthetic private reflection"
        );
        assert_eq!(
            db.query_row(
                "SELECT count(*) FROM ritual_habit_logs WHERE habit_id='synthetic-habit'",
                [],
                |row| row.get::<_, i64>(0),
            )
            .unwrap(),
            1
        );
        assert_eq!(
            db.query_row(
                "SELECT display_name FROM preferences WHERE id=1",
                [],
                |row| row.get::<_, String>(0),
            )
            .unwrap(),
            "Synthetic backup profile"
        );
    }

    #[test]
    fn archive_rejects_duplicate_entries_unsupported_manifest_versions_and_missing_media() {
        let db = storage::open(Path::new(":memory:")).unwrap();
        let snapshot_bytes = snapshot(&db).unwrap();

        let duplicate = encode(vec![
            (PRIMARY.to_owned(), snapshot_bytes.clone()),
            (PRIMARY.to_owned(), snapshot_bytes.clone()),
        ])
        .unwrap();
        assert!(inspect(&duplicate, false, "").is_err());

        let valid = encode(vec![(PRIMARY.to_owned(), snapshot_bytes)]).unwrap();
        let manifest_length = u32::from_le_bytes(valid[8..12].try_into().unwrap()) as usize;
        let mut manifest: serde_json::Value =
            serde_json::from_slice(&valid[12..12 + manifest_length]).unwrap();
        manifest["version"] = serde_json::json!(2);
        let manifest = serde_json::to_vec(&manifest).unwrap();
        let mut unsupported = Zeroizing::new(Vec::new());
        unsupported.extend(MAGIC);
        unsupported.extend((manifest.len() as u32).to_le_bytes());
        unsupported.extend(manifest);
        unsupported.extend_from_slice(&valid[12 + manifest_length..]);
        assert!(inspect(&unsupported, false, "").is_err());

        let media_db = storage::open(Path::new(":memory:")).unwrap();
        let media_id = Uuid::new_v4().to_string();
        let file_name = format!("{media_id}.png");
        media_db
            .execute(
                "INSERT INTO dream_assets(id,file_name,name,width,height,created_at) VALUES(?1,?2,'Synthetic missing image',1,1,1)",
                rusqlite::params![media_id, file_name],
            )
            .unwrap();
        let missing_media =
            encode(vec![(PRIMARY.to_owned(), snapshot(&media_db).unwrap())]).unwrap();
        assert!(inspect(&missing_media, false, "").is_err());
    }

    #[test]
    fn legacy_v14_archives_upgrade_in_memory_and_new_files_are_encrypted() {
        let legacy = storage::legacy_archive_reference().unwrap();
        add_task(&legacy, "Synthetic legacy task");
        let archive =
            encode_with_schema(vec![(PRIMARY.to_owned(), snapshot(&legacy).unwrap())], 14).unwrap();
        let imported = validate(&archive, false, "").unwrap();
        assert!(!imported.summary.encrypted);
        let db = in_memory(&imported.primary).unwrap();
        expect_task(&db, "Synthetic legacy task");
        assert_eq!(
            db.pragma_query_value(None, "user_version", |row| row.get::<_, i32>(0))
                .unwrap(),
            storage::MAIN_VERSION
        );
        let safe = protection::seal(archive, PASSWORD).unwrap();
        assert!(inspect(&safe, false, PASSWORD).unwrap().encrypted);
        assert!(inspect(&safe, false, "incorrect password").is_err());
    }

    #[test]
    fn malformed_archives_cannot_extract_paths_or_change_connected_data() {
        let home = Temp::new(&std::env::temp_dir()).unwrap();
        let open = storage::open(&home.0.join(PRIMARY)).unwrap();
        let mut good = bundle(&open, &home.0, None).unwrap();
        let last = good.len() - 1;
        good[last] ^= 0xff;
        assert!(inspect(&good, false, "").is_err());
        assert!(inspect(&good[..140], false, "").is_err());
        for unsafe_name in [
            "../ta-da.sqlite3",
            "dreamscape-media/../../other.png",
            "dreamscape-media\\outside.png",
            "C:/drive.png",
        ] {
            let unsafe_file =
                encode(vec![(unsafe_name.into(), Zeroizing::new(vec![1, 2, 3]))]).unwrap();
            assert!(inspect(&unsafe_file, false, "").is_err());
        }
        open.execute_batch(
            "CREATE TRIGGER a_fake_rule AFTER INSERT ON tasks BEGIN DELETE FROM tasks; END;",
        )
        .unwrap();
        let unknown_schema = bundle(&open, &home.0, None).unwrap();
        assert!(inspect(&unknown_schema, false, "").is_err());
    }

    #[test]
    fn pc_activity_is_explicit_and_shared_validation_rejects_it() {
        let home = Temp::new(&std::env::temp_dir()).unwrap();
        let db = storage::open(&home.0.join(PRIMARY)).unwrap();
        let pc = storage::open_activity(&home.0.join(ACTIVITY)).unwrap();
        assert!(
            !inspect(&bundle(&db, &home.0, None).unwrap(), true, "")
                .unwrap()
                .includes_pc_activity
        );
        let included = bundle(&db, &home.0, Some(&pc)).unwrap();
        assert!(inspect(&included, true, "").unwrap().includes_pc_activity);
        assert!(inspect(&included, false, "").is_err());
    }

    #[test]
    fn readonly_workspace_rejects_replacement_and_retains_old_data() {
        let source = Temp::new(&std::env::temp_dir()).unwrap();
        let source_db = storage::open(&source.0.join(PRIMARY)).unwrap();
        let id = Uuid::new_v4().to_string();
        let file = format!("{id}.png");
        let png = image::DynamicImage::new_rgba8(2, 2);
        let source_media = media_folder(&source.0, true).unwrap();
        png.save(source_media.join(&file)).unwrap();
        source_db.execute(
            "INSERT INTO dream_assets(id,file_name,name,width,height,created_at) VALUES(?1,?2,'fixture',2,2,1)",
            params![id,file],
        ).unwrap();
        let archive = bundle(&source_db, &source.0, None).unwrap();
        let fingerprint = inspect(&archive, false, "").unwrap().fingerprint;
        let target = Temp::new(&std::env::temp_dir()).unwrap();
        let target_db = storage::open(&target.0.join(PRIMARY)).unwrap();
        add_task(&target_db, "Unchanged");
        drop(target_db);
        let mut read_only =
            Connection::open_with_flags(target.0.join(PRIMARY), OpenFlags::SQLITE_OPEN_READ_ONLY)
                .unwrap();
        assert!(
            restore(
                &mut read_only,
                &target.0,
                None,
                &archive,
                true,
                &fingerprint,
                "",
                PASSWORD
            )
            .is_err()
        );
        expect_task(&read_only, "Unchanged");
        assert!(!target.0.join(MEDIA).join(file).exists());
    }

    #[test]
    fn replacement_rolls_back_if_a_record_cannot_be_written() {
        let mut source = storage::open(Path::new(":memory:")).unwrap();
        add_task(&source, "Incoming task");
        source
            .execute_batch(
                "PRAGMA ignore_check_constraints=ON; UPDATE tasks SET priority='invalid';",
            )
            .unwrap();
        let data = source.serialize(MAIN_DB).unwrap();
        let mut target = storage::open(Path::new(":memory:")).unwrap();
        add_task(&target, "Original task");
        assert!(replace(&mut target, &data, &Media::new()).is_err());
        expect_task(&target, "Original task");
        assert!(
            target
                .db_config(DbConfig::SQLITE_DBCONFIG_ENABLE_FKEY)
                .unwrap()
        );
    }

    #[test]
    fn restore_recovery_storage_failure_leaves_the_destination_unchanged() {
        let source = Temp::new(&std::env::temp_dir()).unwrap();
        let source_db = storage::open(&source.0.join(PRIMARY)).unwrap();
        add_task(&source_db, "Incoming synthetic record");
        let archive = bundle(&source_db, &source.0, None).unwrap();
        let fingerprint = inspect(&archive, false, "").unwrap().fingerprint;

        let target = Temp::new(&std::env::temp_dir()).unwrap();
        let mut target_db = storage::open(&target.0.join(PRIMARY)).unwrap();
        add_task(&target_db, "Preserve before failed restore");
        fs::write(
            target.0.join("recovery-backups"),
            b"synthetic blocking file",
        )
        .unwrap();

        assert!(
            restore(
                &mut target_db,
                &target.0,
                None,
                &archive,
                true,
                &fingerprint,
                "",
                PASSWORD,
            )
            .is_err()
        );
        expect_task(&target_db, "Preserve before failed restore");
        assert_eq!(
            target_db
                .query_row(
                    "SELECT count(*) FROM tasks WHERE title='Incoming synthetic record'",
                    [],
                    |row| row.get::<_, i64>(0),
                )
                .unwrap(),
            0
        );
    }

    #[test]
    fn failed_activity_restore_rolls_back_primary_and_keeps_encrypted_recovery() {
        let source = Temp::new(&std::env::temp_dir()).unwrap();
        let source_db = storage::open(&source.0.join(PRIMARY)).unwrap();
        add_task(&source_db, "Incoming synthetic task");
        let source_activity = storage::open_activity(&source.0.join(ACTIVITY)).unwrap();
        source_activity
            .execute(
                "INSERT INTO activity_goals(id,title) VALUES('source-goal','Synthetic incoming goal')",
                [],
            )
            .unwrap();
        let archive = create(&source_db, &source.0, Some(&source_activity), PASSWORD).unwrap();
        let fingerprint = inspect(&archive, true, PASSWORD).unwrap().fingerprint;

        let target = Temp::new(&std::env::temp_dir()).unwrap();
        let mut target_db = storage::open(&target.0.join(PRIMARY)).unwrap();
        add_task(&target_db, "Original synthetic task");
        let target_activity = storage::open_activity(&target.0.join(ACTIVITY)).unwrap();
        target_activity
            .execute(
                "INSERT INTO activity_goals(id,title) VALUES('target-goal','Synthetic original goal')",
                [],
            )
            .unwrap();
        drop(target_activity);
        let mut readonly_activity =
            Connection::open_with_flags(target.0.join(ACTIVITY), OpenFlags::SQLITE_OPEN_READ_ONLY)
                .unwrap();

        assert!(
            restore(
                &mut target_db,
                &target.0,
                Some(&mut readonly_activity),
                &archive,
                true,
                &fingerprint,
                PASSWORD,
                PASSWORD,
            )
            .is_err()
        );
        expect_task(&target_db, "Original synthetic task");
        assert_eq!(
            target_db
                .query_row(
                    "SELECT count(*) FROM tasks WHERE title='Incoming synthetic task'",
                    [],
                    |row| row.get::<_, i64>(0),
                )
                .unwrap(),
            0
        );
        assert_eq!(
            readonly_activity
                .query_row(
                    "SELECT title FROM activity_goals WHERE id='target-goal'",
                    [],
                    |row| row.get::<_, String>(0),
                )
                .unwrap(),
            "Synthetic original goal"
        );
        let recovery_path = target.0.join("recovery-backups");
        let entries: Vec<_> = fs::read_dir(&recovery_path).unwrap().collect();
        assert_eq!(entries.len(), 1);
        let recovery_bytes = read_archive(&entries[0].as_ref().unwrap().path()).unwrap();
        let recovery = inspect(&recovery_bytes, true, PASSWORD).unwrap();
        assert!(recovery.includes_pc_activity);
    }

    #[test]
    fn backup_file_creation_never_overwrites_and_cleans_failed_temporary_files() {
        let home = Temp::new(&std::env::temp_dir()).unwrap();
        let destination = home.0.join("existing.tada");
        fs::write(&destination, b"pre-existing synthetic archive").unwrap();

        assert!(write_new(&destination, b"replacement bytes").is_err());
        assert_eq!(
            fs::read(&destination).unwrap(),
            b"pre-existing synthetic archive"
        );
        let files: Vec<_> = fs::read_dir(&home.0).unwrap().collect();
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].as_ref().unwrap().file_name(), "existing.tada");

        let fresh = home.0.join("fresh.tada");
        write_new(&fresh, b"synthetic encrypted archive bytes").unwrap();
        assert_eq!(
            fs::read(fresh).unwrap(),
            b"synthetic encrypted archive bytes"
        );
    }
}
