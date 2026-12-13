use crate::{
    database::Database,
    database_protection,
    protection::Secret,
    storage::{self, StorageError, TaskInput},
};
use reqwest::{Client as HttpClient, StatusCode, header};
use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::HashMap,
    fs,
    io::Write,
    path::PathBuf,
    sync::{
        Mutex,
        atomic::{AtomicU64, AtomicUsize, Ordering},
    },
    time::Duration,
};
use url::Url;
use uuid::Uuid;

const PROTOCOL_VERSION: u32 = 1;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(12);
const MAX_REQUEST_BYTES: usize = 18 * 1024 * 1024;
const MAX_RESPONSE_BYTES: usize = 18 * 1024 * 1024;
const CREDENTIAL_MAGIC: &[u8; 8] = b"TDACRED1";

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub(crate) enum WorkspaceMode {
    Standalone,
    Connected,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) enum ConnectionStatus {
    Standalone,
    NotConfigured,
    Checking,
    ServerAvailable,
    Connected,
    Disconnected,
    AuthenticationRequired,
    AuthenticationRejected,
    ServerUnavailable,
    IncompatibleServer,
    IdentityChanged,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WorkspaceStatus {
    pub mode: WorkspaceMode,
    pub origin: Option<String>,
    pub server_id: Option<String>,
    pub connection: ConnectionStatus,
    pub credential_saved: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ConnectionTest {
    pub connection: ConnectionStatus,
    pub server_id: Option<String>,
    pub protocol_version: Option<u32>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ServerInfo {
    server_id: String,
    protocol_version: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ErrorReply {
    message: String,
}

#[derive(Serialize)]
struct Login<'a> {
    key: &'a str,
}

#[derive(Clone)]
struct LocalSettings {
    mode: WorkspaceMode,
    origin: Option<String>,
    server_id: Option<String>,
}

struct Runtime {
    session: Option<String>,
    connection: ConnectionStatus,
    server_id: Option<String>,
}

struct InFlight<'a>(&'a AtomicUsize);

impl Drop for InFlight<'_> {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::AcqRel);
    }
}

struct ActiveRequest<'a> {
    requests: &'a Mutex<HashMap<String, tokio::sync::watch::Sender<bool>>>,
    id: Option<String>,
}

impl Drop for ActiveRequest<'_> {
    fn drop(&mut self) {
        if let Some(id) = &self.id {
            if let Ok(mut requests) = self.requests.lock() {
                requests.remove(id);
            }
        }
    }
}

struct Switching<'a>(&'a std::sync::atomic::AtomicBool);

impl Drop for Switching<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

pub(crate) struct Client {
    db: Database,
    credential_path: PathBuf,
    timers: crate::connected_timers::Timers,
    http: HttpClient,
    runtime: Mutex<Runtime>,
    generation: AtomicU64,
    request_cancellation: tokio::sync::watch::Sender<u64>,
    request_cancellations: Mutex<HashMap<String, tokio::sync::watch::Sender<bool>>>,
    in_flight: AtomicUsize,
    switching: std::sync::atomic::AtomicBool,
}

#[derive(Deserialize)]
#[serde(
    tag = "command",
    content = "args",
    rename_all = "snake_case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
enum TaskOperation {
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
        action: Value,
        expected_revision: String,
        request_id: String,
    },
    DailyData {
        domain: String,
        selected: Option<String>,
    },
    DailyUpdate {
        domain: String,
        selected: Option<String>,
        action: Value,
        expected_revision: String,
        request_id: String,
    },
    AcademicData {},
    AcademicUpdate {
        action: Value,
        expected_revision: String,
        request_id: String,
    },
    ConnectedDreamscapeData {},
    ConnectedDreamscapeUpdate {
        action: Value,
        expected_revision: String,
        request_id: String,
    },
    ConnectedDreamLayout {
        id: String,
        revision: i64,
        layout: Value,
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
        action: Value,
        name: String,
        payload: String,
        expected_revision: String,
        request_id: String,
    },
    JourneyData {
        query: crate::journey::Query,
    },
    ListTasks {},
    TasksData {},
    TasksUpdate {
        action: Value,
        expected_revision: String,
        request_id: String,
    },
    SaveTask {
        id: Option<String>,
        input: TaskInput,
    },
    CompleteTask {
        id: String,
        completed: bool,
    },
    DeleteTask {
        id: String,
    },
}

#[derive(Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
enum RevisionedTaskMutation {
    Save {
        id: String,
        input: TaskInput,
        expected_updated_at: Option<i64>,
    },
    Complete {
        id: String,
        completed: bool,
        expected_updated_at: i64,
    },
    Delete {
        id: String,
        expected_updated_at: i64,
    },
}

fn validate_uuid(id: &str, message: &'static str) -> Result<(), String> {
    Uuid::parse_str(id)
        .ok()
        .filter(|value| value.to_string() == id)
        .map(|_| ())
        .ok_or_else(|| message.to_owned())
}

fn settings_from_db(db: &Connection) -> storage::Result<LocalSettings> {
    let (mode, origin, server_id): (String, Option<String>, Option<String>) = db.query_row(
        "SELECT workspace_mode, workspace_origin, workspace_server_id FROM desktop_preferences WHERE id=1",
        [],
        |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
    )?;
    let mode = match mode.as_str() {
        "standalone" => WorkspaceMode::Standalone,
        "connected" => WorkspaceMode::Connected,
        _ => return Err(StorageError::Message("Workspace settings need attention.")),
    };
    Ok(LocalSettings {
        mode,
        origin,
        server_id,
    })
}

fn has_active_local_sessions(db: &Connection) -> storage::Result<bool> {
    db.query_row(
        "SELECT EXISTS(SELECT 1 FROM focus_timer WHERE timer_id IS NOT NULL) OR EXISTS(SELECT 1 FROM meditation_timer WHERE singleton=1)",
        [],
        |row| row.get(0),
    )
    .map_err(Into::into)
}

pub(crate) fn connected_in_db(db: &Connection) -> storage::Result<bool> {
    Ok(settings_from_db(db)?.mode == WorkspaceMode::Connected)
}

fn validate_origin(input: &str) -> Result<String, &'static str> {
    if input.len() > 2048 {
        return Err("Enter a shorter server address.");
    }
    let url = Url::parse(input).map_err(|_| "Enter a valid server origin.")?;
    let host = url.host_str().ok_or("Enter a valid server origin.")?;
    let loopback = matches!(
        host.to_ascii_lowercase().as_str(),
        "localhost" | "127.0.0.1"
    );
    let secure = url.scheme() == "https";
    let local_http = url.scheme() == "http" && loopback && url.port().is_some();
    if !(secure || local_http)
        || !url.username().is_empty()
        || url.password().is_some()
        || url.path() != "/"
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("Use HTTPS for network connections or HTTP on this device's loopback address.");
    }
    Ok(url.origin().ascii_serialization())
}

impl Client {
    pub(crate) fn request_generation(&self) -> u64 {
        self.generation.load(Ordering::Acquire)
    }
    pub(crate) fn new(db: Database) -> Result<Self, String> {
        db.run(settings_from_db)
            .map_err(|_| "Could not read local workspace settings.".to_owned())?;
        let http = HttpClient::builder()
            .timeout(REQUEST_TIMEOUT)
            .redirect(reqwest::redirect::Policy::none())
            .no_proxy()
            .build()
            .map_err(|_| "Could not prepare the secure workspace connection.".to_owned())?;
        let timers = crate::connected_timers::Timers::new(db.folder())?;
        let credential_path = db.folder().join("connected-workspace.credential");
        let settings = db
            .run(settings_from_db)
            .map_err(|_| "Could not read local workspace settings.".to_owned())?;
        let connection = if settings.mode == WorkspaceMode::Standalone {
            ConnectionStatus::Standalone
        } else if settings.origin.is_none() {
            ConnectionStatus::NotConfigured
        } else if credential_path.exists() {
            ConnectionStatus::Checking
        } else {
            ConnectionStatus::AuthenticationRequired
        };
        let (request_cancellation, _) = tokio::sync::watch::channel(0);
        Ok(Self {
            db,
            timers,
            credential_path,
            http,
            runtime: Mutex::new(Runtime {
                session: None,
                connection,
                server_id: settings.server_id,
            }),
            generation: AtomicU64::new(0),
            request_cancellation,
            request_cancellations: Mutex::new(HashMap::new()),
            in_flight: AtomicUsize::new(0),
            switching: std::sync::atomic::AtomicBool::new(false),
        })
    }

    fn settings(&self) -> Result<LocalSettings, String> {
        self.db
            .run(settings_from_db)
            .map_err(|_| "Could not read local workspace settings.".to_owned())
    }

    fn save_settings(
        &self,
        mode: WorkspaceMode,
        origin: Option<String>,
        server_id: Option<String>,
    ) -> Result<(), String> {
        self.db
            .run_mut(move |db| {
                let mode = match mode {
                    WorkspaceMode::Standalone => "standalone",
                    WorkspaceMode::Connected => "connected",
                };
                db.execute(
                    "UPDATE desktop_preferences SET workspace_mode=?1, workspace_origin=?2, workspace_server_id=?3 WHERE id=1",
                    params![mode, origin, server_id],
                )?;
                Ok(())
            })
            .map_err(|_| "Could not save local workspace settings.".to_owned())
    }

    fn saved_credential(&self) -> bool {
        self.credential_path.is_file()
    }

    fn status_snapshot(&self, connection: ConnectionStatus) -> Result<WorkspaceStatus, String> {
        let settings = self.settings()?;
        let server_id = self
            .runtime
            .lock()
            .map_err(|_| "Workspace connection is unavailable.")?
            .server_id
            .clone()
            .or(settings.server_id);
        Ok(WorkspaceStatus {
            mode: settings.mode,
            origin: settings.origin,
            server_id,
            connection,
            credential_saved: self.saved_credential(),
        })
    }

    fn set_connection(&self, status: ConnectionStatus, server_id: Option<String>) {
        if let Ok(mut runtime) = self.runtime.lock() {
            runtime.connection = status;
            runtime.server_id = server_id;
        }
    }

    fn invalidate_requests(&self) {
        let generation = self
            .generation
            .fetch_add(1, Ordering::AcqRel)
            .wrapping_add(1);
        self.request_cancellation.send_replace(generation);
    }

    pub(crate) fn cancel_requests(&self) {
        self.invalidate_requests();
    }

    pub(crate) fn cancel_request(&self, request_id: &str) -> bool {
        let Ok(requests) = self.request_cancellations.lock() else {
            return false;
        };
        requests.get(request_id).is_some_and(|sender| {
            sender.send_replace(true);
            true
        })
    }

    async fn read_bounded(
        mut response: reqwest::Response,
        limit: usize,
    ) -> Result<Vec<u8>, String> {
        if response
            .content_length()
            .is_some_and(|length| length > limit as u64)
        {
            return Err("The shared server response was too large.".into());
        }
        let mut bytes = Vec::new();
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|_| "The shared server response was interrupted.".to_owned())?
        {
            if bytes.len().saturating_add(chunk.len()) > limit {
                return Err("The shared server response was too large.".into());
            }
            bytes.extend_from_slice(&chunk);
        }
        Ok(bytes)
    }

    fn request_url(origin: &str, path: &str) -> String {
        format!("{origin}{path}")
    }

    async fn probe(&self, origin: &str) -> Result<ServerInfo, ConnectionStatus> {
        let url = validate_origin(origin).map_err(|_| ConnectionStatus::IncompatibleServer)?;
        let response = self
            .http
            .get(Self::request_url(&url, "/api/connection-info"))
            .send()
            .await
            .map_err(|_| ConnectionStatus::ServerUnavailable)?;
        if response.status() == StatusCode::NOT_FOUND {
            return Err(ConnectionStatus::IncompatibleServer);
        }
        if !response.status().is_success() {
            return Err(if response.status().is_server_error() {
                ConnectionStatus::ServerUnavailable
            } else {
                ConnectionStatus::IncompatibleServer
            });
        }
        let bytes = Self::read_bounded(response, 4096)
            .await
            .map_err(|_| ConnectionStatus::IncompatibleServer)?;
        let info: ServerInfo =
            serde_json::from_slice(&bytes).map_err(|_| ConnectionStatus::IncompatibleServer)?;
        if Uuid::parse_str(&info.server_id).is_err() || info.protocol_version != PROTOCOL_VERSION {
            return Err(ConnectionStatus::IncompatibleServer);
        }
        Ok(info)
    }

    async fn authenticated_info(
        &self,
        origin: &str,
        cookie: &str,
    ) -> Result<ServerInfo, ConnectionStatus> {
        let response = self
            .http
            .get(Self::request_url(origin, "/api/workspace-info"))
            .header(header::COOKIE, cookie)
            .send()
            .await
            .map_err(|_| ConnectionStatus::ServerUnavailable)?;
        if response.status() == StatusCode::UNAUTHORIZED {
            return Err(ConnectionStatus::AuthenticationRequired);
        }
        if response.status() == StatusCode::NOT_FOUND {
            return Err(ConnectionStatus::IncompatibleServer);
        }
        if !response.status().is_success() {
            return Err(if response.status().is_server_error() {
                ConnectionStatus::ServerUnavailable
            } else {
                ConnectionStatus::IncompatibleServer
            });
        }
        let bytes = Self::read_bounded(response, 4096)
            .await
            .map_err(|_| ConnectionStatus::IncompatibleServer)?;
        let info: ServerInfo =
            serde_json::from_slice(&bytes).map_err(|_| ConnectionStatus::IncompatibleServer)?;
        if Uuid::parse_str(&info.server_id).is_err() || info.protocol_version != PROTOCOL_VERSION {
            return Err(ConnectionStatus::IncompatibleServer);
        }
        Ok(info)
    }

    async fn login(&self, origin: &str, key: &str) -> Result<String, ConnectionStatus> {
        let response = self
            .http
            .post(Self::request_url(origin, "/api/session"))
            .header(header::ORIGIN, origin)
            .json(&Login { key })
            .send()
            .await
            .map_err(|_| ConnectionStatus::ServerUnavailable)?;
        if response.status() == StatusCode::UNAUTHORIZED {
            return Err(ConnectionStatus::AuthenticationRejected);
        }
        if response.status() == StatusCode::TOO_MANY_REQUESTS {
            return Err(ConnectionStatus::AuthenticationRejected);
        }
        if response.status() == StatusCode::NOT_FOUND {
            return Err(ConnectionStatus::IncompatibleServer);
        }
        if response.status() != StatusCode::NO_CONTENT {
            return Err(if response.status().is_server_error() {
                ConnectionStatus::ServerUnavailable
            } else {
                ConnectionStatus::IncompatibleServer
            });
        }
        let raw = response
            .headers()
            .get(header::SET_COOKIE)
            .and_then(|value| value.to_str().ok())
            .ok_or(ConnectionStatus::IncompatibleServer)?;
        let token = raw
            .strip_prefix("tada_session=")
            .and_then(|value| value.split(';').next())
            .filter(|value| value.len() == 64 && value.bytes().all(|b| b.is_ascii_hexdigit()))
            .ok_or(ConnectionStatus::IncompatibleServer)?;
        Ok(format!("tada_session={token}"))
    }

    async fn logout(&self, origin: &str, cookie: &str) {
        let _ = self
            .http
            .delete(Self::request_url(origin, "/api/session"))
            .header(header::ORIGIN, origin)
            .header(header::COOKIE, cookie)
            .timeout(Duration::from_secs(3))
            .send()
            .await;
    }

    fn store_credential(&self, key: &str) -> Result<(), String> {
        let sealed =
            database_protection::dpapi(key.as_bytes(), true).map_err(StorageError::for_ui)?;
        let mut bytes = Vec::with_capacity(CREDENTIAL_MAGIC.len() + sealed.len());
        bytes.extend_from_slice(CREDENTIAL_MAGIC);
        bytes.extend_from_slice(&sealed);
        let parent = self
            .credential_path
            .parent()
            .ok_or("Could not save the workspace credential.")?;
        fs::create_dir_all(parent).map_err(|_| "Could not save the workspace credential.")?;
        let mut temporary = tempfile::NamedTempFile::new_in(parent)
            .map_err(|_| "Could not save the workspace credential.")?;
        temporary
            .write_all(&bytes)
            .and_then(|_| temporary.as_file().sync_all())
            .map_err(|_| "Could not save the workspace credential.")?;
        if self.credential_path.exists() {
            fs::remove_file(&self.credential_path)
                .map_err(|_| "Could not replace the saved workspace credential.")?;
        }
        temporary
            .persist(&self.credential_path)
            .map_err(|_| "Could not save the workspace credential.")?;
        Ok(())
    }

    fn load_credential(&self) -> Result<Option<Secret>, String> {
        let bytes = match fs::read(&self.credential_path) {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(_) => return Err("The saved workspace credential could not be opened.".into()),
        };
        if bytes.len() > 4096 || !bytes.starts_with(CREDENTIAL_MAGIC) {
            return Err("The saved workspace credential could not be opened.".into());
        }
        let plaintext = database_protection::dpapi(&bytes[CREDENTIAL_MAGIC.len()..], false)
            .map_err(|_| "The saved workspace credential could not be opened.")?;
        if plaintext.len() != 64 || !plaintext.iter().all(u8::is_ascii_hexdigit) {
            return Err("The saved workspace credential could not be opened.".into());
        }
        let text = std::str::from_utf8(&plaintext)
            .map_err(|_| "The saved workspace credential could not be opened.")?;
        Ok(Some(Secret::new(text.to_owned())))
    }

    fn remove_credential(&self) -> Result<(), String> {
        match fs::remove_file(&self.credential_path) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(_) => Err("Could not remove the saved workspace credential.".into()),
        }
    }

    pub(crate) async fn status(&self) -> Result<WorkspaceStatus, String> {
        let settings = self.settings()?;
        if settings.mode == WorkspaceMode::Standalone {
            self.set_connection(ConnectionStatus::Standalone, settings.server_id.clone());
            return self.status_snapshot(ConnectionStatus::Standalone);
        }
        let Some(origin) = settings.origin.clone() else {
            self.set_connection(ConnectionStatus::NotConfigured, None);
            return self.status_snapshot(ConnectionStatus::NotConfigured);
        };

        let current_cookie = self
            .runtime
            .lock()
            .ok()
            .and_then(|runtime| runtime.session.clone());
        if let Some(cookie) = current_cookie {
            match self.authenticated_info(&origin, &cookie).await {
                Ok(info) if Some(info.server_id.clone()) == settings.server_id => {
                    self.set_connection(ConnectionStatus::Connected, Some(info.server_id));
                    return self.status_snapshot(ConnectionStatus::Connected);
                }
                Ok(info) => {
                    if let Ok(mut runtime) = self.runtime.lock() {
                        runtime.session = None;
                    }
                    self.logout(&origin, &cookie).await;
                    self.set_connection(ConnectionStatus::IdentityChanged, Some(info.server_id));
                    return self.status_snapshot(ConnectionStatus::IdentityChanged);
                }
                Err(ConnectionStatus::AuthenticationRequired) => {
                    if let Ok(mut runtime) = self.runtime.lock() {
                        runtime.session = None;
                    }
                }
                Err(status) => {
                    self.set_connection(status, settings.server_id.clone());
                    return self.status_snapshot(status);
                }
            }
        }

        let key = match self.load_credential() {
            Ok(Some(key)) => key,
            Ok(None) => {
                self.set_connection(ConnectionStatus::AuthenticationRequired, settings.server_id);
                return self.status_snapshot(ConnectionStatus::AuthenticationRequired);
            }
            Err(_) => {
                self.set_connection(ConnectionStatus::AuthenticationRejected, settings.server_id);
                return self.status_snapshot(ConnectionStatus::AuthenticationRejected);
            }
        };
        match self.probe(&origin).await {
            Ok(info) if Some(info.server_id.clone()) == settings.server_id => {}
            Ok(info) => {
                self.set_connection(ConnectionStatus::IdentityChanged, Some(info.server_id));
                return self.status_snapshot(ConnectionStatus::IdentityChanged);
            }
            Err(status) => {
                self.set_connection(status, settings.server_id.clone());
                return self.status_snapshot(status);
            }
        }
        let cookie = match self.login(&origin, &key).await {
            Ok(cookie) => cookie,
            Err(status) => {
                self.set_connection(status, settings.server_id.clone());
                return self.status_snapshot(status);
            }
        };
        match self.authenticated_info(&origin, &cookie).await {
            Ok(info) if Some(info.server_id.clone()) == settings.server_id => {
                if let Ok(mut runtime) = self.runtime.lock() {
                    runtime.session = Some(cookie);
                }
                self.set_connection(ConnectionStatus::Connected, Some(info.server_id));
                self.status_snapshot(ConnectionStatus::Connected)
            }
            Ok(info) => {
                self.logout(&origin, &cookie).await;
                self.set_connection(ConnectionStatus::IdentityChanged, Some(info.server_id));
                self.status_snapshot(ConnectionStatus::IdentityChanged)
            }
            Err(status) => {
                self.logout(&origin, &cookie).await;
                self.set_connection(status, settings.server_id.clone());
                self.status_snapshot(status)
            }
        }
    }

    pub(crate) async fn test_server(&self, origin: &str) -> ConnectionTest {
        match self.probe(origin).await {
            Ok(info) => ConnectionTest {
                connection: ConnectionStatus::ServerAvailable,
                server_id: Some(info.server_id),
                protocol_version: Some(info.protocol_version),
            },
            Err(connection) => ConnectionTest {
                connection,
                server_id: None,
                protocol_version: None,
            },
        }
    }

    pub(crate) async fn connect(
        &self,
        input_origin: &str,
        access_key: Secret,
        remember: bool,
        expected_server_id: &str,
        privacy_acknowledged: bool,
    ) -> Result<WorkspaceStatus, String> {
        if !privacy_acknowledged {
            return Err(
                "Review and accept the shared workspace privacy notice before connecting.".into(),
            );
        }
        self.switching
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .map_err(|_| "Another workspace change is already in progress.")?;
        let _switching = Switching(&self.switching);
        let origin = validate_origin(input_origin).map_err(str::to_owned)?;
        let current = self.settings()?;
        let same_workspace = current.mode == WorkspaceMode::Connected
            && current.origin.as_deref() == Some(origin.as_str())
            && current.server_id.as_deref() == Some(expected_server_id);
        if !same_workspace && self.timers.blocked().await {
            return Err("Finish active local timers and save or explicitly discard pending completions before switching workspaces.".into());
        }
        if self.in_flight.load(Ordering::Acquire) != 0 {
            return Err(
                "Wait for the current workspace request to finish before switching.".into(),
            );
        }
        let active_local_sessions = self
            .db
            .run(has_active_local_sessions)
            .map_err(|_| "Could not check for an active local focus or meditation session.")?;
        if active_local_sessions {
            return Err("Finish the active local focus or meditation session before connecting to another workspace.".into());
        }
        let key = access_key.as_str();
        if key.len() != 64 || !key.bytes().all(|byte| byte.is_ascii_hexdigit()) {
            return Err("Enter the 64-character workspace access key.".into());
        }
        let info = self.probe(&origin).await.map_err(status_message)?;
        if info.server_id != expected_server_id {
            return Err("The workspace identity changed after the connection test. Test the server again before signing in.".into());
        }
        self.set_connection(ConnectionStatus::Checking, Some(info.server_id.clone()));
        let cookie = match self.login(&origin, key).await {
            Ok(cookie) => cookie,
            Err(status) => {
                self.set_connection(status, Some(info.server_id));
                return Err(status_message(status).into());
            }
        };
        let authenticated = match self.authenticated_info(&origin, &cookie).await {
            Ok(info) => info,
            Err(status) => {
                self.logout(&origin, &cookie).await;
                self.set_connection(status, None);
                return Err(status_message(status).into());
            }
        };
        if authenticated.server_id != info.server_id {
            self.logout(&origin, &cookie).await;
            self.set_connection(
                ConnectionStatus::IdentityChanged,
                Some(authenticated.server_id),
            );
            return Err(
                "The workspace identity changed during sign-in. No workspace data was opened."
                    .into(),
            );
        }
        let credential_result = if remember {
            self.store_credential(key)
        } else {
            self.remove_credential()
        };
        if let Err(error) = credential_result {
            self.logout(&origin, &cookie).await;
            return Err(error);
        }
        if let Err(error) = self.save_settings(
            WorkspaceMode::Connected,
            Some(origin.clone()),
            Some(authenticated.server_id.clone()),
        ) {
            self.logout(&origin, &cookie).await;
            if remember {
                let _ = self.remove_credential();
            }
            return Err(error);
        }
        self.invalidate_requests();
        if let Ok(mut runtime) = self.runtime.lock() {
            runtime.session = Some(cookie);
            runtime.connection = ConnectionStatus::Connected;
            runtime.server_id = Some(authenticated.server_id);
        }
        self.status_snapshot(ConnectionStatus::Connected)
    }

    pub(crate) async fn use_standalone(&self) -> Result<WorkspaceStatus, String> {
        self.switching
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .map_err(|_| "Another workspace change is already in progress.")?;
        let _switching = Switching(&self.switching);
        if self.timers.blocked().await {
            return Err("Finish active local timers and save or explicitly discard pending completions before switching workspaces.".into());
        }
        if self.in_flight.load(Ordering::Acquire) != 0 {
            return Err(
                "Wait for the current workspace request to finish before switching.".into(),
            );
        }
        let settings = self.settings()?;
        let cookie = self
            .runtime
            .lock()
            .map_err(|_| "Workspace connection is unavailable.")?
            .session
            .clone();
        self.save_settings(
            WorkspaceMode::Standalone,
            settings.origin.clone(),
            settings.server_id.clone(),
        )?;
        self.invalidate_requests();
        if let Ok(mut runtime) = self.runtime.lock() {
            runtime.session = None;
            runtime.connection = ConnectionStatus::Standalone;
        }
        if let (Some(origin), Some(cookie)) = (settings.origin.as_deref(), cookie) {
            self.logout(origin, &cookie).await;
        }
        self.remove_credential()?;
        self.status_snapshot(ConnectionStatus::Standalone)
    }

    pub(crate) fn forget_credential(&self) -> Result<WorkspaceStatus, String> {
        self.remove_credential()?;
        let settings = self.settings()?;
        let session_active = self
            .runtime
            .lock()
            .map_err(|_| "Workspace connection is unavailable.")?
            .session
            .is_some();
        let status = match (settings.mode, session_active) {
            (WorkspaceMode::Connected, true) => ConnectionStatus::Connected,
            (WorkspaceMode::Connected, false) => ConnectionStatus::AuthenticationRequired,
            (WorkspaceMode::Standalone, _) => ConnectionStatus::Standalone,
        };
        self.set_connection(status, settings.server_id);
        self.status_snapshot(status)
    }

    pub(crate) async fn sign_out(&self) -> Result<WorkspaceStatus, String> {
        self.switching
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .map_err(|_| "Another workspace change is already in progress.")?;
        let _switching = Switching(&self.switching);
        if self.in_flight.load(Ordering::Acquire) != 0 {
            return Err(
                "Wait for the current workspace request to finish before signing out.".into(),
            );
        }
        self.remove_credential()?;
        let settings = self.settings()?;
        let cookie = {
            let mut runtime = self
                .runtime
                .lock()
                .map_err(|_| "Workspace connection is unavailable.")?;
            runtime.session.take()
        };
        self.invalidate_requests();
        let status = if settings.mode == WorkspaceMode::Connected {
            ConnectionStatus::AuthenticationRequired
        } else {
            ConnectionStatus::Standalone
        };
        self.set_connection(status, settings.server_id.clone());
        if let (Some(origin), Some(cookie)) = (settings.origin.as_deref(), cookie) {
            // Signing out on this device must still complete when the server is
            // offline. The cookie is cleared locally before this best-effort
            // remote invalidation, and server-side sessions expire on their own.
            self.logout(origin, &cookie).await;
        }
        self.status_snapshot(status)
    }

    pub(crate) async fn call(&self, request: Value) -> Result<Value, String> {
        if self.switching.load(Ordering::Acquire) {
            return Err("A workspace change is in progress. Please wait before editing.".into());
        }
        match serde_json::from_value::<TaskOperation>(request.clone()) {
            Ok(TaskOperation::SessionData {
                kind,
                days,
                history_page,
            }) => {
                if !matches!(kind.as_str(), "focus" | "meditation") {
                    return Err("Invalid session area.".into());
                }
                drop((days, history_page));
            }
            Ok(TaskOperation::SessionComplete { record }) => {
                crate::sessions::validate(&record, storage::now().map_err(StorageError::for_ui)?)
                    .map_err(StorageError::for_ui)?
            }
            Ok(TaskOperation::SharedRemindersData {}) => {}
            Ok(TaskOperation::SharedRemindersUpdate {
                action,
                expected_revision,
                request_id,
            }) => {
                crate::shared_reminders::validate(&action).map_err(StorageError::for_ui)?;
                if expected_revision.len() != 64 || Uuid::parse_str(&request_id).is_err() {
                    return Err("Invalid reminder request.".into());
                }
            }
            Ok(TaskOperation::DailyData { domain, selected }) => {
                if !matches!(domain.as_str(), "rituals" | "planner") {
                    return Err("This daily-life area is unavailable.".into());
                }
                drop(selected);
            }
            Ok(TaskOperation::DailyUpdate {
                domain,
                selected,
                action,
                expected_revision,
                request_id,
            }) => {
                crate::daily::validate(&domain, &action).map_err(StorageError::for_ui)?;
                if expected_revision.len() != 64 || Uuid::parse_str(&request_id).is_err() {
                    return Err("Invalid daily-life request.".into());
                }
                drop(selected);
            }
            Ok(TaskOperation::AcademicData {}) => {}
            Ok(TaskOperation::AcademicUpdate {
                action,
                expected_revision,
                request_id,
            }) => {
                crate::academic::validate(&action).map_err(StorageError::for_ui)?;
                if expected_revision.len() != 64 || Uuid::parse_str(&request_id).is_err() {
                    return Err("Invalid academic revision or request identifier.".into());
                }
            }
            Ok(TaskOperation::ConnectedDreamscapeData {}) => {}
            Ok(TaskOperation::ConnectedDreamscapeUpdate {
                action,
                expected_revision,
                request_id,
            }) => {
                crate::dreamscape::validate_connected_action(&action)
                    .map_err(StorageError::for_ui)?;
                if expected_revision.len() != 64 || Uuid::parse_str(&request_id).is_err() {
                    return Err("Invalid Dreamscape revision or request identifier.".into());
                }
            }
            Ok(TaskOperation::ConnectedDreamLayout {
                id,
                revision,
                layout,
                expected_revision,
                request_id,
            }) => {
                validate_uuid(&id, "Invalid Dreamscape board identifier.")?;
                if revision < 0
                    || expected_revision.len() != 64
                    || Uuid::parse_str(&request_id).is_err()
                {
                    return Err("Invalid Dreamscape revision or request identifier.".into());
                }
                drop(layout);
            }
            Ok(TaskOperation::ConnectedDreamImageImport {
                board_id,
                asset_id,
                name,
                payload,
                expected_revision,
                request_id,
            }) => {
                validate_uuid(&board_id, "Invalid Dreamscape board identifier.")?;
                validate_uuid(&asset_id, "Invalid Dreamscape media identifier.")?;
                if name.len() > 960
                    || payload.len() > 16 * 1024 * 1024
                    || expected_revision.len() != 64
                    || Uuid::parse_str(&request_id).is_err()
                {
                    return Err("Invalid Dreamscape media request.".into());
                }
            }
            Ok(TaskOperation::ConnectedDreamAsset { id }) => {
                validate_uuid(&id, "Invalid Dreamscape media identifier.")?;
            }
            Ok(TaskOperation::ConnectedRitualImage { id })
            | Ok(TaskOperation::ConnectedLearningAttachment { id }) => {
                validate_uuid(&id, "Invalid shared media identifier.")?;
            }
            Ok(TaskOperation::ConnectedLearningAttachmentUpload {
                action,
                name,
                payload,
                expected_revision,
                request_id,
            }) => {
                crate::academic::validate(&action).map_err(StorageError::for_ui)?;
                if name.len() > 960
                    || payload.len() > 7 * 1024 * 1024
                    || expected_revision.len() != 64
                    || Uuid::parse_str(&request_id).is_err()
                {
                    return Err("Invalid certificate attachment request.".into());
                }
            }
            Ok(TaskOperation::JourneyData { query }) => drop(query),
            Ok(TaskOperation::ListTasks {}) => {}
            Ok(TaskOperation::TasksData {}) => {}
            Ok(TaskOperation::TasksUpdate {
                action,
                expected_revision,
                request_id,
            }) => {
                let mutation: RevisionedTaskMutation = serde_json::from_value(action)
                    .map_err(|_| "Invalid task change. Refresh your tasks and try again.")?;
                let (id, timestamp) = match mutation {
                    RevisionedTaskMutation::Save {
                        id,
                        expected_updated_at,
                        ..
                    } => (id, expected_updated_at),
                    RevisionedTaskMutation::Complete {
                        id,
                        expected_updated_at,
                        ..
                    }
                    | RevisionedTaskMutation::Delete {
                        id,
                        expected_updated_at,
                    } => (id, Some(expected_updated_at)),
                };
                validate_uuid(&id, "Invalid task identifier.")?;
                if timestamp.is_some_and(|value| !(0..=253_402_300_799_999).contains(&value)) {
                    return Err("Invalid task revision.".into());
                }
                if expected_revision.len() != 64 || Uuid::parse_str(&request_id).is_err() {
                    return Err("Invalid task revision or request identifier.".into());
                }
            }
            Ok(TaskOperation::SaveTask { .. })
            | Ok(TaskOperation::CompleteTask { .. })
            | Ok(TaskOperation::DeleteTask { .. }) => {
                return Err(
                    "This task editor is outdated. Reload TA-DA to use protected task changes."
                        .into(),
                );
            }
            Err(_) => {
                return Err("This operation is not supported in Connected Workspace yet.".into());
            }
        }
        let payload =
            serde_json::to_vec(&request).map_err(|_| "Could not prepare the workspace request.")?;
        if payload.len() > MAX_REQUEST_BYTES {
            return Err("This workspace request is too large for the shared workspace.".into());
        }
        let settings = self.settings()?;
        if settings.mode != WorkspaceMode::Connected {
            return Err("Select Connected Workspace before using shared records.".into());
        }
        let origin = settings
            .origin
            .ok_or("Configure the shared workspace before continuing.")?;
        let cookie = {
            let runtime = self
                .runtime
                .lock()
                .map_err(|_| "Workspace connection is unavailable.")?;
            runtime
                .session
                .clone()
                .ok_or("Sign in to the shared workspace before continuing.")?
        };
        let cancellable_id = match request["command"].as_str() {
            Some("connected_dream_image_import") | Some("connected_learning_attachment_upload") => {
                request["args"]["requestId"].as_str().map(str::to_owned)
            }
            _ => None,
        };
        let mut per_request_receiver = if let Some(id) = &cancellable_id {
            validate_uuid(id, "Invalid media request identifier.")?;
            let (sender, receiver) = tokio::sync::watch::channel(false);
            let mut requests = self
                .request_cancellations
                .lock()
                .map_err(|_| "The workspace request is unavailable.")?;
            if requests.contains_key(id) {
                return Err("This media request is already in progress.".into());
            }
            requests.insert(id.clone(), sender);
            Some(receiver)
        } else {
            None
        };
        let _active_request = ActiveRequest {
            requests: &self.request_cancellations,
            id: cancellable_id,
        };
        let per_request_cancelled = async {
            if let Some(receiver) = per_request_receiver.as_mut() {
                let _ = receiver.changed().await;
            } else {
                std::future::pending::<()>().await;
            }
        };
        tokio::pin!(per_request_cancelled);
        let mut cancellation = self.request_cancellation.subscribe();
        let generation = self.generation.load(Ordering::Acquire);
        self.in_flight.fetch_add(1, Ordering::AcqRel);
        let _in_flight = InFlight(&self.in_flight);
        if self.switching.load(Ordering::Acquire) {
            return Err("A workspace change is in progress. Please wait before editing.".into());
        }
        let response = self
            .http
            .post(Self::request_url(&origin, "/api/workspace"))
            .header(header::ORIGIN, &origin)
            .header(header::COOKIE, cookie)
            .header(header::CONTENT_TYPE, "application/json")
            .body(payload)
            .send();
        let response = tokio::select! {
            biased;
            _ = &mut per_request_cancelled => {
                return Err("The media upload was canceled. The server may already have saved it; refresh the record before retrying.".into());
            }
            _ = cancellation.changed() => {
                return Err("The connected task request was canceled. The server may already have applied the action; check Tasks before retrying.".into());
            }
            response = response => response,
        };
        if generation != self.generation.load(Ordering::Acquire) {
            return Err(
                "The workspace changed before this response arrived. Reload the active workspace."
                    .into(),
            );
        }
        let response = match response {
            Ok(response) => response,
            Err(error) => {
                let status = if error.is_timeout() {
                    ConnectionStatus::Disconnected
                } else {
                    ConnectionStatus::ServerUnavailable
                };
                self.set_connection(status, settings.server_id);
                return Err(status_message(status).into());
            }
        };
        if response.status() == StatusCode::UNAUTHORIZED {
            if let Ok(mut runtime) = self.runtime.lock() {
                runtime.session = None;
            }
            self.set_connection(ConnectionStatus::AuthenticationRequired, settings.server_id);
            return Err(status_message(ConnectionStatus::AuthenticationRequired).into());
        }
        if response.status() == StatusCode::NOT_FOUND {
            self.set_connection(ConnectionStatus::IncompatibleServer, settings.server_id);
            return Err(status_message(ConnectionStatus::IncompatibleServer).into());
        }
        if response.status().is_server_error() {
            self.set_connection(ConnectionStatus::ServerUnavailable, settings.server_id);
            return Err(status_message(ConnectionStatus::ServerUnavailable).into());
        }
        if response.status() == StatusCode::PAYLOAD_TOO_LARGE {
            return Err("This task request is too large for the shared workspace.".into());
        }
        let status = response.status();
        let bytes = tokio::select! {
            biased;
            _ = &mut per_request_cancelled => {
                return Err("The media upload was canceled. The server may already have saved it; refresh the record before retrying.".into());
            }
            _ = cancellation.changed() => {
                return Err("The connected task request was canceled. The server may already have applied the action; check Tasks before retrying.".into());
            }
            bytes = Self::read_bounded(response, MAX_RESPONSE_BYTES) => bytes?,
        };
        // Cancellation can race the final body chunk. Never publish a response
        // from an invalidated request, even when the network read won select!.
        if generation != self.generation.load(Ordering::Acquire) {
            return Err("The connected request was canceled. Check the authoritative records before retrying an action.".into());
        }
        if !status.is_success() {
            let message = serde_json::from_slice::<ErrorReply>(&bytes)
                .ok()
                .map(|reply| reply.message.chars().take(300).collect::<String>())
                .filter(|message| !message.is_empty())
                .unwrap_or_else(|| "The shared workspace rejected this request.".into());
            return Err(message);
        }
        self.set_connection(ConnectionStatus::Connected, settings.server_id);
        serde_json::from_slice(&bytes)
            .map_err(|_| "The shared workspace returned an unreadable task response.".into())
    }
}

fn status_message(status: ConnectionStatus) -> &'static str {
    match status {
        ConnectionStatus::AuthenticationRequired => "Sign in to the shared workspace to continue.",
        ConnectionStatus::AuthenticationRejected => "That workspace access key was not accepted.",
        ConnectionStatus::ServerUnavailable => {
            "The shared server is unavailable. Your active workspace has not changed."
        }
        ConnectionStatus::Disconnected => {
            "The request timed out. Check the server before retrying."
        }
        ConnectionStatus::IncompatibleServer => {
            "This server does not support the TA-DA workspace protocol required by this version."
        }
        ConnectionStatus::IdentityChanged => {
            "This address now identifies a different workspace. Review it before connecting."
        }
        _ => "The shared workspace could not complete this request.",
    }
}

#[tauri::command]
pub(crate) async fn workspace_get_status(
    state: tauri::State<'_, Client>,
) -> Result<WorkspaceStatus, String> {
    state.status().await
}

#[tauri::command]
pub(crate) async fn workspace_test_server(
    state: tauri::State<'_, Client>,
    origin: String,
) -> Result<ConnectionTest, String> {
    Ok(state.test_server(&origin).await)
}

#[tauri::command]
pub(crate) async fn workspace_connect(
    state: tauri::State<'_, Client>,
    origin: String,
    access_key: Secret,
    remember: bool,
    expected_server_id: String,
    privacy_acknowledged: bool,
) -> Result<WorkspaceStatus, String> {
    state
        .connect(
            &origin,
            access_key,
            remember,
            &expected_server_id,
            privacy_acknowledged,
        )
        .await
}

#[tauri::command]
pub(crate) async fn workspace_use_standalone(
    state: tauri::State<'_, Client>,
) -> Result<WorkspaceStatus, String> {
    state.use_standalone().await
}

#[tauri::command]
pub(crate) async fn workspace_forget_credential(
    state: tauri::State<'_, Client>,
) -> Result<WorkspaceStatus, String> {
    state.forget_credential()
}

#[tauri::command]
pub(crate) async fn workspace_sign_out(
    state: tauri::State<'_, Client>,
) -> Result<WorkspaceStatus, String> {
    state.sign_out().await
}

#[tauri::command]
pub(crate) async fn workspace_call(
    state: tauri::State<'_, Client>,
    request: Value,
) -> Result<Value, String> {
    state.call(request).await
}

#[tauri::command]
pub(crate) fn workspace_cancel_requests(state: tauri::State<'_, Client>) {
    state.cancel_requests();
}

#[tauri::command]
pub(crate) fn workspace_cancel_request(
    state: tauri::State<'_, Client>,
    request_id: String,
) -> bool {
    Uuid::parse_str(&request_id).is_ok() && state.cancel_request(&request_id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_secure_network_origins_and_loopback_http() {
        assert_eq!(
            validate_origin("http://127.0.0.1:8787/").unwrap(),
            "http://127.0.0.1:8787"
        );
        assert!(validate_origin("http://localhost:8787").is_ok());
        assert!(validate_origin("https://tada.example.test").is_ok());
        assert!(validate_origin("http://192.168.1.5:8787").is_err());
        assert!(validate_origin("https://tada.example.test/path").is_err());
        assert!(validate_origin("https://user@tada.example.test").is_err());
        assert!(validate_origin("https://tada.example.test/?key=value").is_err());
    }

    #[test]
    fn command_shape_is_strict_and_supported_reads_are_narrowly_allowlisted() {
        assert!(
            serde_json::from_value::<TaskOperation>(
                serde_json::json!({"command":"list_tasks","args":{}})
            )
            .is_ok()
        );
        assert!(
            serde_json::from_value::<TaskOperation>(serde_json::json!({
                "command":"tasks_data","args":{}
            }))
            .is_ok()
        );
        assert!(serde_json::from_value::<TaskOperation>(serde_json::json!({
            "command":"tasks_update",
            "args":{"action":{"type":"complete","id":Uuid::new_v4().to_string(),"completed":true,"expectedUpdatedAt":1},"expectedRevision":"a".repeat(64),"requestId":Uuid::new_v4().to_string()}
        })).is_ok());
        assert!(
            serde_json::from_value::<TaskOperation>(serde_json::json!({
                "command":"legacy_daily_data","args":{"domain":"rituals","selected":null}
            }))
            .is_err()
        );
        assert!(
            serde_json::from_value::<TaskOperation>(
                serde_json::json!({"command":"update_comfort","args":{"action":null}})
            )
            .is_err()
        );
        assert!(
            serde_json::from_value::<TaskOperation>(
                serde_json::json!({"command":"delete_task","args":{"id":"x","extra":true}})
            )
            .is_err()
        );
        assert!(
            serde_json::from_value::<TaskOperation>(serde_json::json!({
                "command":"journey_data",
                "args":{"query":{"period":"seven","start":null,"end":null,"task":null,"course":null,"subject":null,"skill":null,"goal":null}}
            }))
            .is_ok()
        );
        assert!(
            serde_json::from_value::<TaskOperation>(serde_json::json!({
                "command":"journey_private",
                "args":{"query":{"start":"2026-12-01","end":"2026-12-10","planner":true,"journal":true,"mood":true}}
            }))
            .is_err()
        );
    }

    #[test]
    fn cancellation_signals_are_delivered_to_current_requests() {
        let temp = tempfile::tempdir().unwrap();
        let client = Client::new(Database::new(temp.path().to_path_buf())).unwrap();
        let mut cancellation = client.request_cancellation.subscribe();
        client.cancel_requests();
        assert!(cancellation.has_changed().unwrap());
        assert_eq!(*cancellation.borrow_and_update(), 1);
    }

    #[test]
    fn request_scoped_cancellation_is_delivered_without_replacing_other_requests() {
        let temp = tempfile::tempdir().unwrap();
        let client = Client::new(Database::new(temp.path().to_path_buf())).unwrap();
        let id = Uuid::new_v4().to_string();
        let other = Uuid::new_v4().to_string();
        let (sender, mut receiver) = tokio::sync::watch::channel(false);
        let (other_sender, mut other_receiver) = tokio::sync::watch::channel(false);
        client
            .request_cancellations
            .lock()
            .unwrap()
            .insert(id.clone(), sender);
        client
            .request_cancellations
            .lock()
            .unwrap()
            .insert(other, other_sender);
        assert!(client.cancel_request(&id));
        assert!(*receiver.borrow_and_update());
        assert!(!*other_receiver.borrow_and_update());
    }

    #[tokio::test]
    async fn canceling_connected_media_request_aborts_in_flight_http_wait() {
        use std::{io::Read, net::TcpListener, sync::mpsc, thread, time::Duration};

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let (accepted_tx, accepted_rx) = mpsc::channel();
        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = [0; 4096];
            let _ = stream.read(&mut request);
            accepted_tx.send(()).unwrap();
            let mut remainder = [0; 4096];
            let _ = stream.read(&mut remainder);
        });

        let temp = tempfile::tempdir().unwrap();
        let client =
            std::sync::Arc::new(Client::new(Database::new(temp.path().to_path_buf())).unwrap());
        client
            .save_settings(
                WorkspaceMode::Connected,
                Some(format!("http://{address}")),
                Some(Uuid::new_v4().to_string()),
            )
            .unwrap();
        client.runtime.lock().unwrap().session = Some("tada_session=synthetic".into());

        let request_id = Uuid::new_v4().to_string();
        let request = serde_json::json!({
            "command":"connected_dream_image_import",
            "args":{
                "boardId":Uuid::new_v4().to_string(),
                "assetId":Uuid::new_v4().to_string(),
                "name":"synthetic.png",
                "payload":"",
                "expectedRevision":"a".repeat(64),
                "requestId":request_id
            }
        });
        let call_client = std::sync::Arc::clone(&client);
        let call = tokio::spawn(async move { call_client.call(request).await });
        tokio::task::spawn_blocking(move || {
            accepted_rx.recv_timeout(Duration::from_secs(5)).unwrap()
        })
        .await
        .unwrap();

        assert!(client.cancel_request(&request_id));
        let error = tokio::time::timeout(Duration::from_secs(5), call)
            .await
            .unwrap()
            .unwrap()
            .unwrap_err();
        assert!(error.contains("media upload was canceled"));
        assert!(
            !client
                .request_cancellations
                .lock()
                .unwrap()
                .contains_key(&request_id)
        );
        server.join().unwrap();
    }

    #[test]
    fn active_local_focus_or_meditation_blocks_connecting() {
        let db = crate::storage::open(std::path::Path::new(":memory:")).unwrap();
        assert!(!has_active_local_sessions(&db).unwrap());

        db.execute(
            "UPDATE focus_timer SET timer_id='focus-session', ends_at=1000 WHERE singleton=1",
            [],
        )
        .unwrap();
        assert!(has_active_local_sessions(&db).unwrap());

        db.execute(
            "UPDATE focus_timer SET timer_id=NULL, ends_at=NULL WHERE singleton=1",
            [],
        )
        .unwrap();
        db.execute(
            "INSERT INTO meditation_timer(singleton,id,duration_minutes,started_at,ends_at) VALUES(1,'meditation-session',5,0,300000)",
            [],
        )
        .unwrap();
        assert!(has_active_local_sessions(&db).unwrap());
    }

    #[tokio::test]
    async fn connected_mode_without_a_saved_key_requires_sign_in() {
        let temp = tempfile::tempdir().unwrap();
        let db = Database::new(temp.path().to_path_buf());
        let client = Client::new(db).unwrap();
        let identity = Uuid::new_v4().to_string();
        client
            .save_settings(
                WorkspaceMode::Connected,
                Some("https://workspace.example.test".into()),
                Some(identity),
            )
            .unwrap();

        let status = client.status().await.unwrap();
        assert_eq!(status.mode, WorkspaceMode::Connected);
        assert_eq!(status.connection, ConnectionStatus::AuthenticationRequired);
        assert!(!status.credential_saved);
        let serialized = serde_json::to_value(status).unwrap();
        assert!(serialized.get("accessKey").is_none());
        assert!(serialized.get("credential").is_none());
    }

    #[tokio::test]
    async fn returning_to_standalone_keeps_local_records() {
        let temp = tempfile::tempdir().unwrap();
        let db = Database::new(temp.path().to_path_buf());
        let client = Client::new(db.clone()).unwrap();
        let input: TaskInput = serde_json::from_value(serde_json::json!({
            "title": "Synthetic local task",
            "description": "",
            "category": "personal",
            "priority": "normal",
            "dueAt": null
        }))
        .unwrap();
        db.run_mut(move |connection| storage::save_task(connection, None, input))
            .unwrap();
        client
            .save_settings(
                WorkspaceMode::Connected,
                Some("https://workspace.example.test".into()),
                Some(Uuid::new_v4().to_string()),
            )
            .unwrap();

        let status = client.use_standalone().await.unwrap();
        assert_eq!(status.mode, WorkspaceMode::Standalone);
        let tasks = db.run(storage::list_tasks).unwrap();
        assert_eq!(tasks.len(), 1);
        assert_eq!(
            serde_json::to_value(&tasks[0]).unwrap()["title"],
            "Synthetic local task"
        );
    }

    #[test]
    fn credential_sidecar_round_trips_through_current_user_dpapi() {
        let temp = tempfile::tempdir().unwrap();
        let db = Database::new(temp.path().to_path_buf());
        let client = Client::new(db).unwrap();
        let key = "a".repeat(64);
        client.store_credential(&key).unwrap();
        let loaded = client.load_credential().unwrap().unwrap();
        assert_eq!(loaded.as_str(), key);
        client.forget_credential().unwrap();
        assert!(client.load_credential().unwrap().is_none());
    }

    #[test]
    fn forgetting_saved_access_key_preserves_the_active_in_memory_session() {
        let temp = tempfile::tempdir().unwrap();
        let client = Client::new(Database::new(temp.path().to_path_buf())).unwrap();
        let server_id = Uuid::new_v4().to_string();
        client
            .save_settings(
                WorkspaceMode::Connected,
                Some("http://127.0.0.1:1".into()),
                Some(server_id.clone()),
            )
            .unwrap();
        client.store_credential(&"a".repeat(64)).unwrap();
        client.runtime.lock().unwrap().session = Some("synthetic-session".into());

        let status = client.forget_credential().unwrap();

        assert_eq!(status.connection, ConnectionStatus::Connected);
        assert!(!status.credential_saved);
        assert_eq!(status.server_id.as_deref(), Some(server_id.as_str()));
        assert_eq!(
            client.runtime.lock().unwrap().session.as_deref(),
            Some("synthetic-session")
        );
    }

    #[tokio::test]
    async fn explicit_sign_out_clears_local_session_and_saved_credential() {
        let temp = tempfile::tempdir().unwrap();
        let client = Client::new(Database::new(temp.path().to_path_buf())).unwrap();
        let server_id = Uuid::new_v4().to_string();
        client
            .save_settings(
                WorkspaceMode::Connected,
                Some("http://127.0.0.1:1".into()),
                Some(server_id.clone()),
            )
            .unwrap();
        client.store_credential(&"b".repeat(64)).unwrap();
        client.runtime.lock().unwrap().session = Some("synthetic-session".into());

        let status = client.sign_out().await.unwrap();

        assert_eq!(status.mode, WorkspaceMode::Connected);
        assert_eq!(status.connection, ConnectionStatus::AuthenticationRequired);
        assert!(!status.credential_saved);
        assert_eq!(status.server_id.as_deref(), Some(server_id.as_str()));
        assert!(client.runtime.lock().unwrap().session.is_none());
        assert!(client.load_credential().unwrap().is_none());
    }

    #[tokio::test]
    async fn connected_active_timer_blocks_workspace_changes_but_allows_same_workspace_reauthentication()
     {
        let temp = tempfile::tempdir().unwrap();
        let client = Client::new(Database::new(temp.path().to_path_buf())).unwrap();
        let server = Uuid::new_v4().to_string();
        let origin = "https://synthetic.example.test";
        client
            .save_settings(
                WorkspaceMode::Connected,
                Some(origin.into()),
                Some(server.clone()),
            )
            .unwrap();
        let active=client.timers.update(&client,"focus".into(),Some(serde_json::json!({"type":"start","phase":"focus","focusMinutes":1,"breakMinutes":1,"taskId":null})),[0,1,2,3,4,5,6,7],0,server.clone(),client.request_generation()).await.unwrap();
        assert!(
            client
                .use_standalone()
                .await
                .unwrap_err()
                .contains("pending completions")
        );
        let changed = client
            .connect(
                origin,
                Secret::new("invalid".into()),
                false,
                &Uuid::new_v4().to_string(),
                true,
            )
            .await
            .unwrap_err();
        assert!(changed.contains("pending completions"));
        // Invalid key stops before any network I/O, but only after passing the
        // same-workspace guard: reconnecting must not strand a pending record.
        let same = client
            .connect(origin, Secret::new("invalid".into()), false, &server, true)
            .await
            .unwrap_err();
        assert!(same.contains("64-character"));
        client
            .timers
            .update(
                &client,
                "focus".into(),
                Some(serde_json::json!({"type":"reset","timerId":active["timer"]["timerId"]})),
                [0, 1, 2, 3, 4, 5, 6, 7],
                0,
                server,
                client.request_generation(),
            )
            .await
            .unwrap();
        assert_eq!(
            client.use_standalone().await.unwrap().mode,
            WorkspaceMode::Standalone
        );
    }
}

#[tauri::command]
pub(crate) async fn workspace_timer(
    state: tauri::State<'_, Client>,
    kind: String,
    action: Option<Value>,
    days: [i64; 8],
    history_page: i64,
) -> Result<Value, String> {
    if state.switching.load(Ordering::Acquire) {
        return Err("A workspace change is in progress.".into());
    }
    state.in_flight.fetch_add(1, Ordering::AcqRel);
    let _in_flight = InFlight(&state.in_flight);
    if state.switching.load(Ordering::Acquire) {
        return Err("A workspace change is in progress.".into());
    }
    let settings = state.settings()?;
    if settings.mode != WorkspaceMode::Connected {
        return Err("Select Connected Workspace before using its local timers.".into());
    }
    let generation = state.request_generation();
    let mut result = state
        .timers
        .update(
            &state,
            kind,
            action,
            days,
            history_page,
            settings
                .server_id
                .ok_or("Verify the shared workspace identity first.")?,
            generation,
        )
        .await?;
    result["connection"] = serde_json::to_value(
        state
            .runtime
            .lock()
            .map_err(|_| "Workspace connection is unavailable.")?
            .connection,
    )
    .map_err(|_| "Could not read workspace connection status.")?;
    Ok(result)
}
