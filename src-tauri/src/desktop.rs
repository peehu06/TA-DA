#[cfg(windows)]
use crate::activity::windows as activity;
use crate::{
    database::Database,
    reminders::{self, Response},
    storage,
};
use std::{
    sync::{
        Mutex,
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc,
    },
    time::Duration,
};
use tauri::{App, AppHandle, Emitter, Manager, WindowEvent};
use tauri_plugin_autostart::ManagerExt;
#[cfg(windows)]
pub(crate) mod data;
pub(crate) mod window;

#[cfg(windows)]
mod toast;

const CHANGED: &str = "reminders-changed";

enum Job {
    Wake,
    Respond(String, i64, Response),
    Open,
    Stop,
}

struct Desktop {
    sender: mpsc::Sender<Job>,
    tray: AtomicBool,
    quitting: AtomicBool,
    open_request: AtomicU64,
    permission: Mutex<&'static str>,
}

pub fn wake(app: &AppHandle) {
    if let Some(state) = app.try_state::<Desktop>() {
        let _ = state.sender.send(Job::Wake);
    }
}

pub fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn show_reminders(app: &AppHandle) {
    app.state::<Desktop>()
        .open_request
        .fetch_add(1, Ordering::Relaxed);
    show(app);
    let _ = app.emit(CHANGED, ());
}

fn scheme(identifier: &str) -> String {
    format!("{}-reminder", identifier.replace('.', "-"))
}

fn parse_activation(scheme: &str, link: &str) -> Option<Job> {
    let path = link.strip_prefix(scheme)?.strip_prefix("://")?;
    if matches!(path, "open" | "open/") {
        return Some(Job::Open);
    }
    let mut parts = path.strip_prefix("occurrence/")?.split('/');
    let id = uuid::Uuid::parse_str(parts.next()?).ok()?.to_string();
    let attempt = parts
        .next()?
        .parse::<i64>()
        .ok()
        .filter(|attempt| *attempt > 0)?;
    let response = match parts.next()? {
        "snooze" => Response::Snooze,
        "dismiss" => Response::Dismiss,
        "complete" => Response::Complete,
        _ => return None,
    };
    if parts.next().is_some() {
        return None;
    }
    Some(Job::Respond(id, attempt, response))
}

pub fn activation(app: &AppHandle, args: &[String]) -> bool {
    let [_, link] = args else {
        return false;
    };
    let Some(job) = parse_activation(&scheme(&app.config().identifier), link) else {
        return false;
    };
    app.try_state::<Desktop>()
        .is_some_and(|state| state.sender.send(job).is_ok())
}

fn quit(app: &AppHandle) {
    let state = app.state::<Desktop>();
    state.quitting.store(true, Ordering::Relaxed);
    if let Some(view) = app.get_webview_window("main") {
        window::remember(&view.as_ref().window());
    }
    #[cfg(windows)]
    activity::stop_from_tray(app, false);
    let _ = state.sender.send(Job::Stop);
    app.exit(0);
}

fn tray_image() -> tauri::image::Image<'static> {
    tauri::image::Image::from_bytes(include_bytes!("../icons/32x32.png"))
        .expect("bundled TA-DA tray icon must remain a valid PNG")
}

pub fn setup(app: &mut App, db: Database) -> std::result::Result<(), Box<dyn std::error::Error>> {
    use tauri::menu::{Menu, MenuItem};
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
    let (sender, receiver) = mpsc::channel();
    window::setup(app.handle(), &db);
    app.manage(Desktop {
        sender: sender.clone(),
        tray: AtomicBool::new(false),
        quitting: AtomicBool::new(false),
        open_request: AtomicU64::new(0),
        permission: Mutex::new(if cfg!(windows) {
            "checking"
        } else {
            "unavailable"
        }),
    });
    let open = MenuItem::with_id(app, "open", "Open TA-DA", true, None::<&str>)?;
    let reminders = MenuItem::with_id(app, "reminders", "Reminder Center", true, None::<&str>)?;
    let exit = MenuItem::with_id(app, "quit", "Quit TA-DA", true, None::<&str>)?;
    #[cfg(windows)]
    let menu = {
        let status = MenuItem::with_id(
            app,
            "activity-status",
            "TA-DA · PC Activity off",
            false,
            None::<&str>,
        )?;
        let pause = MenuItem::with_id(
            app,
            "activity-pause",
            "Pause PC Activity",
            true,
            None::<&str>,
        )?;
        let stop = MenuItem::with_id(app, "activity-stop", "Stop PC Activity", true, None::<&str>)?;
        let menu = Menu::with_items(app, &[&open, &reminders, &status, &pause, &stop, &exit])?;
        app.manage(activity::TrayStatus(status));
        menu
    };
    #[cfg(not(windows))]
    let menu = Menu::with_items(app, &[&open, &reminders, &exit])?;
    let tray_available = TrayIconBuilder::with_id("ta-da")
        .icon(tray_image())
        .tooltip(if cfg!(windows) {
            "TA-DA · PC Activity off"
        } else {
            "TA-DA reminders"
        })
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show(app),
            "reminders" => show_reminders(app),
            #[cfg(windows)]
            "activity-pause" => activity::stop_from_tray(app, true),
            #[cfg(windows)]
            "activity-stop" => activity::stop_from_tray(app, false),
            "quit" => quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) {
                show(tray.app_handle());
            }
        })
        .build(app)
        .is_ok();
    app.state::<Desktop>()
        .tray
        .store(tray_available, Ordering::Relaxed);
    let args: Vec<_> = std::env::args().collect();
    let link_action = args
        .get(1)
        .and_then(|link| parse_activation(&scheme(&app.config().identifier), link));
    let background = args.iter().any(|arg| arg == "--tray")
        || matches!(link_action, Some(Job::Respond(..)))
        || (link_action.is_none() && window::behavior(app.handle()).start_in_tray);
    if !tray_available || !background {
        show(app.handle());
    }
    activation(app.handle(), &args);
    let handle = app.handle().clone();
    std::thread::Builder::new()
        .name("ta-da-reminders".into())
        .spawn(move || worker(handle, db, receiver))?;
    Ok(())
}

pub fn window_event(window: &tauri::Window, event: &WindowEvent) {
    match event {
        WindowEvent::CloseRequested { api, .. } => {
            let state = window.state::<Desktop>();
            if !state.quitting.load(Ordering::Relaxed) {
                api.prevent_close();
                window::remember(window);
                if !state.tray.load(Ordering::Relaxed)
                    || !window::behavior(window.app_handle()).close_to_tray
                    || window.hide().is_err()
                {
                    quit(window.app_handle());
                }
            }
        }
        WindowEvent::Resized(_) | WindowEvent::Focused(false)
            if window.is_minimized().unwrap_or(false)
                && window::behavior(window.app_handle()).minimize_to_tray
                && window.app_handle().tray_by_id("ta-da").is_some() =>
        {
            let _ = window.hide();
        }
        WindowEvent::Focused(true) => wake(window.app_handle()),
        _ => {}
    }
}

fn worker(app: AppHandle, db: Database, receiver: mpsc::Receiver<Job>) {
    #[cfg(windows)]
    let mut native = None;
    let mut logged = false;
    #[cfg(windows)]
    let mut activity_logged = false;
    loop {
        #[cfg(windows)]
        {
            if native.is_none() {
                native = toast::WindowsToasts::new(&app.config().identifier).ok();
            }
            let permission = native
                .as_ref()
                .map_or("unavailable", |native| native.permission());
            let state = app.state::<Desktop>();
            if let Ok(mut old) = state.permission.lock() {
                if *old != permission {
                    *old = permission;
                    let _ = app.emit(CHANGED, ());
                }
            }
        }
        #[cfg(windows)]
        let (sound, snooze_minutes) = db
            .run(|conn| {
                let options = reminders::settings(conn)?;
                let sound = if storage::notification_audio(conn)? {
                    options.sound.unwrap_or_default()
                } else {
                    reminders::Sound::Silent
                };
                Ok((sound, options.snooze_minutes.unwrap_or(10)))
            })
            .unwrap_or((reminders::Sound::Silent, 10));
        #[cfg(windows)]
        let deliver = |delivery: &reminders::Delivery| {
            native.as_ref().is_some_and(|native| {
                match native.send(delivery, sound, snooze_minutes) {
                    Ok(()) => true,
                    Err(error) => {
                        eprintln!(
                            "TA-DA could not submit a reminder to Windows ({:#010x}).",
                            error.code().0 as u32
                        );
                        false
                    }
                }
            })
        };
        #[cfg(windows)]
        let local_reminders_allowed = db
            .run(crate::workspace::connected_in_db)
            .is_ok_and(|connected| !connected);
        #[cfg(not(windows))]
        let local_reminders_allowed = true;
        if local_reminders_allowed {
            match db.run(|conn| {
                let result = reminders::reconcile(conn, &chrono::Local, storage::now()?)?;
                for delivery in &result.deliveries {
                    #[cfg(windows)]
                    let sent = deliver(delivery);
                    #[cfg(not(windows))]
                    let sent = false;
                    reminders::finish_delivery(conn, delivery, sent)?;
                }
                Ok(result.changed)
            }) {
                Ok(changed) => {
                    logged = false;
                    if changed {
                        let _ = app.emit(CHANGED, ());
                    }
                }
                Err(error) => {
                    if !logged {
                        eprintln!("TA-DA reminders: {error}");
                        logged = true;
                    }
                }
            }
        }
        #[cfg(windows)]
        match app.state::<activity::Service>().tick(&db, deliver) {
            Ok(changed) => {
                activity_logged = false;
                if changed {
                    let _ = app.emit(CHANGED, ());
                }
            }
            Err(error) if !activity_logged => {
                activity_logged = true;
                eprintln!("TA-DA PC Activity: {error}");
            }
            Err(_) => {}
        }
        #[cfg(windows)]
        let interval = if app.state::<activity::Service>().sampling() {
            2
        } else {
            4
        };
        #[cfg(not(windows))]
        let interval = 4;
        match receiver.recv_timeout(Duration::from_secs(interval)) {
            Ok(Job::Stop) | Err(mpsc::RecvTimeoutError::Disconnected) => break,
            Ok(Job::Open) => show_reminders(&app),
            Ok(Job::Respond(id, attempt, response)) => {
                #[cfg(windows)]
                if app
                    .state::<activity::Service>()
                    .respond(&id, response, Some(attempt), snooze_minutes)
                    .unwrap_or(false)
                {
                    let _ = app.emit(CHANGED, ());
                    continue;
                }
                #[cfg(windows)]
                if db.run(crate::workspace::connected_in_db).unwrap_or(true) {
                    continue;
                }
                if db
                    .run(|conn| {
                        reminders::respond(conn, &id, response, Some(attempt), storage::now()?)
                    })
                    .is_ok()
                {
                    let _ = app.emit(CHANGED, ());
                }
            }
            Ok(Job::Wake) | Err(mpsc::RecvTimeoutError::Timeout) => {}
        }
    }
}

pub fn reminder_history(app: &AppHandle, snapshot: &mut reminders::Snapshot) {
    #[cfg(windows)]
    let _ = app.state::<activity::Service>().add_history(snapshot);
    #[cfg(not(windows))]
    let _ = (app, snapshot);
}

pub fn respond_to_break(app: &AppHandle, action: &reminders::Action) -> Result<bool, String> {
    #[cfg(windows)]
    if let reminders::Action::Respond { id, response } = action {
        let minutes = app
            .state::<Database>()
            .run(reminders::settings)?
            .snooze_minutes
            .unwrap_or(10);
        if let Ok(true) = app
            .state::<activity::Service>()
            .respond(id, *response, None, minutes)
        {
            return Ok(true);
        }
    }
    let _ = (app, action);
    Ok(false)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopOptions {
    permission: &'static str,
    launch_at_login: Option<bool>,
    tray_available: bool,
    open_request: u64,
}

#[derive(serde::Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum DesktopAction {
    LaunchAtLogin { enabled: bool },
    WindowsSettings,
}

#[tauri::command]
pub fn reminder_desktop(
    app: AppHandle,
    action: Option<DesktopAction>,
) -> Result<DesktopOptions, String> {
    let startup = app.autolaunch();
    match action {
        Some(DesktopAction::LaunchAtLogin { enabled }) => {
            let result = if enabled {
                startup.enable()
            } else {
                startup.disable()
            };
            result.map_err(|_| "Could not change launch at login.")?;
        }
        Some(DesktopAction::WindowsSettings) => {
            #[cfg(windows)]
            toast::open_settings().map_err(|_| "Could not open Windows notification settings.")?;
            #[cfg(not(windows))]
            return Err("Windows notification settings are unavailable on this platform.".into());
        }
        None => {}
    }
    let state = app.state::<Desktop>();
    let permission = *state
        .permission
        .lock()
        .map_err(|_| "Could not read the Windows notification setting.")?;
    Ok(DesktopOptions {
        permission,
        launch_at_login: startup.is_enabled().ok(),
        tray_available: state.tray.load(Ordering::Relaxed),
        open_request: state.open_request.load(Ordering::Relaxed),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn native_activation_accepts_only_the_app_scheme_and_known_attempt_actions() {
        let scheme = "app-tada-reminder";
        let id = "00000000-0000-4000-8000-000000000000";
        assert!(matches!(
            parse_activation(scheme, &format!("{scheme}://occurrence/{id}/1/snooze")),
            Some(Job::Respond(_, 1, Response::Snooze))
        ));
        assert!(matches!(
            parse_activation(scheme, &format!("{scheme}://open/")),
            Some(Job::Open)
        ));
        assert!(parse_activation(scheme, &format!("https://occurrence/{id}/1/complete")).is_none());
        assert!(
            parse_activation(scheme, &format!("{scheme}://occurrence/{id}/0/complete")).is_none()
        );
        assert!(
            parse_activation(
                scheme,
                &format!("{scheme}://occurrence/{id}/1/complete/extra")
            )
            .is_none()
        );
    }
}
