use crate::{database::Database, storage::Result};
use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::{AppHandle, LogicalSize, Manager, PhysicalPosition, PhysicalSize, Window};

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Behavior {
    pub(crate) close_to_tray: bool,
    pub(crate) minimize_to_tray: bool,
    remember_size: bool,
    remember_position: bool,
    pub(crate) start_in_tray: bool,
}

impl Default for Behavior {
    fn default() -> Self {
        Self {
            close_to_tray: true,
            minimize_to_tray: false,
            remember_size: false,
            remember_position: false,
            start_in_tray: false,
        }
    }
}

type Frame = (PhysicalSize<u32>, PhysicalPosition<i32>);
pub(crate) struct WindowState {
    behavior: Mutex<Behavior>,
    compact_frame: Mutex<Option<Frame>>,
}

pub(crate) fn behavior(app: &AppHandle) -> Behavior {
    app.try_state::<WindowState>()
        .and_then(|state| state.behavior.lock().ok().map(|options| *options))
        .unwrap_or_default()
}

fn load(db: &Connection) -> Result<(Behavior, Option<Frame>)> {
    Ok(db.query_row(
        "SELECT close_to_tray,minimize_to_tray,remember_size,remember_position,start_in_tray,
                width,height,left_px,top_px FROM desktop_preferences WHERE id=1",
        [],
        |row| {
            let preferences = Behavior {
                close_to_tray: row.get(0)?,
                minimize_to_tray: row.get(1)?,
                remember_size: row.get(2)?,
                remember_position: row.get(3)?,
                start_in_tray: row.get(4)?,
            };
            let frame = row
                .get::<_, Option<u32>>(5)?
                .zip(row.get::<_, Option<u32>>(6)?)
                .zip(
                    row.get::<_, Option<i32>>(7)?
                        .zip(row.get::<_, Option<i32>>(8)?),
                )
                .map(|((width, height), (x, y))| {
                    (
                        PhysicalSize::new(width, height),
                        PhysicalPosition::new(x, y),
                    )
                });
            Ok((preferences, frame))
        },
    )?)
}

fn save(db: &Connection, options: Behavior) -> Result<()> {
    db.execute(
        "UPDATE desktop_preferences SET close_to_tray=?1,minimize_to_tray=?2,
         remember_size=?3,remember_position=?4,start_in_tray=?5 WHERE id=1",
        params![
            options.close_to_tray,
            options.minimize_to_tray,
            options.remember_size,
            options.remember_position,
            options.start_in_tray
        ],
    )?;
    Ok(())
}

pub(crate) fn setup(app: &AppHandle, db: &Database) {
    let (options, frame) = db.run(load).unwrap_or_default();
    app.manage(WindowState {
        behavior: Mutex::new(options),
        compact_frame: Mutex::new(None),
    });
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let Some((size, position)) = frame else {
        return;
    };
    if options.remember_size
        && (400..=7680).contains(&size.width)
        && (400..=4320).contains(&size.height)
    {
        let _ = window.set_size(size);
    }
    let visible = window.available_monitors().is_ok_and(|monitors| {
        monitors.iter().any(|monitor| {
            let origin = monitor.position();
            let area = monitor.size();
            let x = i64::from(position.x) - i64::from(origin.x);
            let y = i64::from(position.y) - i64::from(origin.y);
            x >= 0 && y >= 0 && x + 64 < i64::from(area.width) && y + 64 < i64::from(area.height)
        })
    });
    if options.remember_position && visible {
        let _ = window.set_position(position);
    }
}

#[cfg(windows)]
pub(crate) fn reload_behavior(app: &AppHandle, db: &Database) {
    if let Ok((options, _)) = db.run(load) {
        if let Ok(mut current) = app.state::<WindowState>().behavior.lock() {
            *current = options;
        }
    }
}

pub(crate) fn remember(window: &Window) {
    if window.is_minimized().unwrap_or(true) || window.is_maximized().unwrap_or(true) {
        return;
    }
    let options = behavior(window.app_handle());
    if !options.remember_size && !options.remember_position {
        return;
    }
    let compact = window
        .try_state::<WindowState>()
        .and_then(|state| state.compact_frame.lock().ok().and_then(|frame| *frame));
    let Some((size, position)) =
        compact.or_else(|| window.inner_size().ok().zip(window.outer_position().ok()))
    else {
        return;
    };
    if let Some(db) = window.try_state::<Database>() {
        let _ = db.run(|db| {
            db.execute(
                "UPDATE desktop_preferences SET width=?1,height=?2,left_px=?3,top_px=?4 WHERE id=1",
                params![size.width, size.height, position.x, position.y],
            )?;
            Ok(())
        });
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", tag = "type", deny_unknown_fields)]
pub(crate) enum Action {
    Save { options: Behavior },
    Compact { enabled: bool },
    Quit,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Snapshot {
    options: Behavior,
    compact: bool,
    tray_available: bool,
}

#[tauri::command]
pub(crate) async fn desktop_window(
    app: AppHandle,
    action: Option<Action>,
) -> std::result::Result<Snapshot, String> {
    let state = app.state::<WindowState>();
    let tray = app.tray_by_id("ta-da").is_some();
    match action {
        Some(Action::Save { options }) => {
            if (options.start_in_tray || options.minimize_to_tray) && !tray {
                return Err("The system tray is unavailable in this session.".into());
            }
            app.state::<Database>().run(|db| save(db, options))?;
            *state
                .behavior
                .lock()
                .map_err(|_| "Could not change desktop behavior.")? = options;
        }
        Some(Action::Compact { enabled }) => {
            let window = app
                .get_webview_window("main")
                .ok_or("The TA-DA window is unavailable.")?;
            let mut compact = state
                .compact_frame
                .lock()
                .map_err(|_| "Could not resize the window.")?;
            let failure = |_| "Could not resize the window.";
            if enabled && compact.is_none() {
                if window.is_maximized().unwrap_or(false) {
                    window.unmaximize().map_err(failure)?;
                }
                let frame = (
                    window.inner_size().map_err(failure)?,
                    window.outer_position().map_err(failure)?,
                );
                window
                    .set_min_size(Some(LogicalSize::new(380, 470)))
                    .map_err(failure)?;
                if let Err(error) = window.set_size(LogicalSize::new(440, 670)) {
                    let _ = window.set_min_size(Some(LogicalSize::new(680, 540)));
                    return Err(failure(error).into());
                }
                *compact = Some(frame);
            } else if !enabled && let Some((size, position)) = *compact {
                window
                    .set_min_size(Some(LogicalSize::new(680, 540)))
                    .map_err(failure)?;
                window.set_size(size).map_err(failure)?;
                let _ = window.set_position(position);
                *compact = None;
            }
        }
        Some(Action::Quit) => super::quit(&app),
        None => {}
    }
    let compact = state
        .compact_frame
        .lock()
        .map_err(|_| "Could not read window mode.")?
        .is_some();
    Ok(Snapshot {
        options: behavior(&app),
        compact,
        tray_available: tray,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn desktop_behavior_keeps_tray_defaults_and_saves_independent_flags() {
        let db = crate::storage::open(std::path::Path::new(":memory:")).unwrap();
        let (mut options, geometry) = load(&db).unwrap();
        assert!(options.close_to_tray && !options.start_in_tray && !options.minimize_to_tray);
        assert!(geometry.is_none());
        options.close_to_tray = false;
        options.remember_size = true;
        save(&db, options).unwrap();
        let (stored, _) = load(&db).unwrap();
        assert!(!stored.close_to_tray && stored.remember_size && !stored.remember_position);
    }
}
