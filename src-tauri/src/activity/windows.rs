use super::*;
use crate::{database::Database, reminders};
use ::windows::{
    Win32::{
        Foundation::{CloseHandle, HANDLE},
        System::{
            StationsAndDesktops::{
                CloseDesktop, DESKTOP_CONTROL_FLAGS, DESKTOP_READOBJECTS,
                GetUserObjectInformationW, OpenInputDesktop, UOI_NAME,
            },
            SystemInformation::GetTickCount64,
            Threading::{
                OpenProcess, PROCESS_NAME_FORMAT, PROCESS_QUERY_LIMITED_INFORMATION,
                QueryFullProcessImageNameW,
            },
        },
        UI::{
            Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO},
            WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId},
        },
    },
    core::PWSTR,
};
use chrono::Timelike;
use std::{path::PathBuf, sync::Mutex};
use tauri::{AppHandle, Emitter, Manager};

struct Local {
    db: Connection,
    tracker: Tracker,
    last_flush: u64,
    last_prune: u64,
}

pub(crate) struct Service {
    folder: PathBuf,
    local: Mutex<Option<Local>>,
}

impl Service {
    pub(crate) fn protection_status(
        &self,
    ) -> std::result::Result<crate::database_protection::Status, String> {
        self.run(|_| {
            crate::database_protection::status(
                &self.folder.join("pc-activity.sqlite3"),
                &crate::database_protection::KeySource::Windows,
            )
        })
        .map_err(StorageError::for_ui)
    }

    pub(crate) fn upgrade_protection(
        &self,
        main: &Database,
        password: &str,
    ) -> std::result::Result<Option<String>, String> {
        use crate::database_protection::{self, KeySource};
        crate::protection::new_password(password).map_err(StorageError::for_ui)?;
        let mut slot = self
            .local
            .lock()
            .map_err(|_| "PC Activity is unavailable.")?;
        let path = self.folder.join("pc-activity.sqlite3");
        if !database_protection::status(&path, &KeySource::Windows)
            .map_err(StorageError::for_ui)?
            .upgrade_available
        {
            return Ok(None);
        }
        if let Some(local) = slot.as_mut() {
            apply(
                &local.db,
                &mut local.tracker,
                Action::Stop,
                storage::now().map_err(StorageError::for_ui)?,
            )
            .map_err(StorageError::for_ui)?;
        }
        let mut connection = slot.take().map(|local| local.db);
        let result =
            database_protection::upgrade(&mut connection, &path, &KeySource::Windows, true, |pc| {
                main.run(|db| crate::backup::save_recovery(db, main.folder(), Some(pc), password))
                    .map_err(|_| {
                        StorageError::Message(
                            "Could not create a verified encrypted PC Activity recovery backup.",
                        )
                    })
            });
        if let Some(db) = connection {
            *slot = Some(Local {
                db,
                tracker: Tracker::default(),
                last_flush: 0,
                last_prune: uptime(),
            });
        }
        result.map_err(StorageError::for_ui)
    }

    pub(crate) fn backup_access<T>(
        &self,
        stop: bool,
        operation: impl FnOnce(&mut Connection) -> std::result::Result<T, String>,
    ) -> std::result::Result<T, String> {
        self.run(|local| {
            if stop {
                apply(&local.db, &mut local.tracker, Action::Stop, storage::now()?)?;
            } else {
                flush(&local.db, &mut local.tracker)?;
            }
            Ok(operation(&mut local.db))
        })
        .map_err(StorageError::for_ui)?
    }

    pub(crate) fn sampling(&self) -> bool {
        self.local.lock().is_ok_and(|local| {
            local
                .as_ref()
                .is_some_and(|local| local.tracker.mode == Mode::Tracking)
        })
    }

    pub(crate) fn new(folder: PathBuf) -> Self {
        Self {
            folder,
            local: Mutex::new(None),
        }
    }

    fn run<T>(&self, f: impl FnOnce(&mut Local) -> Result<T>) -> Result<T> {
        let mut slot = self
            .local
            .lock()
            .map_err(|_| StorageError::Message("PC Activity is unavailable."))?;
        if slot.is_none() {
            std::fs::create_dir_all(&self.folder)
                .map_err(|_| StorageError::Message("Could not open local PC Activity storage."))?;
            let db = crate::database_protection::connect(
                &self.folder.join("pc-activity.sqlite3"),
                &crate::database_protection::KeySource::Windows,
                true,
            )?;
            db.pragma_update(None, "secure_delete", true)?;
            let (_, prefs) = read_preferences(&db)?;
            let tx = Transaction::new_unchecked(&db, TransactionBehavior::Immediate)?;
            cancel_breaks(&tx)?;
            prune(&tx, prefs.retention, storage::now()?)?;
            tx.commit()?;
            *slot = Some(Local {
                db,
                tracker: Tracker::default(),
                last_flush: 0,
                last_prune: uptime(),
            });
        }
        f(slot.as_mut().unwrap())
    }

    pub(crate) fn tick(
        &self,
        main: &Database,
        handle_delivery: impl Fn(&reminders::Delivery) -> bool,
    ) -> std::result::Result<bool, String> {
        let settings = self
            .sampling()
            .then(|| main.run(reminders::settings))
            .transpose()?;
        self.run(|local| {
            let now = storage::now()?;
            let uptime = uptime();
            let (_, prefs) = read_preferences(&local.db)?;
            if uptime.saturating_sub(local.last_prune) >= 3_600_000 {
                let tx = Transaction::new_unchecked(&local.db, TransactionBehavior::Immediate)?;
                prune(&tx, prefs.retention, now)?;
                tx.commit()?;
                local.last_prune = uptime;
            }
            let Some(settings) = settings.filter(|_| local.tracker.mode == Mode::Tracking) else {
                return cancel_breaks(&local.db);
            };
            let observation = match observe(prefs.idle_seconds) {
                Some(Observation::Active { identity, .. }) if excluded(&local.db, &identity)? => {
                    None
                }
                observation => observation,
            };
            let wall = chrono::Local::now();
            let minute = wall.hour() * 60 + wall.minute();
            let in_hours = within_hours(minute, prefs.break_start, prefs.break_end);
            local.tracker.accept(
                Sample {
                    wall: now,
                    uptime,
                    observation,
                },
                in_hours,
            );
            if uptime.saturating_sub(local.last_flush) >= 20_000
                || local.tracker.pending.len() >= 30
            {
                flush(&local.db, &mut local.tracker)?;
                local.last_flush = uptime;
            }
            if !prefs.break_enabled
                || !in_hours
                || local.tracker.active_ms == 0
                || !settings.enabled
            {
                return cancel_breaks(&local.db);
            }
            let mut changed = false;
            if local.tracker.break_ms >= i64::from(prefs.break_minutes) * 60_000
                && !local.tracker.break_sent
                && !reminders::in_quiet_hours(&settings, &chrono::Local, now)
            {
                reminders::queue_screen_break(&local.db, &prefs.break_message, &wall, now)?;
                local.tracker.break_sent = true;
                changed = true;
            }
            if !changed && !local.db.query_row(
                "SELECT EXISTS(SELECT 1 FROM reminder_history WHERE status IN ('queued','snoozed'))", [],
                |row| row.get::<_, bool>(0),
            )? {
                return Ok(false);
            }
            let result = reminders::reconcile_with_settings(&local.db, &chrono::Local, now, &settings)?;
            for delivery in &result.deliveries {
                reminders::finish_delivery(&local.db, delivery, handle_delivery(delivery))?;
            }
            Ok(changed || result.changed)
        })
        .map_err(StorageError::for_ui)
    }

    pub(crate) fn add_history(
        &self,
        snapshot: &mut reminders::Snapshot,
    ) -> std::result::Result<(), String> {
        self.run(|local| reminders::append_screen_breaks(snapshot, &local.db))
            .map_err(StorageError::for_ui)
    }

    pub(crate) fn respond(
        &self,
        id: &str,
        response: reminders::Response,
        attempt: Option<i64>,
        snooze_minutes: u32,
    ) -> std::result::Result<bool, String> {
        self.run(|local| {
            let found = local.db.query_row(
                "SELECT EXISTS(SELECT 1 FROM reminder_history h JOIN activity_breaks b
                 ON b.reminder_id=h.reminder_id WHERE h.id=?1)",
                [id],
                |r| r.get::<_, bool>(0),
            )?;
            if found {
                reminders::respond_with_snooze(
                    &local.db,
                    id,
                    response,
                    attempt,
                    storage::now()?,
                    snooze_minutes,
                )?;
            }
            Ok(found)
        })
        .map_err(StorageError::for_ui)
    }
}

fn update_tray(app: &AppHandle, mode: Mode) {
    let text = match mode {
        Mode::Off => "TA-DA · PC Activity off",
        Mode::Tracking => "TA-DA · PC Activity tracking",
        Mode::Paused => "TA-DA · PC Activity paused",
    };
    if let Some(tray) = app.tray_by_id("ta-da") {
        let _ = tray.set_tooltip(Some(text));
    }
    if let Some(item) = app.try_state::<TrayStatus>() {
        let _ = item.0.set_text(text);
    }
    let _ = app.emit("pc-activity-status", ());
}

pub(crate) fn refresh_stopped(app: &AppHandle) {
    update_tray(app, Mode::Off);
}

pub(crate) struct TrayStatus(pub tauri::menu::MenuItem<tauri::Wry>);

pub(crate) fn stop_from_tray(app: &AppHandle, pause: bool) {
    let service = app.state::<Service>();
    let result = service.run(|local| {
        if !pause || local.tracker.mode == Mode::Tracking {
            let action = if pause { Action::Pause } else { Action::Stop };
            let result = apply(&local.db, &mut local.tracker, action, storage::now()?);
            return Ok((local.tracker.mode, result));
        }
        Ok((local.tracker.mode, Ok(())))
    });
    if let Ok((mode, result)) = result {
        update_tray(app, mode);
        if let Err(error) = result {
            eprintln!("TA-DA PC Activity: {}", error.for_ui());
        }
    }
}

#[tauri::command]
pub(crate) async fn activity_status(
    app: AppHandle,
    action: Option<Action>,
) -> std::result::Result<Status, String> {
    let service = app.state::<Service>();
    let changed = action.is_some();
    let (mode, result) = service
        .run(|local| {
            let result = if let Some(action) = action {
                apply(&local.db, &mut local.tracker, action, storage::now()?)
            } else {
                Ok(())
            };
            Ok((
                local.tracker.mode,
                result.and_then(|()| status(&local.db, &local.tracker)),
            ))
        })
        .map_err(StorageError::for_ui)?;
    if changed {
        update_tray(&app, mode);
        crate::desktop::wake(&app);
    }
    result.map_err(StorageError::for_ui)
}

#[tauri::command]
pub(crate) async fn activity_report(
    app: AppHandle,
    query: Query,
) -> std::result::Result<Report, String> {
    app.state::<Service>()
        .run(|local| report(&local.db, query))
        .map_err(StorageError::for_ui)
}

fn uptime() -> u64 {
    unsafe { GetTickCount64() }
}

fn observe(idle_seconds: u32) -> Option<Observation> {
    if !input_desktop_available() {
        return None;
    }
    let mut input = LASTINPUTINFO {
        cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
        dwTime: 0,
    };
    if !unsafe { GetLastInputInfo(&mut input) }.as_bool() {
        return None;
    }
    let elapsed = (uptime() as u32).wrapping_sub(input.dwTime);
    if elapsed > i32::MAX as u32 {
        return None;
    }
    if elapsed >= idle_seconds * 1_000 {
        return Some(Observation::Idle);
    }
    let foreground = unsafe { GetForegroundWindow() };
    let mut pid = 0;
    if foreground.is_invalid()
        || unsafe { GetWindowThreadProcessId(foreground, Some(&mut pid)) } == 0
    {
        return None;
    }
    let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }.ok()?;
    let mut buffer = [0u16; 2048];
    let mut length = buffer.len() as u32;
    let result = unsafe {
        let result = QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_FORMAT(0),
            PWSTR(buffer.as_mut_ptr()),
            &mut length,
        );
        let _ = CloseHandle(handle);
        result
    };
    result.ok()?;
    let basename = buffer[..length as usize]
        .rsplit(|unit| *unit == b'\\' as u16)
        .next()?;
    let filename = String::from_utf16(basename).ok()?;
    let identity = identity(&filename).ok()?;
    let name = Path::new(&filename).file_stem()?.to_str()?.to_owned();
    Some(Observation::Active { identity, name })
}

fn input_desktop_available() -> bool {
    let desktop = unsafe { OpenInputDesktop(DESKTOP_CONTROL_FLAGS(0), false, DESKTOP_READOBJECTS) };
    let Ok(desktop) = desktop else {
        return false;
    };
    let mut name = [0u16; 64];
    let result = unsafe {
        let result = GetUserObjectInformationW(
            HANDLE(desktop.0),
            UOI_NAME,
            Some(name.as_mut_ptr().cast()),
            std::mem::size_of_val(&name) as u32,
            None,
        );
        let _ = CloseDesktop(desktop);
        result
    };
    let end = name.iter().position(|c| *c == 0).unwrap_or(name.len());
    result.is_ok() && String::from_utf16_lossy(&name[..end]).eq_ignore_ascii_case("Default")
}
