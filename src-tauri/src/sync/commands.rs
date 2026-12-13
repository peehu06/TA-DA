use crate::{
    comfort, dreamscape, focus, journey, learning, meditation, planner, reminders, rituals,
    storage::{self, Result, StorageError},
};
use axum::{
    Json,
    body::Body,
    http::header,
    response::{IntoResponse, Response},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Deserialize)]
#[serde(
    tag = "command",
    content = "args",
    rename_all = "snake_case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Command {
    SessionData {
        kind: String,
        days: [i64; 8],
        history_page: i64,
    },
    SessionComplete {
        record: crate::sessions::Completed,
    },
    SharedRemindersData {},
    SharedRemindersUpdate {
        action: serde_json::Value,
        expected_revision: String,
        request_id: String,
    },
    JourneyData {
        query: journey::Query,
    },
    JourneyPrivate {
        query: journey::PrivateQuery,
    },
    ListTasks {},
    TasksData {},
    TasksUpdate {
        action: serde_json::Value,
        expected_revision: String,
        request_id: String,
    },
    SaveTask {
        id: Option<String>,
        input: storage::TaskInput,
    },
    CompleteTask {
        id: String,
        completed: bool,
    },
    DeleteTask {
        id: String,
    },
    GetPreferences {},
    ExportSelectedData {
        input: crate::data_management::Export,
    },
    UpdatePreferenceImage {
        action: crate::personalization::ImageAction,
    },
    PreferenceImage {
        id: String,
    },
    SetPreferences {
        input: storage::Preferences,
    },
    UpdateFocus {
        action: Option<focus::Action>,
        days: [i64; 8],
        history_page: i64,
    },
    RemindersData {},
    UpdateReminders {
        action: reminders::Action,
    },
    DailyData {
        domain: String,
        selected: Option<String>,
    },
    DailyUpdate {
        domain: String,
        selected: Option<String>,
        action: serde_json::Value,
        expected_revision: String,
        request_id: String,
    },
    LegacyDailyData {
        domain: String,
        selected: Option<String>,
    },
    LegacyDailyUpdate {
        domain: String,
        selected: Option<String>,
        action: serde_json::Value,
        expected_revision: String,
        request_id: String,
    },
    AcademicData {},
    AcademicUpdate {
        action: serde_json::Value,
        expected_revision: String,
        request_id: String,
    },
    LearningData {},
    UpdateLearning {
        action: learning::Action,
    },
    LearningAttachment {
        id: String,
    },
    UpdateMeditation {
        action: Option<meditation::Action>,
    },
    UpdateComfort {
        action: Option<comfort::Action>,
    },
    UpdateDreamscape {
        action: Option<dreamscape::Action>,
    },
    SaveDreamLayout {
        id: String,
        revision: i64,
        layout: dreamscape::Layout,
    },
    ImportDreamImage {
        id: String,
        name: String,
        payload: String,
    },
    DreamAsset {
        id: String,
    },
    ConnectedDreamscapeData {},
    LegacyDreamscapeData {},
    LegacyDreamscapeUpdate {
        action: serde_json::Value,
        expected_revision: String,
        request_id: String,
    },
    ConnectedDreamscapeUpdate {
        action: serde_json::Value,
        expected_revision: String,
        request_id: String,
    },
    ConnectedDreamLayout {
        id: String,
        revision: i64,
        layout: serde_json::Value,
        expected_revision: String,
        request_id: String,
    },
    ConnectedDreamImageImport {
        board_id: String,
        asset_id: String,
        name: String,
        payload: String,
        expected_revision: String,
        request_id: String,
    },
    ConnectedDreamAsset {
        id: String,
    },
    ConnectedRitualImage {
        id: String,
    },
    ConnectedLearningAttachment {
        id: String,
    },
    ConnectedLearningAttachmentUpload {
        action: serde_json::Value,
        name: String,
        payload: String,
        expected_revision: String,
        request_id: String,
    },
    UpdateRituals {
        action: Option<rituals::Action>,
    },
    UpdatePlanner {
        selected: Option<String>,
        action: Option<planner::Action>,
    },
    RitualImage {
        id: String,
    },
}

fn json(value: impl Serialize) -> Result<Response> {
    let json = serde_json::to_value(value)
        .map_err(|_| StorageError::Message("Could not read the shared workspace."))?;
    Ok(Json(json).into_response())
}

impl Command {
    pub fn run(self, db: &Connection, folder: &Path) -> Result<Response> {
        match self {
            Self::SessionData {
                kind,
                days,
                history_page,
            } => json(crate::sessions::read(db, &kind, days, history_page)?),
            Self::SessionComplete { record } => json(crate::sessions::complete(db, record)?),
            Self::SharedRemindersData {} => {
                reminders::reconcile_in_app(db, &chrono::Local, storage::now()?)?;
                json(crate::shared_reminders::read(db)?)
            }
            Self::SharedRemindersUpdate {
                action,
                expected_revision,
                request_id,
            } => json(crate::shared_reminders::update(
                db,
                action,
                expected_revision,
                request_id,
            )?),
            Self::JourneyData { query } => json(journey::snapshot(
                db,
                query,
                &chrono::Local,
                storage::now()?,
            )?),
            Self::JourneyPrivate { query } => json(journey::private_entries(
                db,
                query,
                &chrono::Local,
                storage::now()?,
            )?),
            Self::ListTasks {} => json(storage::list_tasks(db)?),
            Self::TasksData {} => json(crate::sync::legacy::tasks_data(db)?),
            Self::TasksUpdate {
                action,
                expected_revision,
                request_id,
            } => json(crate::sync::legacy::update_task(
                db,
                action,
                expected_revision,
                request_id,
            )?),
            Self::SaveTask { .. } | Self::CompleteTask { .. } | Self::DeleteTask { .. } => {
                Err(StorageError::Message(
                    "This task editor is outdated. Reload TA-DA to use protected task changes.",
                ))
            }
            Self::GetPreferences {} => json(storage::preferences(db)?),
            Self::ExportSelectedData { input } => json(crate::data_management::export(db, input)?),
            Self::UpdatePreferenceImage { action } => {
                json(crate::personalization::update_image(db, action)?)
            }
            Self::PreferenceImage { id } => Ok((
                [(header::CONTENT_TYPE, "image/png")],
                Body::from(crate::personalization::image(db, &id)?),
            )
                .into_response()),
            Self::SetPreferences { input } => json(storage::save_preferences(db, input)?),
            Self::UpdateFocus {
                action,
                days,
                history_page,
            } => json(focus::update(
                db,
                action,
                storage::now()?,
                days,
                history_page,
            )?),
            Self::RemindersData {} => {
                reminders::reconcile_in_app(db, &chrono::Local, storage::now()?)?;
                json(reminders::snapshot(db)?)
            }
            Self::UpdateReminders { action: _ } => Err(StorageError::Message(
                "This reminder editor is outdated. Reload TA-DA to use protected reminder changes.",
            )),
            Self::DailyData { domain, selected } => {
                json(crate::daily::read(db, &domain, selected)?)
            }
            Self::DailyUpdate {
                domain,
                selected,
                action,
                expected_revision,
                request_id,
            } => json(crate::daily::update(
                db,
                &domain,
                selected,
                action,
                expected_revision,
                request_id,
            )?),
            Self::LegacyDailyData { domain, selected } => {
                json(crate::sync::legacy::read_daily(db, &domain, selected)?)
            }
            Self::LegacyDailyUpdate {
                domain,
                selected,
                action,
                expected_revision,
                request_id,
            } => json(crate::sync::legacy::update_daily(
                db,
                domain,
                selected,
                action,
                expected_revision,
                request_id,
            )?),
            Self::AcademicData {} => json(crate::academic::read(db)?),
            Self::AcademicUpdate {
                action,
                expected_revision,
                request_id,
            } => json(crate::academic::update(
                db,
                action,
                expected_revision,
                request_id,
            )?),
            Self::LearningData {} => json(learning::snapshot(db)?),
            Self::UpdateLearning { .. } => Err(StorageError::Message(
                "This academic editor is outdated. Reload TA-DA to use protected academic changes.",
            )),
            Self::LearningAttachment { id } => json(learning::attachment(db, &id)?),
            Self::UpdateMeditation {
                action: Some(meditation::Action::Reminder { .. }),
            } => Err(StorageError::Message(
                "This legacy reminder editor has no revision protection. Manage meditation schedules in Reminder Center.",
            )),
            Self::UpdateMeditation { action } => json(meditation::update(
                db,
                action,
                &chrono::Local,
                storage::now()?,
            )?),
            Self::UpdateComfort { action } => json(comfort::update(db, action)?),
            Self::UpdateDreamscape { action: None } => json(dreamscape::update(db, folder, None)?),
            Self::UpdateDreamscape { action: Some(_) } => Err(StorageError::Message(
                "This Dreamscape editor is outdated. Reload TA-DA to use protected board changes.",
            )),
            Self::SaveDreamLayout { .. } | Self::ImportDreamImage { .. } => {
                Err(StorageError::Message(
                    "This Dreamscape editor is outdated. Reload TA-DA to use protected board changes.",
                ))
            }
            Self::DreamAsset { id } => Ok((
                [(header::CONTENT_TYPE, "image/png")],
                Body::from(dreamscape::asset_bytes(db, folder, &id)?),
            )
                .into_response()),
            Self::ConnectedDreamscapeData {} => json(dreamscape::connected_snapshot(db)?),
            Self::LegacyDreamscapeData {} => json(crate::sync::legacy::dreamscape_data(db)?),
            Self::LegacyDreamscapeUpdate {
                action,
                expected_revision,
                request_id,
            } => json(crate::sync::legacy::update_dream_letter(
                db,
                action,
                expected_revision,
                request_id,
            )?),
            Self::ConnectedDreamscapeUpdate {
                action,
                expected_revision,
                request_id,
            } => json(dreamscape::connected_update(
                db,
                action,
                expected_revision,
                request_id,
            )?),
            Self::ConnectedDreamLayout {
                id,
                revision,
                layout,
                expected_revision,
                request_id,
            } => json(dreamscape::connected_save_layout(
                db,
                &id,
                revision,
                layout,
                expected_revision,
                request_id,
            )?),
            Self::ConnectedDreamImageImport {
                board_id,
                asset_id,
                name,
                payload,
                expected_revision,
                request_id,
            } => json(dreamscape::connected_import_image(
                db,
                folder,
                &board_id,
                &asset_id,
                &name,
                &payload,
                expected_revision,
                request_id,
            )?),
            Self::ConnectedDreamAsset { id } => {
                json(STANDARD.encode(dreamscape::connected_asset_bytes(db, folder, &id)?))
            }
            Self::ConnectedRitualImage { id } => {
                json(STANDARD.encode(rituals::connected_book_image(db, &id)?))
            }
            Self::ConnectedLearningAttachment { id } => {
                json(learning::encoded_attachment(db, &id)?)
            }
            Self::ConnectedLearningAttachmentUpload {
                action,
                name,
                payload,
                expected_revision,
                request_id,
            } => json(crate::academic::upload_certificate_attachment(
                db,
                action,
                name,
                payload,
                expected_revision,
                request_id,
            )?),
            Self::UpdateRituals { action: None } => {
                let now = storage::now()?;
                reminders::reconcile_in_app(db, &chrono::Local, now)?;
                json(rituals::update(db, None, &chrono::Local, now)?)
            }
            Self::UpdateRituals { action: Some(_) } => Err(StorageError::Message(
                "This daily-life editor is outdated. Reload TA-DA to use protected changes.",
            )),
            Self::UpdatePlanner {
                selected,
                action: None,
            } => json(planner::update(
                db,
                selected,
                None,
                &chrono::Local,
                storage::now()?,
            )?),
            Self::UpdatePlanner {
                action: Some(_), ..
            } => Err(StorageError::Message(
                "This planning editor is outdated. Reload TA-DA to use protected changes.",
            )),
            Self::RitualImage { id } => Ok((
                [(header::CONTENT_TYPE, "image/png")],
                Body::from(rituals::image(db, &id)?),
            )
                .into_response()),
        }
    }
}
