use crate::database::Database;
use crate::focus::{self, Action, Snapshot};
use crate::storage::{self, Preferences, StorageError, Task, TaskInput};
use rusqlite::Connection;
use tauri::{State, async_runtime};

async fn with_db<T: Send + 'static>(
    state: State<'_, Database>,
    operation: impl FnOnce(&Connection) -> Result<T, StorageError> + Send + 'static,
) -> Result<T, String> {
    let db = state.inner().clone();
    async_runtime::spawn_blocking(move || {
        db.run(move |connection| {
            #[cfg(windows)]
            if crate::workspace::connected_in_db(connection)? {
                return Err(StorageError::Message(
                    "This area is not connected yet. Switch to Standalone Workspace or use the shared PWA.",
                ));
            }
            operation(connection)
        })
    })
        .await
        .map_err(|_| "Could not finish the database operation.".to_owned())?
}

async fn with_device_db<T: Send + 'static>(
    state: State<'_, Database>,
    operation: impl FnOnce(&Connection) -> Result<T, StorageError> + Send + 'static,
) -> Result<T, String> {
    let db = state.inner().clone();
    async_runtime::spawn_blocking(move || db.run(operation))
        .await
        .map_err(|_| "Could not finish the database operation.".to_owned())?
}

#[tauri::command]
pub async fn list_tasks(state: State<'_, Database>) -> Result<Vec<Task>, String> {
    with_db(state, storage::list_tasks).await
}

#[tauri::command]
pub async fn save_task(
    state: State<'_, Database>,
    id: Option<String>,
    input: TaskInput,
) -> Result<Task, String> {
    with_db(state, move |db| storage::save_task(db, id, input)).await
}

#[tauri::command]
pub async fn complete_task(
    state: State<'_, Database>,
    id: String,
    completed: bool,
) -> Result<Task, String> {
    with_db(state, move |db| storage::complete_task(db, &id, completed)).await
}

#[tauri::command]
pub async fn delete_task(state: State<'_, Database>, id: String) -> Result<(), String> {
    with_db(state, move |db| storage::delete_task(db, &id)).await
}

#[tauri::command]
pub async fn get_preferences(state: State<'_, Database>) -> Result<Preferences, String> {
    with_device_db(state, storage::preferences).await
}

#[tauri::command]
pub async fn set_preferences(
    state: State<'_, Database>,
    input: Preferences,
) -> Result<Preferences, String> {
    with_device_db(state, move |db| storage::save_preferences(db, input)).await
}

#[tauri::command]
pub async fn update_preference_image(
    state: State<'_, Database>,
    action: crate::personalization::ImageAction,
) -> Result<Preferences, String> {
    with_device_db(state, move |db| {
        crate::personalization::update_image(db, action)
    })
    .await
}

#[tauri::command]
pub async fn preference_image(
    state: State<'_, Database>,
    id: String,
) -> Result<tauri::ipc::Response, String> {
    with_device_db(state, move |db| {
        crate::personalization::image(db, &id).map(tauri::ipc::Response::new)
    })
    .await
}

#[tauri::command]
pub async fn update_focus(
    state: State<'_, Database>,
    action: Option<Action>,
    days: [i64; 8],
    history_page: i64,
) -> Result<Snapshot, String> {
    with_db(state, move |db| {
        focus::update(db, action, storage::now()?, days, history_page)
    })
    .await
}

#[tauri::command]
pub async fn reminders_data(
    state: State<'_, Database>,
    app: tauri::AppHandle,
) -> Result<crate::reminders::Snapshot, String> {
    let mut snapshot = with_db(state, crate::reminders::snapshot).await?;
    crate::desktop::reminder_history(&app, &mut snapshot);
    Ok(snapshot)
}

#[tauri::command]
pub async fn update_meditation(
    state: State<'_, Database>,
    app: tauri::AppHandle,
    action: Option<crate::meditation::Action>,
) -> Result<crate::meditation::Snapshot, String> {
    let reminder_changed = matches!(&action, Some(crate::meditation::Action::Reminder { .. }));
    let snapshot = with_db(state, move |db| {
        crate::meditation::update(db, action, &chrono::Local, storage::now()?)
    })
    .await?;
    if reminder_changed {
        crate::desktop::wake(&app);
    }
    Ok(snapshot)
}

#[tauri::command]
pub async fn update_comfort(
    state: State<'_, Database>,
    action: Option<crate::comfort::Action>,
) -> Result<crate::comfort::Snapshot, String> {
    with_db(state, move |db| crate::comfort::update(db, action)).await
}

#[tauri::command]
pub async fn update_dreamscape(
    state: State<'_, Database>,
    app: tauri::AppHandle,
    action: Option<crate::dreamscape::Action>,
) -> Result<crate::dreamscape::ResultSnapshot, String> {
    use crate::dreamscape::{self, Action};
    let wake = matches!(
        &action,
        Some(Action::SaveLetter { .. } | Action::DeleteLetter { .. })
    );
    let folder = state.folder().to_owned();
    let result = with_db(state, move |db| dreamscape::update(db, &folder, action)).await?;
    if wake {
        crate::desktop::wake(&app);
    }
    Ok(result)
}

#[tauri::command]
pub async fn save_dream_layout(
    state: State<'_, Database>,
    id: String,
    revision: i64,
    layout: crate::dreamscape::Layout,
) -> Result<crate::dreamscape::LayoutResult, String> {
    with_db(state, move |db| {
        crate::dreamscape::save_layout(db, &id, revision, layout)
    })
    .await
}

#[tauri::command]
pub async fn import_dream_image(
    state: State<'_, Database>,
    id: String,
    name: String,
    payload: String,
) -> Result<crate::dreamscape::Asset, String> {
    let folder = state.folder().to_owned();
    with_db(state, move |db| {
        crate::dreamscape::import_image(db, &folder, &id, &name, &payload)
    })
    .await
}

#[tauri::command]
pub async fn dream_asset(
    state: State<'_, Database>,
    id: String,
) -> Result<tauri::ipc::Response, String> {
    let folder = state.folder().to_owned();
    with_db(state, move |db| {
        crate::dreamscape::asset_bytes(db, &folder, &id).map(tauri::ipc::Response::new)
    })
    .await
}

#[tauri::command]
pub async fn export_dream_png(
    window: tauri::WebviewWindow,
    name: String,
    payload: String,
) -> Result<Option<String>, String> {
    async_runtime::spawn_blocking(move || {
        crate::dreamscape::export_png(&window, &name, &payload).map_err(StorageError::for_ui)
    })
    .await
    .map_err(|_| "Could not finish exporting this board.".to_owned())?
}

#[tauri::command]
pub async fn set_dream_presentation(
    window: tauri::WebviewWindow,
    enabled: bool,
) -> Result<(), String> {
    window
        .set_fullscreen(enabled)
        .map_err(|_| "Could not change the Dreamscape presentation mode.".to_owned())
}

#[tauri::command]
pub async fn learning_data(
    state: State<'_, Database>,
) -> Result<crate::learning::Snapshot, String> {
    with_db(state, crate::learning::snapshot).await
}

#[tauri::command]
pub async fn update_learning(
    state: State<'_, Database>,
    app: tauri::AppHandle,
    action: crate::learning::Action,
) -> Result<crate::learning::Snapshot, String> {
    let result = with_db(state, move |db| crate::learning::apply(db, action)).await?;
    crate::desktop::wake(&app);
    Ok(result)
}

#[tauri::command]
pub async fn learning_attachment(
    state: State<'_, Database>,
    id: String,
) -> Result<crate::learning::Attachment, String> {
    with_db(state, move |db| crate::learning::attachment(db, &id)).await
}

#[tauri::command]
pub async fn update_reminders(
    state: State<'_, Database>,
    app: tauri::AppHandle,
    action: crate::reminders::Action,
) -> Result<crate::reminders::Snapshot, String> {
    let mut result = if crate::desktop::respond_to_break(&app, &action)? {
        with_db(state, crate::reminders::snapshot).await?
    } else {
        with_db(state, move |db| {
            crate::reminders::apply(db, action, &chrono::Local, storage::now()?)
        })
        .await?
    };
    crate::desktop::reminder_history(&app, &mut result);
    crate::desktop::wake(&app);
    Ok(result)
}
#[tauri::command]
pub async fn update_rituals(
    state: State<'_, Database>,
    app: tauri::AppHandle,
    action: Option<crate::rituals::Action>,
) -> Result<crate::rituals::Snapshot, String> {
    let wake = matches!(
        &action,
        Some(
            crate::rituals::Action::SaveReminder { .. }
                | crate::rituals::Action::Archive { .. }
                | crate::rituals::Action::Delete { .. }
                | crate::rituals::Action::SaveHabit { .. }
                | crate::rituals::Action::SaveBook { .. }
                | crate::rituals::Action::SaveHobby { .. }
        )
    );
    let data = with_db(state, move |db| {
        crate::rituals::update(db, action, &chrono::Local, storage::now()?)
    })
    .await?;
    if wake {
        crate::desktop::wake(&app);
    }
    Ok(data)
}

#[tauri::command]
pub async fn ritual_image(
    state: State<'_, Database>,
    id: String,
) -> Result<tauri::ipc::Response, String> {
    with_db(state, move |db| {
        crate::rituals::image(db, &id).map(tauri::ipc::Response::new)
    })
    .await
}
#[tauri::command]
pub async fn update_planner(
    state: State<'_, Database>,
    app: tauri::AppHandle,
    selected: Option<String>,
    action: Option<crate::planner::Action>,
) -> Result<serde_json::Value, String> {
    let changed = action.is_some();
    let result = with_db(state, move |db| {
        crate::planner::update(db, selected, action, &chrono::Local, storage::now()?)
    })
    .await?;
    if changed {
        crate::desktop::wake(&app);
    }
    Ok(result)
}
#[tauri::command]
pub async fn journey_data(
    state: State<'_, Database>,
    query: crate::journey::Query,
) -> Result<serde_json::Value, String> {
    with_db(state, move |db| {
        crate::journey::snapshot(db, query, &chrono::Local, storage::now()?)
    })
    .await
}

#[tauri::command]
pub async fn journey_private(
    state: State<'_, Database>,
    query: crate::journey::PrivateQuery,
) -> Result<serde_json::Value, String> {
    with_db(state, move |db| {
        crate::journey::private_entries(db, query, &chrono::Local, storage::now()?)
    })
    .await
}

#[tauri::command]
pub async fn export_journey_csv(
    window: tauri::WebviewWindow,
    name: String,
    csv: String,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        crate::journey::save_csv(&window, &name, &csv).map_err(|error| error.for_ui())
    })
    .await
    .map_err(|_| "Could not open the report Save dialog.".to_string())?
}

#[tauri::command]
pub async fn print_journey(window: tauri::WebviewWindow) -> Result<(), String> {
    window
        .print()
        .map_err(|_| "Could not open the print dialog.".to_string())
}
