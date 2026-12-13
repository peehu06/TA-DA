mod academic;
#[cfg(any(test, all(feature = "desktop", windows)))]
mod activity;
mod backup;
mod comfort;
#[cfg(feature = "desktop")]
mod commands;
#[cfg(all(feature = "desktop", windows))]
mod connected_timers;
mod daily;
mod data_management;
mod database;
mod database_protection;
#[cfg(feature = "desktop")]
mod desktop;
mod dreamscape;
mod focus;
mod journey;
mod learning;
mod meditation;
mod personalization;
mod planner;
mod protection;
mod reminders;
mod rituals;
mod sessions;
mod shared_reminders;
mod storage;
#[cfg(feature = "sync-server")]
pub mod sync;
#[cfg(all(feature = "desktop", windows))]
mod workspace;

#[cfg(feature = "desktop")]
use tauri::Manager;

#[cfg(feature = "desktop")]
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if !desktop::activation(app, &args) && !args.iter().any(|arg| arg == "--tray") {
                desktop::show(app);
            }
        }))
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .args(["--tray"])
                .build(),
        )
        .setup(|app| {
            let folder = app.path().app_local_data_dir()?;
            #[cfg(windows)]
            app.manage(activity::windows::Service::new(folder.clone()));
            #[cfg(windows)]
            app.manage(desktop::data::BackupPick::default());
            #[cfg(windows)]
            let db = database::Database::protected(folder, database_protection::KeySource::Windows);
            #[cfg(not(windows))]
            let db = database::Database::new(folder);
            app.manage(db.clone());
            #[cfg(windows)]
            app.manage(workspace::Client::new(db.clone())?);
            desktop::setup(app, db)?;
            Ok(())
        })
        .on_window_event(desktop::window_event)
        .invoke_handler(tauri::generate_handler![
            commands::list_tasks,
            commands::save_task,
            commands::complete_task,
            commands::delete_task,
            commands::get_preferences,
            commands::set_preferences,
            commands::update_preference_image,
            commands::preference_image,
            commands::update_focus,
            commands::reminders_data,
            commands::update_reminders,
            commands::learning_data,
            commands::update_learning,
            commands::learning_attachment,
            commands::update_meditation,
            commands::update_comfort,
            commands::update_dreamscape,
            commands::update_rituals,
            commands::update_planner,
            commands::journey_data,
            commands::journey_private,
            commands::export_journey_csv,
            commands::print_journey,
            commands::ritual_image,
            commands::save_dream_layout,
            commands::import_dream_image,
            commands::dream_asset,
            commands::export_dream_png,
            commands::set_dream_presentation,
            desktop::reminder_desktop,
            desktop::window::desktop_window,
            #[cfg(windows)]
            desktop::data::desktop_data,
            #[cfg(windows)]
            activity::windows::activity_status,
            #[cfg(windows)]
            activity::windows::activity_report,
            #[cfg(windows)]
            workspace::workspace_get_status,
            #[cfg(windows)]
            workspace::workspace_test_server,
            #[cfg(windows)]
            workspace::workspace_connect,
            #[cfg(windows)]
            workspace::workspace_use_standalone,
            #[cfg(windows)]
            workspace::workspace_forget_credential,
            #[cfg(windows)]
            workspace::workspace_sign_out,
            #[cfg(windows)]
            workspace::workspace_call,
            #[cfg(windows)]
            workspace::workspace_cancel_request,
            #[cfg(windows)]
            workspace::workspace_timer,
            #[cfg(windows)]
            workspace::workspace_cancel_requests,
        ])
        .run(tauri::generate_context!())
        .expect("error while running TA-DA");
}
