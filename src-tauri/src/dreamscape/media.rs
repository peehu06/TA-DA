use super::{Asset, editable, err, identifier, text};
use crate::storage::{self, Result};
use base64::{Engine, engine::general_purpose::STANDARD};
use image::{DynamicImage, ImageFormat, ImageReader, Limits};
use rusqlite::{Connection, OptionalExtension, Transaction, TransactionBehavior, params};
use std::{
    fs,
    io::{Cursor, Read},
    path::{Path, PathBuf},
};
#[cfg(any(all(feature = "desktop", windows), test))]
use std::{fs::OpenOptions, io::Write};
use uuid::Uuid;

const INPUT_LIMIT: usize = 12 * 1024 * 1024;
#[cfg(any(feature = "desktop", test))]
const EXPORT_LIMIT: usize = 32 * 1024 * 1024;
const FILE_LIMIT: u64 = 70 * 1024 * 1024;
const DIMENSION_LIMIT: u32 = 4096;

pub(crate) fn decode_payload(payload: &str, limit: usize) -> Result<Vec<u8>> {
    if payload.len() > limit.div_ceil(3) * 4 {
        return Err(err("This image exceeds the size limit."));
    }
    let bytes = STANDARD
        .decode(payload)
        .map_err(|_| err("Could not read this image."))?;
    if bytes.is_empty() || bytes.len() > limit {
        return Err(err("This image exceeds the size limit or is empty."));
    }
    Ok(bytes)
}

fn decode_image(bytes: &[u8], format: ImageFormat) -> Result<DynamicImage> {
    let mut reader = ImageReader::with_format(Cursor::new(bytes), format);
    let mut limits = Limits::default();
    limits.max_image_width = Some(DIMENSION_LIMIT);
    limits.max_image_height = Some(DIMENSION_LIMIT);
    limits.max_alloc = Some(96 * 1024 * 1024);
    reader.limits(limits.clone());
    let mut probe = ImageReader::with_format(Cursor::new(bytes), format);
    probe.limits(limits);
    let (width, height) = probe
        .into_dimensions()
        .map_err(|_| err("This image could not be decoded."))?;
    if width == 0 || height == 0 || width > DIMENSION_LIMIT || height > DIMENSION_LIMIT {
        return Err(err(
            "Choose an image no larger than 4,096 pixels on either side.",
        ));
    }
    reader
        .decode()
        .map_err(|_| err("This image is damaged or could not be decoded."))
}

fn folder(root: &Path) -> PathBuf {
    root.join("dreamscape-media")
}

fn safe_directory(root: &Path, create: bool) -> Result<PathBuf> {
    let path = folder(root);
    if create {
        fs::create_dir_all(&path)
            .map_err(|_| err("Could not create the local Dreamscape media folder."))?;
    }
    if !fs::symlink_metadata(&path)
        .is_ok_and(|entry| entry.file_type().is_dir() && !entry.file_type().is_symlink())
    {
        return Err(err("The Dreamscape media folder is unavailable."));
    }
    let local = root
        .canonicalize()
        .map_err(|_| err("The application data directory is unavailable."))?;
    let media = path
        .canonicalize()
        .map_err(|_| err("The Dreamscape media folder is unavailable."))?;
    if media.parent() != Some(local.as_path()) {
        return Err(err(
            "The Dreamscape media folder must be inside the application data directory.",
        ));
    }
    Ok(media)
}

pub(super) fn imported(name: &str, payload: &str) -> Result<(Vec<u8>, u32, u32)> {
    let image = validated_image(name, payload, INPUT_LIMIT)?;
    let (width, height) = (image.width(), image.height());
    let png = encode_png(image)?;
    if png.len() > INPUT_LIMIT {
        return Err(err(
            "The converted image is larger than the 12 MiB shared media limit.",
        ));
    }
    Ok((png, width, height))
}

fn validated_image(name: &str, payload: &str, limit: usize) -> Result<DynamicImage> {
    if !text(name, 240, true, false) || name.contains(['/', '\\', ':']) {
        return Err(err("Choose an image with a valid file name."));
    }
    let extension = Path::new(name)
        .extension()
        .and_then(|value| value.to_str())
        .map(str::to_ascii_lowercase);
    let declared = match extension.as_deref() {
        Some("png") => Some(ImageFormat::Png),
        Some("jpeg" | "jpg" | "jfif") => Some(ImageFormat::Jpeg),
        Some("webp") => Some(ImageFormat::WebP),
        None => None,
        _ => return Err(err("Choose a PNG, JPEG, or WebP image up to 12 MiB.")),
    };
    let bytes = decode_payload(payload, limit)?;
    let format = image::guess_format(&bytes).ok().filter(|format| {
        matches!(
            format,
            ImageFormat::Png | ImageFormat::Jpeg | ImageFormat::WebP
        )
    });
    if declared.is_some() && declared != format {
        return Err(err("The file content does not match its image extension."));
    }
    let format = format.ok_or(err("This file is not a readable PNG, JPEG, or WebP image."))?;
    decode_image(&bytes, format)
}

fn encode_png(image: DynamicImage) -> Result<Vec<u8>> {
    let mut buffer = Cursor::new(Vec::new());
    DynamicImage::ImageRgba8(image.into_rgba8())
        .write_to(&mut buffer, ImageFormat::Png)
        .map_err(|_| err("Could not prepare this image for local storage."))?;
    Ok(buffer.into_inner())
}

pub(crate) fn personalization_image(name: &str, payload: &str, max: u32) -> Result<Vec<u8>> {
    let image = validated_image(name, payload, 6 * 1024 * 1024)?;
    let image = if image.width().max(image.height()) > max {
        image.thumbnail(max, max)
    } else {
        image
    };
    encode_png(image)
}

pub(crate) fn check_backup_image(bytes: &[u8]) -> Result<()> {
    if image::guess_format(bytes).ok() != Some(ImageFormat::Png) {
        return Err(err("A backup contains an invalid Dreamscape PNG."));
    }
    decode_image(bytes, ImageFormat::Png)?;
    Ok(())
}

pub fn import_image(
    db: &Connection,
    root: &Path,
    id: &str,
    name: &str,
    payload: &str,
) -> Result<Asset> {
    let tx = Transaction::new_unchecked(db, TransactionBehavior::Immediate)?;
    let asset =
        import_image_in_transaction(&tx, root, id, &Uuid::new_v4().to_string(), name, payload)?;
    tx.commit()?;
    Ok(asset)
}

pub(crate) fn import_image_in_transaction(
    db: &Connection,
    _root: &Path,
    id: &str,
    asset_id: &str,
    name: &str,
    payload: &str,
) -> Result<Asset> {
    editable(db, id)?;
    identifier(asset_id)?;
    let count = db.query_row(
        "SELECT count(*) FROM dream_board_assets WHERE board_id=?1",
        [id],
        |r| r.get::<_, i64>(0),
    )?;
    if count >= 100 {
        return Err(err(
            "A board can keep up to 100 images in its media library.",
        ));
    }
    let (bytes, width, height) = imported(name, payload)?;
    let file_name = format!("{asset_id}.png");
    db.execute(
        "INSERT INTO dream_assets VALUES(?1,?2,?3,?4,?5,?6)",
        params![asset_id, file_name, name, width, height, storage::now()?],
    )?;
    db.execute(
        "INSERT INTO dream_asset_blobs VALUES(?1,?2)",
        params![asset_id, bytes],
    )?;
    db.execute(
        "INSERT INTO dream_board_assets VALUES(?1,?2)",
        params![id, asset_id],
    )?;
    Ok(Asset {
        id: asset_id.to_owned(),
        name: name.to_owned(),
        width,
        height,
    })
}

pub fn asset_bytes(db: &Connection, root: &Path, id: &str) -> Result<Vec<u8>> {
    identifier(id)?;
    let expected = format!("{id}.png");
    if !db.query_row(
        "SELECT EXISTS(SELECT 1 FROM dream_assets WHERE id=?1 AND file_name=?2)",
        params![id, expected],
        |r| r.get::<_, bool>(0),
    )? {
        return Err(err("This image is unavailable."));
    }
    if let Some(bytes) = db
        .query_row(
            "SELECT png FROM dream_asset_blobs WHERE asset_id=?1",
            [id],
            |row| row.get(0),
        )
        .optional()?
    {
        return Ok(bytes);
    }
    let path = safe_directory(root, false)?.join(expected);
    if !fs::symlink_metadata(&path)
        .is_ok_and(|meta| meta.file_type().is_file() && meta.len() <= FILE_LIMIT)
    {
        return Err(err("This local image file is missing or invalid."));
    }
    let mut bytes = Vec::new();
    fs::File::open(&path)
        .and_then(|file| file.take(FILE_LIMIT + 1).read_to_end(&mut bytes))
        .map_err(|_| err("Could not open this local image."))?;
    if bytes.len() as u64 > FILE_LIMIT {
        return Err(err("This image file is too large."));
    }
    Ok(bytes)
}

pub(crate) fn cleanup(db: &Connection, root: &Path) -> Result<()> {
    db.execute("DELETE FROM dream_assets WHERE NOT EXISTS(SELECT 1 FROM dream_board_assets b WHERE b.asset_id=dream_assets.id)",[])?;
    let Ok(dir) = safe_directory(root, false) else {
        return Ok(());
    };
    let Ok(entries) = fs::read_dir(dir) else {
        return Ok(());
    };
    for entry in entries.flatten() {
        if !entry.file_type().is_ok_and(|kind| kind.is_file()) {
            continue;
        }
        let path = entry.path();
        if path.extension().and_then(|value| value.to_str()) != Some("png") {
            continue;
        }
        let Some(id) = path.file_stem().and_then(|value| value.to_str()) else {
            continue;
        };
        if identifier(id).is_err() {
            continue;
        }
        if !db.query_row(
            "SELECT EXISTS(SELECT 1 FROM dream_assets a WHERE id=?1 AND NOT EXISTS (SELECT 1 FROM dream_asset_blobs b WHERE b.asset_id=a.id))",
            [id],
            |r| r.get::<_, bool>(0),
        )? {
            let _ = fs::remove_file(path);
        }
    }
    Ok(())
}

#[cfg(any(feature = "desktop", test))]
pub(super) fn export_bytes(payload: &str) -> Result<Vec<u8>> {
    let bytes = decode_payload(payload, EXPORT_LIMIT)?;
    if image::guess_format(&bytes).ok() != Some(ImageFormat::Png) {
        return Err(err("Choose a valid PNG export."));
    }
    let image = decode_image(&bytes, ImageFormat::Png)?;
    if !matches!(
        (image.width(), image.height()),
        (1600, 1000) | (1920, 1200) | (2560, 1600) | (3200, 2000)
    ) {
        return Err(err("Choose one of the supported export resolutions."));
    }
    Ok(bytes)
}

#[cfg(all(feature = "desktop", windows))]
fn suggested_name(name: &str) -> String {
    let stripped = name
        .chars()
        .filter(|c| {
            !c.is_control() && !matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*')
        })
        .take(100)
        .collect::<String>();
    let title = stripped.trim_matches([' ', '.']);
    format!(
        "{}.png",
        if title.is_empty() {
            "Dreamscape"
        } else {
            title
        }
    )
}

#[cfg(any(all(feature = "desktop", windows), test))]
pub(super) fn write_export(path: &Path, bytes: &[u8]) -> Result<()> {
    if !path.is_absolute()
        || !path
            .extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(|ext| ext.eq_ignore_ascii_case("png"))
    {
        return Err(err(
            "Choose an absolute path ending in .png in the Save dialog.",
        ));
    }
    let parent = path
        .parent()
        .ok_or(err("Choose an existing folder for this PNG."))?;
    let temporary = parent.join(format!(".ta-da-{}.tmp", Uuid::new_v4()));
    let result = (|| -> std::io::Result<()> {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temporary)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temporary, path)?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(temporary);
        return Err(err("Could not save the PNG to your selected location."));
    }
    Ok(())
}

#[cfg(feature = "desktop")]
pub fn export_png(
    window: &tauri::WebviewWindow,
    name: &str,
    payload: &str,
) -> Result<Option<String>> {
    let bytes = export_bytes(payload)?;
    #[cfg(windows)]
    {
        let Some(mut path) = rfd::FileDialog::new()
            .set_parent(window)
            .add_filter("PNG image", &["png"])
            .set_file_name(suggested_name(name))
            .save_file()
        else {
            return Ok(None);
        };
        if path.extension().is_none() {
            path.set_extension("png");
        }
        write_export(&path, &bytes)?;
        Ok(path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned()))
    }
    #[cfg(not(windows))]
    {
        let _ = (window, name, bytes);
        Err(err("The Dreamscape save dialog requires Windows."))
    }
}
