mod backups;
mod commands;
#[cfg(test)]
mod import;
pub(crate) mod legacy;
mod starmind;

use crate::database::Database;
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Request, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use serde::Deserialize;
use std::{
    collections::HashMap,
    env, io,
    net::Ipv4Addr,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use subtle::ConstantTimeEq;
use tower_http::services::ServeDir;
use url::Url;
use uuid::Uuid;

const SESSION_LIFETIME: Duration = Duration::from_secs(7 * 24 * 3600);
const LOGIN_WINDOW: Duration = Duration::from_secs(60);
const COOKIE: &str = "tada_session";
const LEGACY_IMPORT_DISABLED: &str = "The --import-desktop operation is disabled because it copies private primary-database records without category consent. Use a password-protected .tada restore only when a full-workspace replacement is intended.";

fn validate_server_arguments(
    arguments: impl IntoIterator<Item = std::ffi::OsString>,
) -> Result<(), &'static str> {
    let Some(command) = arguments.into_iter().next() else {
        return Ok(());
    };
    if command == "--import-desktop" {
        Err(LEGACY_IMPORT_DISABLED)
    } else {
        Err("Unknown command.")
    }
}

#[derive(Clone)]
struct Server {
    db: Database,
    origin: String,
    host: String,
    workspace_id: String,
    secure: bool,
    key: [u8; 64],
    access: Arc<Mutex<Access>>,
}

#[derive(Default)]
struct Access {
    sessions: HashMap<String, Instant>,
    failed_attempts: Vec<Instant>,
}

fn problem(status: StatusCode, message: &str) -> Response {
    (status, Json(serde_json::json!({ "message": message }))).into_response()
}

fn session_id(headers: &HeaderMap) -> Option<&str> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|value| value.split(';'))
        .find_map(|part| part.trim().strip_prefix("tada_session="))
        .filter(|value| value.len() == 64 && value.bytes().all(|byte| byte.is_ascii_hexdigit()))
}

impl Server {
    fn authorized(&self, headers: &HeaderMap) -> bool {
        let Some(token) = session_id(headers) else {
            return false;
        };
        self.access.lock().is_ok_and(|access| {
            access
                .sessions
                .get(token)
                .is_some_and(|expiry| *expiry > Instant::now())
        })
    }

    fn cookie(&self, token: &str, age: u64) -> HeaderValue {
        let secure = if self.secure { "; Secure" } else { "" };
        HeaderValue::from_str(&format!(
            "{COOKIE}={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={age}{secure}"
        ))
        .expect("session cookie has only fixed ASCII fields")
    }
}

async fn security(State(server): State<Server>, req: Request, next: Next) -> Response {
    let api = req.uri().path().starts_with("/api/");
    let host = req
        .headers()
        .get(header::HOST)
        .and_then(|value| value.to_str().ok());
    if !host.is_some_and(|host| host.eq_ignore_ascii_case(&server.host)) {
        return problem(StatusCode::BAD_REQUEST, "Use the configured TA-DA address.");
    }
    if api
        && matches!(
            *req.method(),
            axum::http::Method::POST | axum::http::Method::PUT | axum::http::Method::DELETE
        )
        && req
            .headers()
            .get(header::ORIGIN)
            .and_then(|value| value.to_str().ok())
            != Some(server.origin.as_str())
    {
        return problem(
            StatusCode::FORBIDDEN,
            "Use the same TA-DA address to make changes.",
        );
    }
    let mut response = next.run(req).await;
    let headers = response.headers_mut();
    if api {
        headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    }
    headers.insert(header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"));
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    response
}

async fn status(State(server): State<Server>, headers: HeaderMap) -> impl IntoResponse {
    Json(serde_json::json!({ "signedIn": server.authorized(&headers) }))
}

async fn connection_info(State(server): State<Server>) -> impl IntoResponse {
    Json(serde_json::json!({
        "serverId": server.workspace_id,
        "protocolVersion": 1
    }))
}

async fn workspace_info(State(server): State<Server>, headers: HeaderMap) -> Response {
    if !server.authorized(&headers) {
        return problem(
            StatusCode::UNAUTHORIZED,
            "Sign in to open your shared workspace.",
        );
    }
    Json(serde_json::json!({
        "serverId": server.workspace_id,
        "protocolVersion": 1
    }))
    .into_response()
}

fn workspace_identity(folder: &std::path::Path) -> io::Result<String> {
    let path = folder.join("workspace.identity");
    let read = || -> io::Result<String> {
        let mut value = String::new();
        let file = std::fs::File::open(&path)?;
        use std::io::Read;
        file.take(128).read_to_string(&mut value)?;
        let id = Uuid::parse_str(value.trim()).map_err(|_| {
            io::Error::new(io::ErrorKind::InvalidData, "invalid workspace identity")
        })?;
        Ok(id.to_string())
    };
    match read() {
        Ok(id) => return Ok(id),
        Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error),
        Err(_) => {}
    }
    let id = Uuid::new_v4().to_string();
    let mut file = match std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
    {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => return read(),
        Err(error) => return Err(error),
    };
    use std::io::Write;
    file.write_all(id.as_bytes())?;
    file.sync_all()?;
    Ok(id)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Login {
    key: String,
}

async fn login(
    State(server): State<Server>,
    headers: HeaderMap,
    Json(input): Json<Login>,
) -> Response {
    let now = Instant::now();
    let Ok(mut access) = server.access.lock() else {
        return problem(
            StatusCode::SERVICE_UNAVAILABLE,
            "Could not start a session. Please try again.",
        );
    };
    if input.key.as_bytes().ct_eq(&server.key).unwrap_u8() == 0 {
        access
            .failed_attempts
            .retain(|attempt| now.duration_since(*attempt) < LOGIN_WINDOW);
        if access.failed_attempts.len() >= 8 {
            return problem(
                StatusCode::TOO_MANY_REQUESTS,
                "Wait a minute before trying again.",
            );
        }
        access.failed_attempts.push(now);
        return problem(StatusCode::UNAUTHORIZED, "That access key did not match.");
    }
    access.sessions.retain(|_, expiry| *expiry > now);
    if let Some(previous) = session_id(&headers) {
        access.sessions.remove(previous);
    }
    if access.sessions.len() >= 64 {
        let oldest = access
            .sessions
            .iter()
            .min_by_key(|(_, expiry)| *expiry)
            .map(|(id, _)| id.clone());
        if let Some(oldest) = oldest {
            access.sessions.remove(&oldest);
        }
    }
    let token = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
    access
        .sessions
        .insert(token.clone(), now + SESSION_LIFETIME);
    (
        [(
            header::SET_COOKIE,
            server.cookie(&token, SESSION_LIFETIME.as_secs()),
        )],
        StatusCode::NO_CONTENT,
    )
        .into_response()
}

async fn logout(State(server): State<Server>, headers: HeaderMap) -> Response {
    if let Some(token) = session_id(&headers) {
        if let Ok(mut access) = server.access.lock() {
            access.sessions.remove(token);
        }
    }
    (
        [(header::SET_COOKIE, server.cookie("", 0))],
        StatusCode::NO_CONTENT,
    )
        .into_response()
}

async fn rpc(State(server): State<Server>, headers: HeaderMap, request: Request) -> Response {
    use axum::extract::FromRequest;
    if !server.authorized(&headers) {
        return problem(
            StatusCode::UNAUTHORIZED,
            "Sign in to open your shared workspace.",
        );
    }
    let command = match Json::<commands::Command>::from_request(request, &server).await {
        Ok(Json(command)) => command,
        Err(error) if error.status() == StatusCode::PAYLOAD_TOO_LARGE => {
            return problem(
                StatusCode::PAYLOAD_TOO_LARGE,
                "This workspace request is too large.",
            );
        }
        Err(_) => {
            return problem(
                StatusCode::BAD_REQUEST,
                "Could not read this workspace request.",
            );
        }
    };
    let db = server.db;
    match tokio::task::spawn_blocking(move || db.run(|conn| command.run(conn, db.folder()))).await {
        Ok(Ok(response)) => response,
        Ok(Err(message)) => problem(StatusCode::UNPROCESSABLE_ENTITY, &message),
        Err(_) => problem(
            StatusCode::SERVICE_UNAVAILABLE,
            "Could not finish this workspace request. Please try again.",
        ),
    }
}

fn origin(value: &str, port: u16) -> std::result::Result<(String, String, bool), String> {
    let url =
        Url::parse(value).map_err(|_| "Choose an origin such as https://tada.example.com.")?;
    let secure = url.scheme() == "https";
    let local_http = url.scheme() == "http"
        && matches!(url.host_str(), Some("localhost" | "127.0.0.1"))
        && url.port_or_known_default() == Some(port);
    if !(secure || local_http)
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.path() != "/"
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err(
            "Use an HTTPS origin or the exact HTTP loopback address for local testing.".into(),
        );
    }
    let base = url.origin().ascii_serialization();
    let host = base
        .split_once("://")
        .expect("HTTP URL has an authority")
        .1
        .to_owned();
    Ok((base, host, secure))
}

fn directory(name: &str) -> std::result::Result<PathBuf, String> {
    env::var_os(name)
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .ok_or_else(|| format!("Set {name} to a private workspace directory."))
}

fn web_assets() -> std::result::Result<PathBuf, &'static str> {
    env::var_os("TA_DA_SYNC_WEB_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("dist-web"))
        .canonicalize()
        .map_err(|_| "Build the web client with npm run build:web or set TA_DA_SYNC_WEB_DIR.")
}

#[tokio::main]
pub async fn run() -> std::result::Result<(), Box<dyn std::error::Error>> {
    validate_server_arguments(env::args_os().skip(1)).map_err(io::Error::other)?;

    let port = env::var("TA_DA_SYNC_PORT")
        .unwrap_or_else(|_| "8787".into())
        .parse::<u16>()?;
    if port == 0 {
        return Err("Choose a fixed loopback port.".into());
    }
    let configured_origin =
        env::var("TA_DA_SYNC_ORIGIN").unwrap_or_else(|_| format!("http://127.0.0.1:{port}"));
    let (origin, host, secure) = origin(&configured_origin, port)?;
    let key = env::var("TA_DA_SYNC_ACCESS_KEY")
        .map_err(|_| "Set TA_DA_SYNC_ACCESS_KEY to a random 64-character hexadecimal key.")?;
    let key: [u8; 64] = key
        .into_bytes()
        .try_into()
        .map_err(|_| "Use a random 64-character hexadecimal access key.")?;
    if !key.iter().all(u8::is_ascii_hexdigit) {
        return Err("Use a random 64-character hexadecimal access key.".into());
    }

    let assets = web_assets()?;
    if !assets.join("index.html").is_file() || !assets.join("manifest.webmanifest").is_file() {
        return Err("The web directory must contain the built TA-DA web app.".into());
    }
    let folder = directory("TA_DA_SYNC_DATA_DIR")?;
    std::fs::create_dir_all(&folder)?;
    let folder = folder.canonicalize()?;
    if folder.starts_with(&assets) || assets.starts_with(&folder) {
        return Err(
            "Keep the shared workspace and served web assets in separate directories.".into(),
        );
    }
    let key_source =
        crate::database_protection::server_source(&assets, &folder).map_err(io::Error::other)?;
    if matches!(key_source, crate::database_protection::KeySource::Legacy)
        && !folder.join("ta-da.sqlite3").is_file()
    {
        return Err("Set TA_DA_SYNC_DATABASE_KEY_FILE before creating a new workspace.".into());
    }
    let workspace_id = workspace_identity(&folder)?;
    let db = Database::protected(folder, key_source);
    db.run(|_| Ok(())).map_err(io::Error::other)?;
    let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, port)).await?;
    let server = Server {
        db,
        origin,
        host,
        workspace_id,
        secure,
        key,
        access: Arc::new(Mutex::new(Access::default())),
    };
    let app = Router::new()
        .route("/api/connection-info", get(connection_info))
        .route("/api/workspace-info", get(workspace_info))
        .route(
            "/api/session",
            get(status)
                .post(login)
                .delete(logout)
                .layer(DefaultBodyLimit::max(1024)),
        )
        .route(
            "/api/workspace",
            post(rpc).layer(DefaultBodyLimit::max(18 * 1024 * 1024)),
        )
        .route(
            "/api/starmind",
            post(starmind::chat).layer(DefaultBodyLimit::max(64 * 1024)),
        )
        .route(
            "/api/starmind/config",
            get(starmind::get_settings)
                .put(starmind::save_settings)
                .delete(starmind::clear_settings)
                .layer(DefaultBodyLimit::max(2 * 1024)),
        )
        .fallback_service(ServeDir::new(assets))
        .route("/api/backup", post(backups::download))
        .route("/api/backup/inspect", post(backups::inspect))
        .route("/api/backup/restore", post(backups::restore))
        .route("/api/workspace-data/delete", post(backups::delete))
        .route(
            "/api/protection",
            get(backups::protection_status).post(backups::upgrade),
        )
        .layer(middleware::from_fn_with_state(server.clone(), security))
        .with_state(server.clone());
    println!("TA-DA web workspace at {}", server.origin);
    axum::serve(listener, app).await?;
    Ok(())
}

#[cfg(test)]
mod command_guard_tests {
    use super::{LEGACY_IMPORT_DISABLED, validate_server_arguments};
    use std::ffi::OsString;

    #[test]
    fn legacy_import_command_is_disabled_before_workspace_setup() {
        let args = ["--import-desktop", "synthetic-source-path"]
            .into_iter()
            .map(OsString::from);
        assert_eq!(validate_server_arguments(args), Err(LEGACY_IMPORT_DISABLED));
    }

    #[test]
    fn other_positional_commands_are_not_accepted() {
        let args = ["--unknown-command"].into_iter().map(OsString::from);
        assert_eq!(validate_server_arguments(args), Err("Unknown command."));
    }

    #[test]
    fn no_command_starts_only_the_normal_server_path() {
        assert_eq!(validate_server_arguments([]), Ok(()));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_loopback_can_use_cleartext() {
        assert!(origin("http://127.0.0.1:8787", 8787).is_ok());
        assert!(origin("http://192.168.1.20:8787", 8787).is_err());
        assert!(origin("https://tada.example.org", 8787).is_ok());
        assert!(origin("https://guest@tada.example.org/", 8787).is_err());
    }

    #[test]
    fn workspace_identity_is_stable_in_its_private_data_directory() {
        let folder = tempfile::tempdir().unwrap();
        let first = workspace_identity(folder.path()).unwrap();
        let second = workspace_identity(folder.path()).unwrap();
        assert_eq!(first, second);
        assert!(Uuid::parse_str(&first).is_ok());
    }

    #[tokio::test]
    async fn workspace_identity_is_publicly_checkable_but_details_require_authentication() {
        let folder = tempfile::tempdir().unwrap();
        let identity = workspace_identity(folder.path()).unwrap();
        let token = "a".repeat(64);
        let mut access = Access::default();
        access
            .sessions
            .insert(token.clone(), Instant::now() + Duration::from_secs(60));
        let server = Server {
            db: Database::new(folder.path().to_path_buf()),
            origin: "http://127.0.0.1:8787".into(),
            host: "127.0.0.1:8787".into(),
            workspace_id: identity.clone(),
            secure: false,
            key: [b'a'; 64],
            access: Arc::new(Mutex::new(access)),
        };

        let public = connection_info(State(server.clone())).await.into_response();
        let public_body = axum::body::to_bytes(public.into_body(), 4096)
            .await
            .unwrap();
        let public_json: serde_json::Value = serde_json::from_slice(&public_body).unwrap();
        assert_eq!(public_json["serverId"], identity);
        assert_eq!(public_json["protocolVersion"], 1);

        let unauthorized = workspace_info(State(server.clone()), HeaderMap::new()).await;
        assert_eq!(unauthorized.status(), StatusCode::UNAUTHORIZED);

        let mut headers = HeaderMap::new();
        headers.insert(
            header::COOKIE,
            HeaderValue::from_str(&format!("{COOKIE}={token}")).unwrap(),
        );
        let authorized = workspace_info(State(server), headers).await;
        assert_eq!(authorized.status(), StatusCode::OK);
        let authorized_body = axum::body::to_bytes(authorized.into_body(), 4096)
            .await
            .unwrap();
        let authorized_json: serde_json::Value = serde_json::from_slice(&authorized_body).unwrap();
        assert_eq!(authorized_json["serverId"], identity);
    }

    #[tokio::test]
    async fn connected_daily_life_uses_two_authenticated_clients_and_rejects_stale_edits() {
        use axum::body::Body;
        use serde_json::{Value, json};
        let folder = tempfile::tempdir().unwrap();
        let server = Server {
            db: Database::protected(
                folder.path().to_path_buf(),
                crate::database_protection::KeySource::Server(Arc::new(
                    crate::protection::Secret::new("c".repeat(64)),
                )),
            ),
            origin: "http://127.0.0.1:8787".into(),
            host: "127.0.0.1:8787".into(),
            workspace_id: Uuid::new_v4().to_string(),
            secure: false,
            key: [b'a'; 64],
            access: Arc::new(Mutex::new(Access::default())),
        };
        async fn client(server: &Server) -> HeaderMap {
            let response = login(
                State(server.clone()),
                HeaderMap::new(),
                Json(Login {
                    key: "a".repeat(64),
                }),
            )
            .await;
            let mut headers = HeaderMap::new();
            headers.insert(
                header::COOKIE,
                HeaderValue::from_str(
                    response.headers()[header::SET_COOKIE]
                        .to_str()
                        .unwrap()
                        .split(';')
                        .next()
                        .unwrap(),
                )
                .unwrap(),
            );
            headers
        }
        async fn send(server: &Server, headers: HeaderMap, request: Value) -> Response {
            rpc(
                State(server.clone()),
                headers,
                Request::builder()
                    .method("POST")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(request.to_string()))
                    .unwrap(),
            )
            .await
        }
        async fn body(response: Response) -> Value {
            assert_eq!(response.status(), StatusCode::OK);
            serde_json::from_slice(
                &axum::body::to_bytes(response.into_body(), 2_000_000)
                    .await
                    .unwrap(),
            )
            .unwrap()
        }
        let one = client(&server).await;
        let two = client(&server).await;
        let query = json!({"command":"daily_data","args":{"domain":"rituals","selected":null}});
        assert_eq!(
            send(&server, HeaderMap::new(), query.clone())
                .await
                .status(),
            StatusCode::UNAUTHORIZED
        );
        let original = body(send(&server, two.clone(), query.clone()).await).await;
        let create = json!({"command":"daily_update","args":{"domain":"rituals","selected":null,"expectedRevision":original["revision"],"requestId":Uuid::new_v4().to_string(),"action":{"type":"saveHabit","id":null,"input":{"name":"Shared routine","description":"","category":"Reading","icon":"","color":"lavender","startsOn":"2020-01-01","endsOn":null,"weekdays":127,"restDays":0,"target":null,"unit":""}}}});
        let saved = body(send(&server, one.clone(), create).await).await;
        let observed = body(send(&server, two.clone(), query.clone()).await).await;
        assert_eq!(saved["habits"][0]["id"], observed["habits"][0]["id"]);
        let complete = json!({"command":"daily_update","args":{"domain":"rituals","selected":null,"expectedRevision":observed["revision"],"requestId":Uuid::new_v4().to_string(),"action":{"type":"logHabit","id":observed["habits"][0]["id"],"day":observed["today"],"status":"complete"}}});
        body(send(&server, one, complete.clone()).await).await;
        let replay = body(send(&server, two.clone(), complete.clone()).await).await;
        assert_eq!(replay["logs"].as_array().unwrap().len(), 1);
        let mut stale = complete;
        stale["args"]["requestId"] = Uuid::new_v4().to_string().into();
        assert_eq!(
            send(&server, two.clone(), stale).await.status(),
            StatusCode::UNPROCESSABLE_ENTITY
        );
        let refreshed = body(send(&server, two, query).await).await;
        assert_eq!(refreshed["logs"][0]["status"], "complete");
        assert!(!folder.path().join("pc-activity.sqlite3").exists());
    }

    #[tokio::test]
    async fn connected_dreamscape_media_is_authenticated_revisioned_and_shared() {
        use axum::body::Body;
        use base64::{Engine as _, engine::general_purpose::STANDARD};
        use serde_json::{Value, json};
        use std::io::Cursor;

        let folder = tempfile::tempdir().unwrap();
        let server = Server {
            db: Database::protected(
                folder.path().to_path_buf(),
                crate::database_protection::KeySource::Server(Arc::new(
                    crate::protection::Secret::new("f".repeat(64)),
                )),
            ),
            origin: "http://127.0.0.1:8787".into(),
            host: "127.0.0.1:8787".into(),
            workspace_id: Uuid::new_v4().to_string(),
            secure: false,
            key: [b'a'; 64],
            access: Arc::new(Mutex::new(Access::default())),
        };
        async fn client(server: &Server) -> HeaderMap {
            let response = login(
                State(server.clone()),
                HeaderMap::new(),
                Json(Login {
                    key: "a".repeat(64),
                }),
            )
            .await;
            let mut headers = HeaderMap::new();
            headers.insert(
                header::COOKIE,
                HeaderValue::from_str(
                    response.headers()[header::SET_COOKIE]
                        .to_str()
                        .unwrap()
                        .split(';')
                        .next()
                        .unwrap(),
                )
                .unwrap(),
            );
            headers
        }
        async fn send(server: &Server, headers: HeaderMap, request: Value) -> Response {
            rpc(
                State(server.clone()),
                headers,
                Request::builder()
                    .method("POST")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(request.to_string()))
                    .unwrap(),
            )
            .await
        }
        async fn body(response: Response) -> Value {
            assert_eq!(response.status(), StatusCode::OK);
            serde_json::from_slice(
                &axum::body::to_bytes(response.into_body(), 2_000_000)
                    .await
                    .unwrap(),
            )
            .unwrap()
        }

        let first = client(&server).await;
        let second = client(&server).await;
        let image = image::DynamicImage::new_rgba8(8, 5);
        let mut encoded_image = Cursor::new(Vec::new());
        image
            .write_to(&mut encoded_image, image::ImageFormat::Png)
            .unwrap();
        let image_bytes = encoded_image.into_inner();
        let payload = STANDARD.encode(&image_bytes);
        let board_id = Uuid::new_v4().to_string();
        let asset_id = Uuid::new_v4().to_string();
        let upload_id = Uuid::new_v4().to_string();
        let read = json!({"command":"connected_dreamscape_data","args":{}});
        let upload = json!({
            "command":"connected_dream_image_import",
            "args":{
                "boardId":board_id,
                "assetId":asset_id,
                "name":"synthetic.png",
                "payload":payload,
                "expectedRevision":"0".repeat(64),
                "requestId":upload_id
            }
        });
        for operation in [
            read.clone(),
            upload.clone(),
            json!({"command":"connected_dream_asset","args":{"id":asset_id}}),
        ] {
            assert_eq!(
                send(&server, HeaderMap::new(), operation).await.status(),
                StatusCode::UNAUTHORIZED
            );
        }

        let initial = body(send(&server, second.clone(), read.clone()).await).await;
        let created = body(
            send(
                &server,
                first.clone(),
                json!({
                    "command":"connected_dreamscape_update",
                    "args":{
                        "action":{
                            "type":"createBoard","id":board_id,
                            "title":"Synthetic shared board",
                            "description":"Private media route fixture","template":"blank"
                        },
                        "expectedRevision":initial["revision"],
                        "requestId":Uuid::new_v4().to_string()
                    }
                }),
            )
            .await,
        )
        .await;
        let stale = body(send(&server, second.clone(), read.clone()).await).await;
        let upload = json!({
            "command":"connected_dream_image_import",
            "args":{
                "boardId":board_id,
                "assetId":asset_id,
                "name":"synthetic.png",
                "payload":payload,
                "expectedRevision":created["data"]["revision"],
                "requestId":upload_id
            }
        });
        let saved = body(send(&server, first.clone(), upload.clone()).await).await;
        let replay = body(send(&server, first.clone(), upload).await).await;
        assert_eq!(saved["asset"]["id"], asset_id);
        assert_eq!(replay["asset"]["id"], asset_id);

        let current = body(send(&server, second.clone(), read.clone()).await).await;
        assert_eq!(current["boards"][0]["assets"][0]["id"], asset_id);
        let downloaded = body(
            send(
                &server,
                second.clone(),
                json!({"command":"connected_dream_asset","args":{"id":asset_id}}),
            )
            .await,
        )
        .await;
        assert_eq!(
            STANDARD.decode(downloaded.as_str().unwrap()).unwrap(),
            image_bytes
        );

        let stale_edit = send(
            &server,
            second.clone(),
            json!({
                "command":"connected_dreamscape_update",
                "args":{
                    "action":{
                        "type":"editBoard","id":board_id,
                        "title":"Stale overwrite","description":"must be rejected"
                    },
                    "expectedRevision":stale["revision"],
                    "requestId":Uuid::new_v4().to_string()
                }
            }),
        )
        .await;
        assert_eq!(stale_edit.status(), StatusCode::UNPROCESSABLE_ENTITY);
        let after_conflict = body(send(&server, second.clone(), read.clone()).await).await;
        assert_eq!(
            after_conflict["boards"][0]["title"],
            "Synthetic shared board"
        );

        // Verify the same authenticated API path used by Connected Windows for
        // Reading Shelf covers and Certificate Shelf attachments.
        let daily_read = json!({
            "command":"daily_data",
            "args":{"domain":"rituals","selected":null}
        });
        let daily_initial = body(send(&server, second.clone(), daily_read.clone()).await).await;
        let book = body(
            send(
                &server,
                first.clone(),
                json!({
                    "command":"daily_update",
                    "args":{
                        "domain":"rituals","selected":null,
                        "expectedRevision":daily_initial["revision"],
                        "requestId":Uuid::new_v4().to_string(),
                        "action":{"type":"saveBook","id":null,"input":{
                            "title":"Synthetic shared cover book","author":"","genre":"",
                            "totalPages":null,"currentPage":0,"status":"want",
                            "startsOn":null,"finishedOn":null,"notes":"","favorite":false,
                            "goalPages":null
                        }}
                    }
                }),
            )
            .await,
        )
        .await;
        let book_id = book["selected"].as_str().unwrap().to_owned();
        let cover_saved = body(
            send(
                &server,
                first.clone(),
                json!({
                    "command":"daily_update",
                    "args":{
                        "domain":"rituals","selected":null,
                        "expectedRevision":book["revision"],
                        "requestId":Uuid::new_v4().to_string(),
                        "action":{"type":"saveImage","kind":"book","id":book_id,
                            "name":"synthetic-cover.png","payload":payload}
                    }
                }),
            )
            .await,
        )
        .await;
        let cover_id = cover_saved["books"][0]["imageId"]
            .as_str()
            .unwrap()
            .to_owned();
        let cover_observed = body(send(&server, second.clone(), daily_read.clone()).await).await;
        assert_eq!(cover_observed["books"][0]["imageId"], cover_id);
        let cover_download = body(
            send(
                &server,
                second.clone(),
                json!({"command":"connected_ritual_image","args":{"id":cover_id}}),
            )
            .await,
        )
        .await;
        assert_eq!(
            STANDARD.decode(cover_download.as_str().unwrap()).unwrap(),
            image_bytes
        );
        assert_eq!(
            send(
                &server,
                HeaderMap::new(),
                json!({"command":"connected_ritual_image","args":{"id":cover_id}}),
            )
            .await
            .status(),
            StatusCode::UNAUTHORIZED
        );
        let hobby_upload = send(
            &server,
            first.clone(),
            json!({
                "command":"daily_update",
                "args":{
                    "domain":"rituals","selected":null,
                    "expectedRevision":cover_observed["revision"],
                    "requestId":Uuid::new_v4().to_string(),
                    "action":{"type":"saveImage","kind":"hobby","id":Uuid::new_v4().to_string(),
                        "name":"private-hobby.png","payload":payload}
                }
            }),
        )
        .await;
        assert_eq!(hobby_upload.status(), StatusCode::UNPROCESSABLE_ENTITY);
        let rejected_hobby = String::from_utf8(
            axum::body::to_bytes(hobby_upload.into_body(), 1_000_000)
                .await
                .unwrap()
                .to_vec(),
        )
        .unwrap();
        assert!(!rejected_hobby.contains(&payload));

        let academic_read = json!({"command":"academic_data","args":{}});
        let academic_initial =
            body(send(&server, second.clone(), academic_read.clone()).await).await;
        let skill = body(
            send(
                &server,
                first.clone(),
                json!({
                    "command":"academic_update",
                    "args":{
                        "expectedRevision":academic_initial["revision"],
                        "requestId":Uuid::new_v4().to_string(),
                        "action":{"type":"save","id":null,"record":{
                            "entity":"skill","input":{"title":"Synthetic skill",
                                "category":"Study","description":"","goal":"Learn",
                                "deadline":null,"weeklyMinutes":30,"archived":false}
                        }}
                    }
                }),
            )
            .await,
        )
        .await;
        let skill_id = skill["skills"][0]["id"].as_str().unwrap().to_owned();
        let academic_current =
            body(send(&server, second.clone(), academic_read.clone()).await).await;
        let certificate = body(
            send(
                &server,
                first.clone(),
                json!({
                    "command":"academic_update",
                    "args":{
                        "expectedRevision":academic_current["revision"],
                        "requestId":Uuid::new_v4().to_string(),
                        "action":{"type":"save","id":null,"record":{
                            "entity":"certificate","input":{"skillId":skill_id,
                                "title":"Synthetic certificate","issuer":"Synthetic",
                                "completedOn":"2026-01-01","verification":""}
                        }}
                    }
                }),
            )
            .await,
        )
        .await;
        let certificate_id = certificate["certificates"][0]["id"]
            .as_str()
            .unwrap()
            .to_owned();
        let certificate_action = json!({
            "type":"save","id":certificate_id,
            "record":{"entity":"certificate","input":{"skillId":skill_id,
                "title":"Synthetic certificate","issuer":"Synthetic",
                "completedOn":"2026-01-01","verification":""}}
        });
        let pdf = STANDARD.encode(b"%PDF-1.7\nSynthetic certificate");
        let certificate_request = Uuid::new_v4().to_string();
        let attachment_upload = json!({
            "command":"connected_learning_attachment_upload",
            "args":{"action":certificate_action,"name":"certificate.pdf","payload":pdf,
                "expectedRevision":certificate["revision"],"requestId":certificate_request}
        });
        let uploaded = body(send(&server, first.clone(), attachment_upload.clone()).await).await;
        let replayed = body(send(&server, second.clone(), attachment_upload).await).await;
        assert_eq!(uploaded["attachments"][0]["certificateId"], certificate_id);
        assert_eq!(replayed["attachments"].as_array().unwrap().len(), 1);
        let attachment = body(
            send(
                &server,
                second.clone(),
                json!({
                    "command":"connected_learning_attachment",
                    "args":{"id":certificate_id}
                }),
            )
            .await,
        )
        .await;
        assert_eq!(attachment["name"], "certificate.pdf");
        assert_eq!(
            STANDARD
                .decode(attachment["payload"].as_str().unwrap())
                .unwrap(),
            b"%PDF-1.7\nSynthetic certificate"
        );
        assert_eq!(
            send(
                &server,
                HeaderMap::new(),
                json!({
                    "command":"connected_learning_attachment",
                    "args":{"id":certificate_id}
                }),
            )
            .await
            .status(),
            StatusCode::UNAUTHORIZED
        );
        let missing_foreign_attachment = send(
            &server,
            second.clone(),
            json!({
                "command":"connected_learning_attachment",
                "args":{"id":Uuid::new_v4().to_string()}
            }),
        )
        .await;
        assert_eq!(
            missing_foreign_attachment.status(),
            StatusCode::UNPROCESSABLE_ENTITY
        );
        let malformed_payload = STANDARD.encode(b"SYNTHETIC-PRIVATE-PDF-PAYLOAD");
        let malformed_upload = send(
            &server,
            first,
            json!({
                "command":"connected_learning_attachment_upload",
                "args":{"action":certificate_action,"name":"certificate.pdf",
                    "payload":malformed_payload,"expectedRevision":uploaded["revision"],
                    "requestId":Uuid::new_v4().to_string()}
            }),
        )
        .await;
        assert_eq!(malformed_upload.status(), StatusCode::UNPROCESSABLE_ENTITY);
        let malformed_error = String::from_utf8(
            axum::body::to_bytes(malformed_upload.into_body(), 1_000_000)
                .await
                .unwrap()
                .to_vec(),
        )
        .unwrap();
        assert!(!malformed_error.contains(&malformed_payload));

        for bad_id in ["../outside.png", &Uuid::new_v4().to_string()] {
            assert_eq!(
                send(
                    &server,
                    second.clone(),
                    json!({"command":"connected_dream_asset","args":{"id":bad_id}}),
                )
                .await
                .status(),
                StatusCode::UNPROCESSABLE_ENTITY
            );
        }
        assert!(!folder.path().join("pc-activity.sqlite3").exists());
    }

    #[tokio::test]
    async fn connected_journey_reads_are_authoritative_and_rewards_are_unique() {
        use axum::body::Body;
        use serde_json::{Value, json};
        let folder = tempfile::tempdir().unwrap();
        let server = Server {
            db: Database::protected(
                folder.path().to_path_buf(),
                crate::database_protection::KeySource::Server(Arc::new(
                    crate::protection::Secret::new("d".repeat(64)),
                )),
            ),
            origin: "http://127.0.0.1:8787".into(),
            host: "127.0.0.1:8787".into(),
            workspace_id: Uuid::new_v4().to_string(),
            secure: false,
            key: [b'a'; 64],
            access: Arc::new(Mutex::new(Access::default())),
        };
        async fn client(server: &Server) -> HeaderMap {
            let response = login(
                State(server.clone()),
                HeaderMap::new(),
                Json(Login {
                    key: "a".repeat(64),
                }),
            )
            .await;
            let mut headers = HeaderMap::new();
            headers.insert(
                header::COOKIE,
                HeaderValue::from_str(
                    response.headers()[header::SET_COOKIE]
                        .to_str()
                        .unwrap()
                        .split(';')
                        .next()
                        .unwrap(),
                )
                .unwrap(),
            );
            headers
        }
        async fn send(server: &Server, headers: HeaderMap, request: Value) -> Response {
            rpc(
                State(server.clone()),
                headers,
                Request::builder()
                    .method("POST")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(request.to_string()))
                    .unwrap(),
            )
            .await
        }
        async fn body(response: Response) -> Value {
            assert_eq!(response.status(), StatusCode::OK);
            serde_json::from_slice(
                &axum::body::to_bytes(response.into_body(), 2_000_000)
                    .await
                    .unwrap(),
            )
            .unwrap()
        }

        let one = client(&server).await;
        let two = client(&server).await;
        let query = json!({
            "command":"journey_data",
            "args":{"query":{"period":"all","start":null,"end":null,"task":null,"course":null,"subject":null,"skill":null,"goal":null}}
        });
        assert_eq!(
            send(&server, HeaderMap::new(), query.clone())
                .await
                .status(),
            StatusCode::UNAUTHORIZED
        );

        let secret_id = Uuid::new_v4().to_string();
        server
            .db
            .run(|db| {
                db.execute(
                    "INSERT INTO comfort_journal(id,title,body,mood,source,created_at,updated_at) VALUES(?1,'Private synthetic entry','private journey sentinel','bright','journal',?2,?2)",
                    rusqlite::params![secret_id, crate::storage::now()?],
                )?;
                Ok(())
            })
            .unwrap();

        let tasks = body(
            send(
                &server,
                one.clone(),
                json!({"command":"tasks_data","args":{}}),
            )
            .await,
        )
        .await;
        let task_id = Uuid::new_v4().to_string();
        let create_request = Uuid::new_v4().to_string();
        let create = json!({
            "command":"tasks_update",
            "args":{
                "action":{"type":"save","id":task_id,"input":{"title":"Synthetic shared task","description":"","category":"study","priority":"normal","dueAt":null},"expectedUpdatedAt":null},
                "expectedRevision":tasks["revision"],
                "requestId":create_request
            }
        });
        let (first_create, replay_create) = tokio::join!(
            send(&server, one.clone(), create.clone()),
            send(&server, two.clone(), create)
        );
        let saved = body(first_create).await;
        assert_eq!(saved, body(replay_create).await);
        assert_eq!(saved["tasks"].as_array().unwrap().len(), 1);
        let task = saved["task"].clone();
        let _completed = body(
            send(
                &server,
                one.clone(),
                json!({
                    "command":"tasks_update",
                    "args":{
                        "action":{"type":"complete","id":task["id"],"completed":true,"expectedUpdatedAt":task["updatedAt"]},
                        "expectedRevision":saved["revision"],
                        "requestId":Uuid::new_v4().to_string()
                    }
                }),
            )
            .await,
        )
        .await;

        let now = crate::storage::now().unwrap();
        let session_id = Uuid::new_v4().to_string();
        let session = json!({
            "command":"session_complete",
            "args":{"record":{"kind":"focus","id":session_id,"durationMinutes":25,"startedAt":now-1_600_000,"completedAt":now-1000,"taskId":task["id"],"subjectId":null,"topicId":null,"skillId":null}}
        });
        body(send(&server, one, session.clone()).await).await;
        body(send(&server, two.clone(), session).await).await;

        let (first, second) = tokio::join!(
            send(&server, two.clone(), query.clone()),
            send(&server, two.clone(), query.clone())
        );
        let first = body(first).await;
        let second = body(second).await;
        for data in [&first, &second] {
            assert_eq!(data["totals"]["tasks"].as_f64(), Some(1.0));
            assert_eq!(data["totals"]["focusSessions"].as_f64(), Some(1.0));
            assert_eq!(data["totals"]["focusMinutes"].as_f64(), Some(25.0));
            assert_eq!(data["totals"]["activitySessions"].as_f64(), Some(1.0));
            assert_eq!(data["totals"]["activityMinutes"].as_f64(), Some(25.0));
            assert!(!data.to_string().contains("private journey sentinel"));
            assert!(!data.to_string().contains("Private synthetic entry"));
        }
        assert_eq!(first["achievements"], second["achievements"]);
        let awards = first["achievements"].as_array().unwrap();
        assert_eq!(
            awards
                .iter()
                .filter(|row| row["id"] == "first-task")
                .count(),
            1
        );
        assert_eq!(
            awards
                .iter()
                .filter(|row| row["id"] == "first-focus")
                .count(),
            1
        );
        let counts: (i64, i64, i64) = server
            .db
            .run(|db| {
                Ok((
                    db.query_row(
                        "SELECT count(*) FROM journey_achievements WHERE id='first-task'",
                        [],
                        |row| row.get(0),
                    )?,
                    db.query_row(
                        "SELECT count(*) FROM journey_achievements WHERE id='first-focus'",
                        [],
                        |row| row.get(0),
                    )?,
                    db.query_row(
                        "SELECT count(*) FROM focus_sessions WHERE id=?1",
                        [&session_id],
                        |row| row.get(0),
                    )?,
                ))
            })
            .unwrap();
        assert_eq!(counts, (1, 1, 1));
        assert!(!folder.path().join("pc-activity.sqlite3").exists());
    }

    #[tokio::test]
    async fn two_authenticated_academic_clients_observe_conflicts_and_replays() {
        use axum::body::Body;
        use serde_json::{Value, json};
        let folder = tempfile::tempdir().unwrap();
        let server = Server {
            db: Database::protected(
                folder.path().to_path_buf(),
                crate::database_protection::KeySource::Server(Arc::new(
                    crate::protection::Secret::new("b".repeat(64)),
                )),
            ),
            origin: "http://127.0.0.1:8787".into(),
            host: "127.0.0.1:8787".into(),
            workspace_id: Uuid::new_v4().to_string(),
            secure: false,
            key: [b'a'; 64],
            access: Arc::new(Mutex::new(Access::default())),
        };
        async fn client(server: &Server) -> HeaderMap {
            let response = login(
                State(server.clone()),
                HeaderMap::new(),
                Json(Login {
                    key: "a".repeat(64),
                }),
            )
            .await;
            let mut headers = HeaderMap::new();
            headers.insert(
                header::COOKIE,
                HeaderValue::from_str(
                    response.headers()[header::SET_COOKIE]
                        .to_str()
                        .unwrap()
                        .split(';')
                        .next()
                        .unwrap(),
                )
                .unwrap(),
            );
            headers
        }
        async fn send(server: &Server, headers: HeaderMap, request: Value) -> Response {
            rpc(
                State(server.clone()),
                headers,
                Request::builder()
                    .method("POST")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(request.to_string()))
                    .unwrap(),
            )
            .await
        }
        async fn body(response: Response) -> Value {
            assert_eq!(response.status(), StatusCode::OK);
            serde_json::from_slice(
                &axum::body::to_bytes(response.into_body(), 2_000_000)
                    .await
                    .unwrap(),
            )
            .unwrap()
        }
        let one = client(&server).await;
        let two = client(&server).await;
        let read = json!({"command":"academic_data","args":{}});
        assert_eq!(
            send(&server, HeaderMap::new(), read.clone()).await.status(),
            StatusCode::UNAUTHORIZED
        );
        let original = body(send(&server, two.clone(), read.clone()).await).await;
        let write = json!({"command":"academic_update","args":{"expectedRevision":original["revision"],"requestId":Uuid::new_v4().to_string(),"action":{"type":"save","id":null,"record":{"entity":"skill","input":{"title":"Synthetic skill","category":"Study","description":"","goal":"Learn","deadline":null,"weeklyMinutes":30,"archived":false}}}}});
        let saved = body(send(&server, one, write.clone()).await).await;
        assert_eq!(saved["skills"].as_array().unwrap().len(), 1);
        let observed = body(send(&server, two.clone(), read).await).await;
        assert_eq!(observed["skills"][0]["id"], saved["skills"][0]["id"]);
        let replay = body(send(&server, two.clone(), write.clone()).await).await;
        assert_eq!(replay["skills"].as_array().unwrap().len(), 1);
        let mut stale = write;
        stale["args"]["requestId"] = Uuid::new_v4().to_string().into();
        assert_eq!(
            send(&server, two, stale).await.status(),
            StatusCode::UNPROCESSABLE_ENTITY
        );
        assert!(!folder.path().join("pc-activity.sqlite3").exists());
    }

    #[tokio::test]
    async fn workspace_protects_ritual_and_plan_data_and_deduplicates_retries() {
        use axum::body::Body;
        use serde_json::{Value, json};
        let folder = std::env::temp_dir().join(format!("ta-da-ritual-api-{}", Uuid::new_v4()));
        let server = Server {
            db: Database::new(folder.clone()),
            origin: "http://127.0.0.1:8787".into(),
            host: "127.0.0.1:8787".into(),
            workspace_id: Uuid::new_v4().to_string(),
            secure: false,
            key: [b'a'; 64],
            access: Arc::new(Mutex::new(Access::default())),
        };
        async fn send(server: &Server, headers: HeaderMap, command: &str, args: Value) -> Response {
            let req = Request::builder()
                .method("POST")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    json!({"command":command,"args":args}).to_string(),
                ))
                .unwrap();
            rpc(State(server.clone()), headers, req).await
        }
        async fn value(res: Response) -> Value {
            assert_eq!(res.status(), StatusCode::OK);
            serde_json::from_slice(
                &axum::body::to_bytes(res.into_body(), 1_000_000)
                    .await
                    .unwrap(),
            )
            .unwrap()
        }
        for command in [
            "update_rituals",
            "ritual_image",
            "update_planner",
            "journey_data",
            "journey_private",
            "activity_status",
            "activity_report",
        ] {
            assert_eq!(
                send(&server, HeaderMap::new(), command, json!({}))
                    .await
                    .status(),
                StatusCode::UNAUTHORIZED
            );
        }
        let signed = login(
            State(server.clone()),
            HeaderMap::new(),
            Json(Login {
                key: "a".repeat(64),
            }),
        )
        .await;
        let cookie = signed.headers()[header::SET_COOKIE]
            .to_str()
            .unwrap()
            .split(';')
            .next()
            .unwrap();
        let mut headers = HeaderMap::new();
        headers.insert(header::COOKIE, HeaderValue::from_str(cookie).unwrap());
        for (command, args) in [
            (
                "activity_status",
                json!({"action":{"type":"enable","confirmed":true}}),
            ),
            ("activity_report", json!({"query": {}})),
        ] {
            assert_eq!(
                send(&server, headers.clone(), command, args).await.status(),
                StatusCode::BAD_REQUEST
            );
        }
        let prepared = value(
            send(
                &server,
                headers.clone(),
                "legacy_daily_data",
                json!({"domain":"rituals","selected":null}),
            )
            .await,
        )
        .await;
        let habit_request = Uuid::new_v4().to_string();
        let created_habit = value(
            send(
                &server,
                headers.clone(),
                "legacy_daily_update",
                json!({
                    "domain":"rituals",
                    "selected":null,
                    "action":{"type":"saveHabit","id":null,"input":{"name":"Read","description":"","category":"Reading","icon":"","color":"lavender","startsOn":"2020-01-01","weekdays":127,"restDays":0,"target":null,"unit":""}},
                    "expectedRevision":prepared["revision"],
                    "requestId":habit_request
                }),
            )
            .await,
        )
        .await;
        let refreshed = value(
            send(
                &server,
                headers.clone(),
                "legacy_daily_data",
                json!({"domain":"rituals","selected":null}),
            )
            .await,
        )
        .await;
        let complete = json!({
            "domain":"rituals",
            "selected":null,
            "action":{"type":"logHabit","id":created_habit["habits"][0]["id"],"day":created_habit["today"],"status":"complete","amount":null,"movedTo":null,"meditationId":null},
            "expectedRevision":refreshed["revision"],
            "requestId":Uuid::new_v4().to_string()
        });
        let (first, second) = tokio::join!(
            send(
                &server,
                headers.clone(),
                "legacy_daily_update",
                complete.clone()
            ),
            send(&server, headers.clone(), "legacy_daily_update", complete)
        );
        assert_eq!(value(first).await["logs"].as_array().unwrap().len(), 1);
        assert_eq!(value(second).await["logs"].as_array().unwrap().len(), 1);
        let today = prepared["today"].as_str().unwrap();
        let planner = value(
            send(
                &server,
                headers.clone(),
                "legacy_daily_data",
                json!({"domain":"planner","selected":null}),
            )
            .await,
        )
        .await;
        let created = value(
            send(
                &server,
                headers.clone(),
                "legacy_daily_update",
                json!({
                    "domain":"planner",
                    "selected":null,
                    "action":{"type":"savePlan","id":null,"template":"coding","input":{"title":"A test plan","description":"","startsOn":today,"endsOn":today,"color":"lavender","cover":"moon","rewards":true}},
                    "expectedRevision":planner["revision"],
                    "requestId":Uuid::new_v4().to_string()
                }),
            )
            .await,
        )
        .await;
        let id = created["detail"]["id"].as_str().unwrap();
        let goal = &created["detail"]["goals"][0]["id"];
        let entry_request = Uuid::new_v4().to_string();
        let entry = json!({
            "domain":"planner",
            "selected":id,
            "action":{"type":"saveProgress","id":Uuid::new_v4().to_string(),"goalId":goal,"day":today,"amount":2,"notes":""},
            "expectedRevision":created["revision"],
            "requestId":entry_request
        });
        let (first, second) = tokio::join!(
            send(
                &server,
                headers.clone(),
                "legacy_daily_update",
                entry.clone()
            ),
            send(&server, headers.clone(), "legacy_daily_update", entry)
        );
        assert_eq!(
            value(first).await["detail"]["progress"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
        assert_eq!(
            value(second).await["detail"]["progress"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
        let after_progress = value(
            send(
                &server,
                headers.clone(),
                "legacy_daily_data",
                json!({"domain":"planner","selected":id}),
            )
            .await,
        )
        .await;
        let private = value(
            send(
                &server,
                headers.clone(),
                "legacy_daily_update",
                json!({
                    "domain":"planner",
                    "selected":id,
                    "action":{"type":"saveReflection","planId":id,"day":today,"period":"day","body":"A private entry"},
                    "expectedRevision":after_progress["revision"],
                    "requestId":Uuid::new_v4().to_string()
                }),
            )
            .await,
        )
        .await;
        assert_eq!(
            private["detail"]["reflections"][0]["body"],
            "A private entry"
        );
        assert!(
            value(
                send(
                    &server,
                    headers.clone(),
                    "legacy_daily_data",
                    json!({"domain":"planner","selected":null})
                )
                .await
            )
            .await["detail"]
                .is_null()
        );
        let guest = send(
            &server,
            HeaderMap::new(),
            "legacy_daily_data",
            json!({"domain":"planner","selected":id}),
        )
        .await;
        assert_eq!(guest.status(), StatusCode::UNAUTHORIZED);
        assert_eq!(
            send(
                &server,
                headers,
                "update_planner",
                json!({"selected":id,"action":{"type":"setStatus","id":id,"status":"paused"}}),
            )
            .await
            .status(),
            StatusCode::UNPROCESSABLE_ENTITY
        );
        assert!(
            !String::from_utf8_lossy(
                &axum::body::to_bytes(guest.into_body(), 1_000_000)
                    .await
                    .unwrap()
            )
            .contains("A private entry")
        );
        drop(server);
        let reopened = Database::new(folder.clone());
        assert_eq!(
            reopened
                .run(|db| Ok(db
                    .query_row("SELECT count(*) FROM ritual_habit_logs", [], |r| r
                        .get::<_, u32>(0))?))
                .unwrap(),
            1
        );
        drop(reopened);
        assert!(!folder.join("pc-activity.sqlite3").exists());
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[tokio::test]
    async fn connected_sessions_and_reminders_are_authenticated_revisioned_and_idempotent() {
        use axum::body::Body;
        use serde_json::{Value, json};
        let folder = tempfile::tempdir().unwrap();
        let server = Server {
            db: Database::protected(
                folder.path().to_path_buf(),
                crate::database_protection::KeySource::Server(Arc::new(
                    crate::protection::Secret::new("e".repeat(64)),
                )),
            ),
            origin: "http://127.0.0.1:8787".into(),
            host: "127.0.0.1:8787".into(),
            workspace_id: Uuid::new_v4().to_string(),
            secure: false,
            key: [b'a'; 64],
            access: Arc::new(Mutex::new(Access::default())),
        };
        async fn login_client(server: &Server) -> HeaderMap {
            let response = login(
                State(server.clone()),
                HeaderMap::new(),
                Json(Login {
                    key: "a".repeat(64),
                }),
            )
            .await;
            let cookie = response.headers()[header::SET_COOKIE]
                .to_str()
                .unwrap()
                .split(';')
                .next()
                .unwrap();
            let mut headers = HeaderMap::new();
            headers.insert(header::COOKIE, HeaderValue::from_str(cookie).unwrap());
            headers
        }
        async fn send(server: &Server, headers: HeaderMap, command: &str, args: Value) -> Response {
            let request = Request::builder()
                .method("POST")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    json!({"command":command,"args":args}).to_string(),
                ))
                .unwrap();
            rpc(State(server.clone()), headers, request).await
        }
        async fn value(response: Response) -> Value {
            assert_eq!(response.status(), StatusCode::OK);
            serde_json::from_slice(
                &axum::body::to_bytes(response.into_body(), 2_000_000)
                    .await
                    .unwrap(),
            )
            .unwrap()
        }
        let a = login_client(&server).await;
        let b = login_client(&server).await;
        assert_eq!(
            send(
                &server,
                HeaderMap::new(),
                "session_data",
                json!({"kind":"focus","days":[1,2,3,4,5,6,7,8],"historyPage":0})
            )
            .await
            .status(),
            StatusCode::UNAUTHORIZED
        );
        let started = crate::storage::now().unwrap() - 120_000;
        let completed = started + 60_000;
        let mut record = json!({"kind":"focus","id":Uuid::new_v4().to_string(),"durationMinutes":1,"startedAt":started,"completedAt":completed,"taskId":null,"subjectId":null,"topicId":null,"skillId":null});
        let body = record.clone();
        let first = value(
            send(
                &server,
                a.clone(),
                "session_complete",
                json!({"record":record.clone()}),
            )
            .await,
        )
        .await;
        let replay = value(
            send(
                &server,
                b.clone(),
                "session_complete",
                json!({"record":body}),
            )
            .await,
        )
        .await;
        assert_eq!(first, replay);
        assert_eq!(first["confirmed"], true);
        let focus = value(
            send(
                &server,
                b.clone(),
                "session_data",
                json!({"kind":"focus","days":[1,2,3,4,5,6,7,8],"historyPage":0}),
            )
            .await,
        )
        .await;
        assert_eq!(focus["stars"], 1);
        assert_eq!(focus["history"].as_array().unwrap().len(), 1);
        record["kind"] = "meditation".into();
        record["id"] = Uuid::new_v4().to_string().into();
        record["taskId"] = Value::Null;
        record["subjectId"] = Value::Null;
        record["topicId"] = Value::Null;
        record["skillId"] = Value::Null;
        let meditation_id = record["id"].clone();
        let meditation = value(
            send(
                &server,
                a.clone(),
                "session_complete",
                json!({"record":record.clone()}),
            )
            .await,
        )
        .await;
        assert_eq!(meditation["confirmed"], true);
        let history = value(
            send(
                &server,
                b.clone(),
                "session_data",
                json!({"kind":"meditation","days":[1,2,3,4,5,6,7,8],"historyPage":0}),
            )
            .await,
        )
        .await;
        assert_eq!(history["sessions"].as_array().unwrap().len(), 1);
        assert!(history["sessions"][0].get("moodBefore").is_none());
        assert!(history["sessions"][0].get("moodAfter").is_none());
        let mut private = history["sessions"][0].clone();
        private["moodBefore"] = "low".into();
        assert_eq!(
            send(
                &server,
                a.clone(),
                "session_complete",
                json!({"record":private})
            )
            .await
            .status(),
            StatusCode::BAD_REQUEST
        );
        let initial =
            value(send(&server, b.clone(), "shared_reminders_data", json!({})).await).await;
        assert!(initial["meditationReminder"].is_object());
        let action = json!({"type":"save","id":null,"input":{"title":"Synthetic daily read","description":"","kind":"reading","repeat":"daily","weekdays":0,"localDate":"2099-01-01","localMinute":600}});
        let revision = initial["revision"].as_str().unwrap().to_owned();
        let request = Uuid::new_v4().to_string();
        let saved = value(
            send(
                &server,
                a.clone(),
                "shared_reminders_update",
                json!({"action":action,"expectedRevision":revision,"requestId":request}),
            )
            .await,
        )
        .await;
        let observed =
            value(send(&server, b.clone(), "shared_reminders_data", json!({})).await).await;
        assert_eq!(saved["reminders"], observed["reminders"]);
        assert_eq!(observed["reminders"].as_array().unwrap().len(), 1);
        let stale=send(&server,b.clone(),"shared_reminders_update",json!({"action":{"type":"delete","id":observed["reminders"][0]["id"]},"expectedRevision":revision,"requestId":Uuid::new_v4().to_string()})).await;
        assert_eq!(stale.status(), StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(
            send(
                &server,
                b.clone(),
                "update_reminders",
                json!({"action":{"type":"delete","id":observed["reminders"][0]["id"]}})
            )
            .await
            .status(),
            StatusCode::UNPROCESSABLE_ENTITY
        );
        assert_eq!(
            send(
                &server,
                a,
                "update_meditation",
                json!({"action":{"type":"reminder","enabled":false,"minute":600}})
            )
            .await
            .status(),
            StatusCode::UNPROCESSABLE_ENTITY
        );
        drop(server);
        drop(folder);
        assert_eq!(
            Uuid::parse_str(meditation_id.as_str().unwrap())
                .unwrap()
                .to_string(),
            meditation_id.as_str().unwrap()
        );
    }
}
