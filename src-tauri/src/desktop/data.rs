use crate::{
    activity::windows as activity, backup, data_management, database::Database,
    storage::StorageError,
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

#[derive(Default)]
pub(crate) struct BackupPick(Mutex<Option<PathBuf>>);

#[derive(Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub(crate) enum Action {
    ProtectionStatus,
    Protect {
        activity: bool,
        confirmed: bool,
        password: crate::protection::Secret,
    },
    Backup {
        include_activity: bool,
        password: crate::protection::Secret,
    },
    Inspect {
        password: crate::protection::Secret,
    },
    Restore {
        fingerprint: String,
        confirmed: bool,
        include_activity: bool,
        password: crate::protection::Secret,
        recovery_password: crate::protection::Secret,
    },
    Export {
        input: data_management::Export,
    },
    Delete {
        input: data_management::Deletion,
    },
}

fn destination(
    window: &WebviewWindow,
    directory: &Path,
    name: &str,
    ext: &str,
) -> Result<Option<PathBuf>, String> {
    let Some(mut path) = rfd::FileDialog::new()
        .set_title("Save TA-DA file")
        .set_directory(directory)
        .set_parent(window)
        .add_filter("TA-DA file", &[ext])
        .set_file_name(name)
        .save_file()
    else {
        return Ok(None);
    };
    if path.extension().is_none() {
        path.set_extension(ext);
    }
    if !path.is_absolute()
        || !path
            .extension()
            .and_then(|value| value.to_str())
            .is_some_and(|value| value.eq_ignore_ascii_case(ext))
    {
        return Err(format!("Choose an absolute destination ending in .{ext}."));
    }
    Ok(Some(path))
}

fn write(path: &Path, bytes: &[u8]) -> Result<Value, String> {
    backup::write_new(path, bytes).map_err(StorageError::for_ui)?;
    Ok(json!({"fileName":path.file_name().map(|name| name.to_string_lossy().into_owned())}))
}

fn result(data: impl serde::Serialize) -> Result<Value, String> {
    serde_json::to_value(data).map_err(|_| "Could not show the result.".into())
}

fn perform(window: &WebviewWindow, app: &AppHandle, action: Action) -> Result<Value, String> {
    let main = app.state::<Database>();
    #[cfg(windows)]
    if main.run(crate::workspace::connected_in_db)? && !matches!(&action, Action::ProtectionStatus)
    {
        return Err(
            "This data operation applies to My Local Universe. Switch to Standalone Workspace first."
                .into(),
        );
    }
    let tracker = app.state::<activity::Service>();
    let root = main.folder();
    match action {
        Action::ProtectionStatus => Ok(json!({
            "primary": main.protection_status()?, "activity":tracker.protection_status()?,
        })),
        Action::Protect {
            activity: pc,
            confirmed,
            password,
        } => {
            if !confirmed {
                return Err("Confirm the database migration.".into());
            }
            let recovery = if pc {
                let result = tracker.upgrade_protection(&main, &password);
                activity::refresh_stopped(app);
                result?
            } else {
                main.upgrade(&password)?
            };
            Ok(json!({"recoveryFile":recovery}))
        }
        Action::Backup {
            include_activity,
            password,
        } => {
            crate::protection::new_password(&password).map_err(StorageError::for_ui)?;
            let Some(path) = destination(window, root, "ta-da-backup.tada", "tada")? else {
                return Ok(Value::Null);
            };
            let bytes = if include_activity {
                tracker.backup_access(false, |pc| {
                    main.run(|db| backup::create(db, root, Some(pc), &password))
                })?
            } else {
                main.run(|db| backup::create(db, root, None, &password))?
            };
            backup::inspect(&bytes, include_activity, &password).map_err(StorageError::for_ui)?;
            write(&path, &bytes)
        }
        Action::Inspect { password } => {
            let picker = app.state::<BackupPick>();
            let mut selected = picker
                .0
                .lock()
                .map_err(|_| "Could not open the backup picker.")?;
            *selected = None;
            let mut dialog = rfd::FileDialog::new()
                .set_title("Open TA-DA backup")
                .set_directory(root)
                .set_parent(window)
                .add_filter("TA-DA backup", &["tada"]);
            if root.join("ta-da-backup.tada").is_file() {
                dialog = dialog.set_file_name("ta-da-backup.tada");
            }
            let Some(path) = dialog.pick_file() else {
                return Ok(Value::Null);
            };
            let bytes = backup::read_archive(&path).map_err(StorageError::for_ui)?;
            let summary = backup::inspect(&bytes, true, &password).map_err(StorageError::for_ui)?;
            *selected = Some(path);
            result(summary)
        }
        Action::Restore {
            fingerprint,
            confirmed,
            include_activity,
            password,
            recovery_password,
        } => {
            if !confirmed {
                return Err("Confirm replacement after reviewing the backup.".into());
            }
            let path = app
                .state::<BackupPick>()
                .0
                .lock()
                .map_err(|_| "Could not read the selected backup.")?
                .clone()
                .ok_or("Choose and review a backup first.")?;
            let bytes = backup::read_archive(&path).map_err(StorageError::for_ui)?;
            let restored = if include_activity {
                let summary =
                    backup::inspect(&bytes, true, &password).map_err(StorageError::for_ui)?;
                if summary.fingerprint != fingerprint || !summary.includes_pc_activity {
                    return Err(
                        "The selected backup changed. Review it again before restoring.".into(),
                    );
                }
                let result = tracker.backup_access(true, |pc| {
                    main.run_mut(|db| {
                        backup::restore(
                            db,
                            root,
                            Some(pc),
                            &bytes,
                            confirmed,
                            &fingerprint,
                            &password,
                            &recovery_password,
                        )
                    })
                });
                activity::refresh_stopped(app);
                result?
            } else {
                main.run_mut(|db| {
                    backup::restore(
                        db,
                        root,
                        None,
                        &bytes,
                        confirmed,
                        &fingerprint,
                        &password,
                        &recovery_password,
                    )
                })?
            };
            if let Ok(mut path) = app.state::<BackupPick>().0.lock() {
                *path = None;
            }
            super::window::reload_behavior(app, &main);
            super::wake(app);
            let _ = app.emit("reminders-changed", ());
            result(restored)
        }
        Action::Export { input } => {
            let Some(path) = destination(window, root, "ta-da-records.json", "json")? else {
                return Ok(Value::Null);
            };
            let data = main.run(|db| data_management::export(db, input))?;
            let bytes =
                serde_json::to_vec_pretty(&data).map_err(|_| "Could not prepare this export.")?;
            write(&path, &bytes)
        }
        Action::Delete { input } => {
            if !input.confirmed {
                return Err("Confirm the deletion to continue.".into());
            }
            let outcome = if input.include_activity {
                let result = tracker.backup_access(true, |pc| {
                    main.run_mut(|db| data_management::delete(db, root, Some(pc), input))
                });
                activity::refresh_stopped(app);
                result?
            } else {
                main.run_mut(|db| data_management::delete(db, root, None, input))?
            };
            super::window::reload_behavior(app, &main);
            super::wake(app);
            let _ = app.emit("reminders-changed", ());
            Ok(outcome)
        }
    }
}

#[tauri::command]
pub(crate) async fn desktop_data(
    window: WebviewWindow,
    app: AppHandle,
    action: Action,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || perform(&window, &app, action))
        .await
        .map_err(|_| "Could not finish this data operation.".to_owned())?
}
