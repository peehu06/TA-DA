use axum::{
    Json, Router,
    body::{Body, Bytes},
    extract::{DefaultBodyLimit, Path, Query, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, patch, post},
};
use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    path::{Path as FsPath, PathBuf},
    sync::{Arc, Mutex, MutexGuard},
    time::{SystemTime, UNIX_EPOCH},
};
use uuid::Uuid;

const MIGRATION: &str = include_str!("../migrations/001_multi_user_task_foundation.sql");
const SESSION_COOKIE: &str = "tada_stage11e2_session";
#[cfg(debug_assertions)]
const SESSION_LIFETIME_MS: i64 = 30 * 60 * 1000;
const MAX_MEDIA_BYTES: usize = 1024 * 1024;
const USER_A_ID: &str = "11111111-1111-4111-8111-111111111111";
const USER_B_ID: &str = "22222222-2222-4222-8222-222222222222";
const WORKSPACE_A_ID: &str = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const WORKSPACE_B_ID: &str = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

#[derive(Clone)]
pub struct AppState {
    connection: Arc<Mutex<Connection>>,
}

impl AppState {
    pub fn open_synthetic(directory: &FsPath) -> Result<Self, Box<dyn std::error::Error>> {
        validate_synthetic_directory(directory)?;
        let directory = canonical_synthetic_directory()?;
        std::fs::create_dir_all(&directory)?;
        let resolved_directory = std::fs::canonicalize(&directory)?;
        if resolved_directory != directory {
            return Err(
                "Synthetic data directory resolved outside its dedicated target path.".into(),
            );
        }
        let marker = directory.join("STAGE11E2-SYNTHETIC-DATA.txt");
        reject_linked_path(&marker)?;
        if marker.exists() {
            let value = std::fs::read_to_string(&marker)?;
            if value
                != "TA-DA Stage 11E.2 synthetic-only data. Do not place personal records here.\n"
            {
                return Err(
                    "Synthetic data marker did not match; refusing to open this directory.".into(),
                );
            }
        } else {
            let existing = std::fs::read_dir(&directory)?.next().is_some();
            if existing {
                return Err(
                    "Directory is not an empty Stage 11E.2 synthetic data directory.".into(),
                );
            }
            std::fs::write(
                &marker,
                "TA-DA Stage 11E.2 synthetic-only data. Do not place personal records here.\n",
            )?;
        }
        for entry in std::fs::read_dir(&directory)? {
            let entry = entry?;
            reject_linked_path(&entry.path())?;
            let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
            if !matches!(
                name.as_str(),
                "stage11e2-synthetic-data.txt"
                    | "stage11e2-synthetic.sqlite3"
                    | "stage11e2-synthetic.sqlite3-shm"
                    | "stage11e2-synthetic.sqlite3-wal"
                    | "stage11e2-synthetic.sqlite3-journal"
            ) {
                return Err("Unexpected files in the isolated synthetic data directory.".into());
            }
        }
        let db_path = directory.join("stage11e2-synthetic.sqlite3");
        let mut connection = Connection::open(db_path)?;
        connection.execute_batch("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;")?;
        migrate(&mut connection)?;
        seed_synthetic_users(&mut connection)?;
        Ok(Self {
            connection: Arc::new(Mutex::new(connection)),
        })
    }

    #[cfg(test)]
    fn in_memory() -> Self {
        let mut connection = Connection::open_in_memory().expect("in-memory SQLite opens");
        connection
            .execute_batch("PRAGMA foreign_keys = ON;")
            .expect("foreign keys enabled");
        migrate(&mut connection).expect("prototype migration applies");
        seed_synthetic_users(&mut connection).expect("synthetic users seed");
        Self {
            connection: Arc::new(Mutex::new(connection)),
        }
    }

    fn lock(&self) -> Result<MutexGuard<'_, Connection>, ApiError> {
        self.connection.lock().map_err(|_| ApiError::internal())
    }
}

pub fn default_data_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("..")
        .join("target")
        .join("stage11e2-synthetic-data")
}

fn validate_synthetic_directory(path: &FsPath) -> Result<(), Box<dyn std::error::Error>> {
    if path.file_name().and_then(|name| name.to_str()) != Some("stage11e2-synthetic-data") {
        return Err("Data directory must end in stage11e2-synthetic-data.".into());
    }
    let normalized = path.to_string_lossy().to_ascii_lowercase();
    let expected = default_data_dir().to_string_lossy().to_ascii_lowercase();
    if normalized != expected {
        return Err("Data directory must be the isolated repository target directory.".into());
    }
    for forbidden in [
        "com.prachi.tada",
        "tada-sync-data",
        "publication",
        "release",
    ] {
        if normalized.contains(forbidden) {
            return Err(
                "Refusing a live workspace, shared server, release, or publication path.".into(),
            );
        }
    }
    Ok(())
}

fn canonical_synthetic_directory() -> Result<PathBuf, Box<dyn std::error::Error>> {
    let repo_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("..");
    let canonical_repo = std::fs::canonicalize(&repo_root)?;
    let target_path = canonical_repo.join("target");
    std::fs::create_dir_all(&target_path)?;
    let target_root = std::fs::canonicalize(&target_path)?;
    if !target_root.starts_with(&canonical_repo) {
        return Err("Prototype target path resolves outside the repository.".into());
    }
    let directory = target_root.join("stage11e2-synthetic-data");
    reject_linked_path(&directory)?;
    Ok(directory)
}

fn reject_linked_path(path: &FsPath) -> Result<(), Box<dyn std::error::Error>> {
    let metadata = match std::fs::symlink_metadata(path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error.into()),
    };
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
        if metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
            return Err("Refusing a linked synthetic data path.".into());
        }
    }
    if metadata.file_type().is_symlink() {
        return Err("Refusing a linked synthetic data path.".into());
    }
    Ok(())
}

fn migrate(connection: &mut Connection) -> Result<(), rusqlite::Error> {
    connection.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            sha256 TEXT NOT NULL CHECK(length(sha256) = 64),
            applied_at INTEGER NOT NULL
        );",
    )?;
    let checksum = sha256_hex(MIGRATION.as_bytes());
    let applied: Option<(String, String)> = connection
        .query_row(
            "SELECT name, sha256 FROM schema_migrations WHERE version = 1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    match applied {
        Some((name, existing))
            if name == "001_multi_user_task_foundation" && existing == checksum =>
        {
            Ok(())
        }
        Some(_) => Err(rusqlite::Error::InvalidQuery),
        None => {
            let tx = connection.transaction()?;
            tx.execute_batch(MIGRATION)?;
            tx.execute(
                "INSERT INTO schema_migrations(version, name, sha256, applied_at) VALUES (1, ?1, ?2, ?3)",
                params!["001_multi_user_task_foundation", checksum, now_ms()],
            )?;
            tx.commit()
        }
    }
}

fn seed_synthetic_users(connection: &mut Connection) -> Result<(), rusqlite::Error> {
    let tx = connection.transaction()?;
    let now = now_ms();
    for (user_id, identity, display_name, workspace_id, workspace_name) in [
        (
            USER_A_ID,
            "synthetic-a",
            "Nova A",
            WORKSPACE_A_ID,
            "Nova A Workspace",
        ),
        (
            USER_B_ID,
            "synthetic-b",
            "Sol B",
            WORKSPACE_B_ID,
            "Sol B Workspace",
        ),
    ] {
        tx.execute(
            "INSERT OR IGNORE INTO users(id, synthetic_identity, created_at) VALUES (?1, ?2, ?3)",
            params![user_id, identity, now],
        )?;
        tx.execute(
            "INSERT OR IGNORE INTO user_profiles(user_id, display_name, created_at, updated_at) VALUES (?1, ?2, ?3, ?3)",
            params![user_id, display_name, now],
        )?;
        tx.execute(
            "INSERT OR IGNORE INTO workspaces(id, name, owner_user_id, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)",
            params![workspace_id, workspace_name, user_id, now],
        )?;
        tx.execute(
            "INSERT OR IGNORE INTO workspace_memberships(workspace_id, user_id, role, status, created_at) VALUES (?1, ?2, 'owner', 'active', ?3)",
            params![workspace_id, user_id, now],
        )?;
    }
    tx.commit()
}

#[derive(Debug)]
struct ApiError {
    status: StatusCode,
    code: &'static str,
    message: &'static str,
    details: Option<Value>,
}

impl ApiError {
    fn new(status: StatusCode, code: &'static str, message: &'static str) -> Self {
        Self {
            status,
            code,
            message,
            details: None,
        }
    }
    fn bad_request() -> Self {
        Self::new(
            StatusCode::BAD_REQUEST,
            "invalid_request",
            "The request is invalid.",
        )
    }
    fn unauthorized() -> Self {
        Self::new(
            StatusCode::UNAUTHORIZED,
            "authentication_required",
            "Sign in to a synthetic account.",
        )
    }
    fn forbidden() -> Self {
        Self::new(
            StatusCode::FORBIDDEN,
            "workspace_forbidden",
            "This operation is not allowed in the active workspace.",
        )
    }
    fn not_found() -> Self {
        Self::new(
            StatusCode::NOT_FOUND,
            "not_found",
            "The requested record was not found.",
        )
    }
    fn conflict() -> Self {
        Self::new(
            StatusCode::CONFLICT,
            "operation_conflict",
            "The operation conflicts with the current record state.",
        )
    }
    fn internal() -> Self {
        Self::new(
            StatusCode::INTERNAL_SERVER_ERROR,
            "internal_error",
            "The local prototype could not complete the request.",
        )
    }
    fn with_details(mut self, details: Value) -> Self {
        self.details = Some(details);
        self
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let mut body = json!({ "error": self.code, "message": self.message });
        if let (Some(details), Some(object)) = (self.details, body.as_object_mut()) {
            if let Some(details) = details.as_object() {
                for (key, value) in details {
                    object.insert(key.clone(), value.clone());
                }
            }
        }
        (self.status, Json(body)).into_response()
    }
}

fn db<T>(result: Result<T, rusqlite::Error>) -> Result<T, ApiError> {
    result.map_err(|_| ApiError::internal())
}

#[derive(Clone)]
struct Principal {
    user_id: String,
}

#[derive(Clone)]
struct WorkspaceContext {
    id: String,
    name: String,
    role: String,
}

fn authorize(
    connection: &Connection,
    principal: &Principal,
    write: bool,
) -> Result<WorkspaceContext, ApiError> {
    let context = connection
        .query_row(
            "SELECT w.id, w.name, wm.role
             FROM workspace_memberships wm JOIN workspaces w ON w.id = wm.workspace_id
             WHERE wm.user_id = ?1 AND wm.status = 'active'
               AND (wm.role <> 'owner' OR w.owner_user_id = wm.user_id)
             ORDER BY CASE wm.role WHEN 'owner' THEN 0 WHEN 'editor' THEN 1 ELSE 2 END, w.created_at
             LIMIT 1",
            [&principal.user_id],
            |row| {
                Ok(WorkspaceContext {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    role: row.get(2)?,
                })
            },
        )
        .optional()
        .map_err(|_| ApiError::internal())?
        .ok_or_else(ApiError::forbidden)?;
    if write && context.role == "viewer" {
        return Err(ApiError::forbidden());
    }
    Ok(context)
}

fn cookie_token(headers: &HeaderMap) -> Option<String> {
    headers
        .get(header::COOKIE)?
        .to_str()
        .ok()?
        .split(';')
        .find_map(|part| {
            let (name, value) = part.trim().split_once('=')?;
            (name == SESSION_COOKIE && !value.is_empty()).then(|| value.to_owned())
        })
}

fn token_hash(token: &str) -> String {
    sha256_hex(token.as_bytes())
}

fn principal(state: &AppState, headers: &HeaderMap) -> Result<Principal, ApiError> {
    let token = cookie_token(headers).ok_or_else(ApiError::unauthorized)?;
    let connection = state.lock()?;
    let user_id = connection
        .query_row(
            "SELECT user_id FROM sessions WHERE token_hash = ?1 AND revoked_at IS NULL AND expires_at > ?2",
            params![token_hash(&token), now_ms()],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(|_| ApiError::internal())?
        .ok_or_else(ApiError::unauthorized)?;
    Ok(Principal { user_id })
}

#[cfg(debug_assertions)]
fn set_cookie(response: &mut Response, token: &str) -> Result<(), ApiError> {
    let value = format!(
        "{SESSION_COOKIE}={token}; Path=/; Max-Age={}; HttpOnly; SameSite=Strict",
        SESSION_LIFETIME_MS / 1000
    );
    response.headers_mut().insert(
        header::SET_COOKIE,
        HeaderValue::from_str(&value).map_err(|_| ApiError::internal())?,
    );
    Ok(())
}

async fn no_store(request: axum::extract::Request, next: Next) -> Response {
    let mut response = next.run(request).await;
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

async fn local_only(request: axum::extract::Request, next: Next) -> Response {
    let host_allowed = request
        .headers()
        .get(header::HOST)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|host| matches!(host, "127.0.0.1:4192" | "127.0.0.1:4193"));
    if !host_allowed {
        return ApiError::new(
            StatusCode::MISDIRECTED_REQUEST,
            "invalid_host",
            "This prototype accepts loopback hosts only.",
        )
        .into_response();
    }
    let mutating = matches!(
        *request.method(),
        axum::http::Method::POST
            | axum::http::Method::PUT
            | axum::http::Method::PATCH
            | axum::http::Method::DELETE
    );
    if mutating {
        if let Some(origin) = request
            .headers()
            .get(header::ORIGIN)
            .and_then(|value| value.to_str().ok())
        {
            if !matches!(origin, "http://127.0.0.1:4192" | "http://127.0.0.1:4193") {
                return ApiError::new(
                    StatusCode::FORBIDDEN,
                    "invalid_origin",
                    "Cross-origin mutation is disabled in this prototype.",
                )
                .into_response();
            }
        }
    }
    next.run(request).await
}

pub fn router(state: AppState) -> Router {
    let router = Router::new()
        .route("/api/health", get(health))
        .route("/api/session", get(read_session).delete(sign_out))
        .route("/api/workspaces", get(list_workspaces))
        .route(
            "/api/categories",
            get(list_categories).post(create_category),
        )
        .route("/api/tasks", get(list_tasks).post(create_task))
        .route(
            "/api/tasks/{task_id}",
            get(read_task).patch(update_task).delete(delete_task),
        )
        .route("/api/tasks/{task_id}/complete", post(complete_task))
        .route(
            "/api/tasks/{task_id}/subtasks",
            get(list_subtasks).post(create_subtask),
        )
        .route(
            "/api/subtasks/{subtask_id}",
            patch(update_subtask).delete(delete_subtask),
        )
        .route("/api/sync", get(sync_changes))
        .route("/api/media", post(upload_media))
        .route(
            "/api/media/{media_id}",
            get(read_media).delete(delete_media),
        );
    #[cfg(debug_assertions)]
    let router = router.route("/api/dev/session", post(synthetic_sign_in));
    router
        .layer(DefaultBodyLimit::max(MAX_MEDIA_BYTES))
        .layer(middleware::from_fn(no_store))
        .layer(middleware::from_fn(local_only))
        .with_state(state)
}

async fn health() -> Json<Value> {
    Json(json!({ "ok": true, "prototype": "stage-11e2" }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[cfg(debug_assertions)]
struct SyntheticSignIn {
    identity: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SessionView {
    signed_in: bool,
    identity: String,
    display_name: String,
    workspace_id: String,
    workspace_name: String,
    role: String,
}

#[cfg(debug_assertions)]
async fn synthetic_sign_in(
    State(state): State<AppState>,
    Json(input): Json<SyntheticSignIn>,
) -> Result<Response, ApiError> {
    let identity = match input.identity.as_str() {
        "synthetic-a" | "synthetic-b" => input.identity,
        _ => return Err(ApiError::unauthorized()),
    };
    let connection = state.lock()?;
    let user: Option<(String, String)> = connection.query_row(
        "SELECT u.id, p.display_name FROM users u JOIN user_profiles p ON p.user_id = u.id WHERE u.synthetic_identity = ?1",
        [&identity], |row| Ok((row.get(0)?, row.get(1)?)),
    ).optional().map_err(|_| ApiError::internal())?;
    let (user_id, display_name) = user.ok_or_else(ApiError::unauthorized)?;
    let context = authorize(
        &connection,
        &Principal {
            user_id: user_id.clone(),
        },
        false,
    )?;
    let token = Uuid::new_v4().simple().to_string();
    let now = now_ms();
    db(connection.execute(
        "INSERT INTO sessions(token_hash, user_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)",
        params![token_hash(&token), user_id, now, now + SESSION_LIFETIME_MS],
    ))?;
    let mut response = Json(SessionView {
        signed_in: true,
        identity,
        display_name,
        workspace_id: context.id,
        workspace_name: context.name,
        role: context.role,
    })
    .into_response();
    set_cookie(&mut response, &token)?;
    Ok(response)
}

async fn read_session(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<SessionView>, ApiError> {
    let principal = principal(&state, &headers)?;
    let connection = state.lock()?;
    let (identity, display_name): (String, String) = db(connection.query_row(
        "SELECT u.synthetic_identity, p.display_name FROM users u JOIN user_profiles p ON p.user_id = u.id WHERE u.id = ?1",
        [&principal.user_id], |row| Ok((row.get(0)?, row.get(1)?)),
    ))?;
    let context = authorize(&connection, &principal, false)?;
    Ok(Json(SessionView {
        signed_in: true,
        identity,
        display_name,
        workspace_id: context.id,
        workspace_name: context.name,
        role: context.role,
    }))
}

async fn sign_out(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Some(token) = cookie_token(&headers) {
        if let Ok(connection) = state.lock() {
            let _ = connection.execute(
                "UPDATE sessions SET revoked_at = ?1 WHERE token_hash = ?2 AND revoked_at IS NULL",
                params![now_ms(), token_hash(&token)],
            );
        }
    }
    let mut response = StatusCode::NO_CONTENT.into_response();
    if let Ok(value) = HeaderValue::from_str(&format!(
        "{SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict"
    )) {
        response.headers_mut().insert(header::SET_COOKIE, value);
    }
    response
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WorkspaceView {
    id: String,
    name: String,
    role: String,
}

async fn list_workspaces(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<WorkspaceView>>, ApiError> {
    let principal = principal(&state, &headers)?;
    let connection = state.lock()?;
    let mut statement = db(connection.prepare(
        "SELECT w.id, w.name, wm.role FROM workspace_memberships wm JOIN workspaces w ON w.id = wm.workspace_id WHERE wm.user_id = ?1 AND wm.status = 'active' AND (wm.role <> 'owner' OR w.owner_user_id = wm.user_id) ORDER BY w.created_at, w.id"
    ))?;
    let rows = db(statement.query_map([principal.user_id], |row| {
        Ok(WorkspaceView {
            id: row.get(0)?,
            name: row.get(1)?,
            role: row.get(2)?,
        })
    }))?;
    let items = rows
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| ApiError::internal())?;
    Ok(Json(items))
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Category {
    id: String,
    workspace_id: String,
    name: String,
    slug: String,
    revision: i64,
    created_at: i64,
}

async fn list_categories(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<Category>>, ApiError> {
    let principal = principal(&state, &headers)?;
    let connection = state.lock()?;
    let workspace = authorize(&connection, &principal, false)?;
    let mut statement = db(connection.prepare("SELECT id, workspace_id, name, slug, revision, created_at FROM task_categories WHERE workspace_id = ?1 ORDER BY name, id"))?;
    let rows = db(statement.query_map([workspace.id], category_from_row))?;
    Ok(Json(
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|_| ApiError::internal())?,
    ))
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CreateCategory {
    operation_id: Uuid,
    name: String,
}

async fn create_category(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<CreateCategory>,
) -> Result<(StatusCode, Json<CategoryMutation>), ApiError> {
    let principal = principal(&state, &headers)?;
    let name = input.name.trim();
    if name.is_empty() || name.chars().count() > 40 || name.chars().any(char::is_control) {
        return Err(ApiError::bad_request());
    }
    let slug = slugify(name).ok_or_else(ApiError::bad_request)?;
    let hash = request_hash("task_category.create", &input)?;
    let mut connection = state.lock()?;
    let tx = connection.transaction().map_err(|_| ApiError::internal())?;
    let workspace = authorize(&tx, &principal, true)?;
    if let Some(receipt) = check_receipt(
        &tx,
        &workspace.id,
        &principal.user_id,
        input.operation_id,
        "task_category",
        &hash,
    )? {
        let category = category_by_id(&tx, &workspace.id, &receipt.entity_id)?
            .ok_or_else(ApiError::not_found)?;
        tx.commit().map_err(|_| ApiError::internal())?;
        return Ok((
            StatusCode::OK,
            Json(CategoryMutation {
                category,
                replayed: true,
            }),
        ));
    }
    let slug_exists: bool = db(tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM task_categories WHERE workspace_id = ?1 AND slug = ?2)",
        params![workspace.id, slug],
        |row| row.get(0),
    ))?;
    if slug_exists {
        return Err(ApiError::conflict().with_details(json!({ "reason": "category_slug_exists" })));
    }
    let id = Uuid::new_v4().to_string();
    let now = now_ms();
    db(tx.execute("INSERT INTO task_categories(workspace_id, id, name, slug, created_by, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)", params![workspace.id, id, name, slug, principal.user_id, now]))?;
    record_revision(
        &tx,
        &workspace.id,
        &principal.user_id,
        "task_category",
        &id,
        1,
        "create",
        input.operation_id,
        now,
    )?;
    insert_receipt(
        &tx,
        &workspace.id,
        &principal.user_id,
        input.operation_id,
        &hash,
        "task_category",
        &id,
        1,
        now,
    )?;
    let category = category_by_id(&tx, &workspace.id, &id)?.ok_or_else(ApiError::internal)?;
    tx.commit().map_err(|_| ApiError::internal())?;
    Ok((
        StatusCode::CREATED,
        Json(CategoryMutation {
            category,
            replayed: false,
        }),
    ))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CategoryMutation {
    category: Category,
    replayed: bool,
}

fn category_from_row(row: &rusqlite::Row<'_>) -> Result<Category, rusqlite::Error> {
    Ok(Category {
        id: row.get(0)?,
        workspace_id: row.get(1)?,
        name: row.get(2)?,
        slug: row.get(3)?,
        revision: row.get(4)?,
        created_at: row.get(5)?,
    })
}

fn category_by_id(
    connection: &Connection,
    workspace_id: &str,
    id: &str,
) -> Result<Option<Category>, ApiError> {
    connection.query_row("SELECT id, workspace_id, name, slug, revision, created_at FROM task_categories WHERE workspace_id = ?1 AND id = ?2", params![workspace_id, id], category_from_row).optional().map_err(|_| ApiError::internal())
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Task {
    id: String,
    workspace_id: String,
    title: String,
    description: String,
    category_id: Option<String>,
    priority: String,
    completed_at: Option<i64>,
    revision: i64,
    created_by: String,
    updated_by: String,
    created_at: i64,
    updated_at: i64,
    deleted_at: Option<i64>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CreateTask {
    operation_id: Uuid,
    title: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    category_id: Option<Uuid>,
    #[serde(default = "default_priority")]
    priority: String,
}

fn default_priority() -> String {
    "normal".to_owned()
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct UpdateTask {
    operation_id: Uuid,
    expected_revision: i64,
    title: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    category_id: Option<Uuid>,
    priority: String,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CompleteTask {
    operation_id: Uuid,
    expected_revision: i64,
    completed: bool,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct DeleteRecord {
    operation_id: Uuid,
    expected_revision: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TaskMutation {
    task: Task,
    replayed: bool,
}

fn validate_task_fields(title: &str, description: &str, priority: &str) -> Result<(), ApiError> {
    if title.trim().is_empty()
        || title.chars().count() > 120
        || title.chars().any(char::is_control)
        || description.chars().count() > 2000
        || description
            .chars()
            .any(|c| c.is_control() && c != '\n' && c != '\t')
        || !matches!(priority, "low" | "normal" | "high")
    {
        return Err(ApiError::bad_request());
    }
    Ok(())
}

async fn list_tasks(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<Task>>, ApiError> {
    let principal = principal(&state, &headers)?;
    let connection = state.lock()?;
    let workspace = authorize(&connection, &principal, false)?;
    let mut statement = db(connection.prepare("SELECT id, workspace_id, title, description, category_id, priority, completed_at, revision, created_by, updated_by, created_at, updated_at, deleted_at FROM tasks WHERE workspace_id = ?1 AND deleted_at IS NULL ORDER BY completed_at IS NOT NULL, updated_at DESC, id"))?;
    let rows = db(statement.query_map([workspace.id], task_from_row))?;
    Ok(Json(
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|_| ApiError::internal())?,
    ))
}

async fn read_task(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(task_id): Path<String>,
) -> Result<Json<Task>, ApiError> {
    let principal = principal(&state, &headers)?;
    let connection = state.lock()?;
    let workspace = authorize(&connection, &principal, false)?;
    let id = canonical_id(&task_id).ok_or_else(ApiError::not_found)?;
    task_by_id(&connection, &workspace.id, &id, false)?
        .map(Json)
        .ok_or_else(ApiError::not_found)
}

async fn create_task(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<CreateTask>,
) -> Result<(StatusCode, Json<TaskMutation>), ApiError> {
    let principal = principal(&state, &headers)?;
    validate_task_fields(&input.title, &input.description, &input.priority)?;
    let hash = request_hash("task.create", &input)?;
    let mut connection = state.lock()?;
    let tx = connection.transaction().map_err(|_| ApiError::internal())?;
    let workspace = authorize(&tx, &principal, true)?;
    if let Some(receipt) = check_receipt(
        &tx,
        &workspace.id,
        &principal.user_id,
        input.operation_id,
        "task",
        &hash,
    )? {
        let task = task_by_id(&tx, &workspace.id, &receipt.entity_id, true)?
            .ok_or_else(ApiError::not_found)?;
        tx.commit().map_err(|_| ApiError::internal())?;
        return Ok((
            StatusCode::OK,
            Json(TaskMutation {
                task,
                replayed: true,
            }),
        ));
    }
    validate_category(&tx, &workspace.id, input.category_id)?;
    let id = Uuid::new_v4().to_string();
    let now = now_ms();
    db(tx.execute("INSERT INTO tasks(workspace_id, id, title, description, category_id, priority, revision, created_by, updated_by, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, ?7, ?7, ?8, ?8)", params![workspace.id, id, input.title.trim(), input.description, input.category_id.map(|id| id.to_string()), input.priority, principal.user_id, now]))?;
    record_revision(
        &tx,
        &workspace.id,
        &principal.user_id,
        "task",
        &id,
        1,
        "create",
        input.operation_id,
        now,
    )?;
    insert_receipt(
        &tx,
        &workspace.id,
        &principal.user_id,
        input.operation_id,
        &hash,
        "task",
        &id,
        1,
        now,
    )?;
    let task = task_by_id(&tx, &workspace.id, &id, false)?.ok_or_else(ApiError::internal)?;
    tx.commit().map_err(|_| ApiError::internal())?;
    Ok((
        StatusCode::CREATED,
        Json(TaskMutation {
            task,
            replayed: false,
        }),
    ))
}

async fn update_task(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(task_id): Path<String>,
    Json(input): Json<UpdateTask>,
) -> Result<Json<TaskMutation>, ApiError> {
    let principal = principal(&state, &headers)?;
    validate_task_fields(&input.title, &input.description, &input.priority)?;
    if input.expected_revision < 1 {
        return Err(ApiError::bad_request());
    }
    let id = canonical_id(&task_id).ok_or_else(ApiError::not_found)?;
    let hash = request_hash("task.update", &input)?;
    let mut connection = state.lock()?;
    let tx = connection.transaction().map_err(|_| ApiError::internal())?;
    let workspace = authorize(&tx, &principal, true)?;
    if let Some(receipt) = check_receipt(
        &tx,
        &workspace.id,
        &principal.user_id,
        input.operation_id,
        "task",
        &hash,
    )? {
        let task = task_by_id(&tx, &workspace.id, &receipt.entity_id, true)?
            .ok_or_else(ApiError::not_found)?;
        tx.commit().map_err(|_| ApiError::internal())?;
        return Ok(Json(TaskMutation {
            task,
            replayed: true,
        }));
    }
    validate_category(&tx, &workspace.id, input.category_id)?;
    let current = task_by_id(&tx, &workspace.id, &id, false)?.ok_or_else(ApiError::not_found)?;
    ensure_revision(&current, input.expected_revision)?;
    let now = now_ms();
    db(tx.execute("UPDATE tasks SET title = ?1, description = ?2, category_id = ?3, priority = ?4, revision = revision + 1, updated_by = ?5, updated_at = ?6 WHERE workspace_id = ?7 AND id = ?8 AND revision = ?9 AND deleted_at IS NULL", params![input.title.trim(), input.description, input.category_id.map(|id| id.to_string()), input.priority, principal.user_id, now, workspace.id, id, input.expected_revision]))?;
    let revision = input.expected_revision + 1;
    record_revision(
        &tx,
        &workspace.id,
        &principal.user_id,
        "task",
        &id,
        revision,
        "update",
        input.operation_id,
        now,
    )?;
    insert_receipt(
        &tx,
        &workspace.id,
        &principal.user_id,
        input.operation_id,
        &hash,
        "task",
        &id,
        revision,
        now,
    )?;
    let task = task_by_id(&tx, &workspace.id, &id, false)?.ok_or_else(ApiError::internal)?;
    tx.commit().map_err(|_| ApiError::internal())?;
    Ok(Json(TaskMutation {
        task,
        replayed: false,
    }))
}

async fn complete_task(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(task_id): Path<String>,
    Json(input): Json<CompleteTask>,
) -> Result<Json<TaskMutation>, ApiError> {
    let principal = principal(&state, &headers)?;
    if input.expected_revision < 1 {
        return Err(ApiError::bad_request());
    }
    let id = canonical_id(&task_id).ok_or_else(ApiError::not_found)?;
    let hash = request_hash("task.complete", &input)?;
    let mut connection = state.lock()?;
    let tx = connection.transaction().map_err(|_| ApiError::internal())?;
    let workspace = authorize(&tx, &principal, true)?;
    if let Some(receipt) = check_receipt(
        &tx,
        &workspace.id,
        &principal.user_id,
        input.operation_id,
        "task",
        &hash,
    )? {
        let task = task_by_id(&tx, &workspace.id, &receipt.entity_id, true)?
            .ok_or_else(ApiError::not_found)?;
        tx.commit().map_err(|_| ApiError::internal())?;
        return Ok(Json(TaskMutation {
            task,
            replayed: true,
        }));
    }
    let current = task_by_id(&tx, &workspace.id, &id, false)?.ok_or_else(ApiError::not_found)?;
    ensure_revision(&current, input.expected_revision)?;
    let now = now_ms();
    let completed_at = if input.completed { Some(now) } else { None };
    db(tx.execute("UPDATE tasks SET completed_at = ?1, revision = revision + 1, updated_by = ?2, updated_at = ?3 WHERE workspace_id = ?4 AND id = ?5 AND revision = ?6 AND deleted_at IS NULL", params![completed_at, principal.user_id, now, workspace.id, id, input.expected_revision]))?;
    let revision = input.expected_revision + 1;
    record_revision(
        &tx,
        &workspace.id,
        &principal.user_id,
        "task",
        &id,
        revision,
        "complete",
        input.operation_id,
        now,
    )?;
    insert_receipt(
        &tx,
        &workspace.id,
        &principal.user_id,
        input.operation_id,
        &hash,
        "task",
        &id,
        revision,
        now,
    )?;
    let task = task_by_id(&tx, &workspace.id, &id, false)?.ok_or_else(ApiError::internal)?;
    tx.commit().map_err(|_| ApiError::internal())?;
    Ok(Json(TaskMutation {
        task,
        replayed: false,
    }))
}

async fn delete_task(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(task_id): Path<String>,
    Json(input): Json<DeleteRecord>,
) -> Result<Json<TaskMutation>, ApiError> {
    let principal = principal(&state, &headers)?;
    if input.expected_revision < 1 {
        return Err(ApiError::bad_request());
    }
    let id = canonical_id(&task_id).ok_or_else(ApiError::not_found)?;
    let hash = request_hash("task.delete", &input)?;
    let mut connection = state.lock()?;
    let tx = connection.transaction().map_err(|_| ApiError::internal())?;
    let workspace = authorize(&tx, &principal, true)?;
    if let Some(receipt) = check_receipt(
        &tx,
        &workspace.id,
        &principal.user_id,
        input.operation_id,
        "task",
        &hash,
    )? {
        let task = task_by_id(&tx, &workspace.id, &receipt.entity_id, true)?
            .ok_or_else(ApiError::not_found)?;
        tx.commit().map_err(|_| ApiError::internal())?;
        return Ok(Json(TaskMutation {
            task,
            replayed: true,
        }));
    }
    let current = task_by_id(&tx, &workspace.id, &id, false)?.ok_or_else(ApiError::not_found)?;
    ensure_revision(&current, input.expected_revision)?;
    let now = now_ms();
    db(tx.execute("UPDATE tasks SET deleted_at = ?1, revision = revision + 1, updated_by = ?2, updated_at = ?1 WHERE workspace_id = ?3 AND id = ?4 AND revision = ?5 AND deleted_at IS NULL", params![now, principal.user_id, workspace.id, id, input.expected_revision]))?;
    let revision = input.expected_revision + 1;
    record_revision(
        &tx,
        &workspace.id,
        &principal.user_id,
        "task",
        &id,
        revision,
        "delete",
        input.operation_id,
        now,
    )?;
    insert_receipt(
        &tx,
        &workspace.id,
        &principal.user_id,
        input.operation_id,
        &hash,
        "task",
        &id,
        revision,
        now,
    )?;
    let task = task_by_id(&tx, &workspace.id, &id, true)?.ok_or_else(ApiError::internal)?;
    tx.commit().map_err(|_| ApiError::internal())?;
    Ok(Json(TaskMutation {
        task,
        replayed: false,
    }))
}

fn task_from_row(row: &rusqlite::Row<'_>) -> Result<Task, rusqlite::Error> {
    Ok(Task {
        id: row.get(0)?,
        workspace_id: row.get(1)?,
        title: row.get(2)?,
        description: row.get(3)?,
        category_id: row.get(4)?,
        priority: row.get(5)?,
        completed_at: row.get(6)?,
        revision: row.get(7)?,
        created_by: row.get(8)?,
        updated_by: row.get(9)?,
        created_at: row.get(10)?,
        updated_at: row.get(11)?,
        deleted_at: row.get(12)?,
    })
}

fn task_by_id(
    connection: &Connection,
    workspace_id: &str,
    id: &str,
    include_deleted: bool,
) -> Result<Option<Task>, ApiError> {
    connection.query_row("SELECT id, workspace_id, title, description, category_id, priority, completed_at, revision, created_by, updated_by, created_at, updated_at, deleted_at FROM tasks WHERE workspace_id = ?1 AND id = ?2 AND (?3 = 1 OR deleted_at IS NULL)", params![workspace_id, id, include_deleted], task_from_row).optional().map_err(|_| ApiError::internal())
}

fn validate_category(
    connection: &Connection,
    workspace_id: &str,
    category_id: Option<Uuid>,
) -> Result<(), ApiError> {
    if let Some(id) = category_id {
        let exists: bool = db(connection.query_row(
            "SELECT EXISTS(SELECT 1 FROM task_categories WHERE workspace_id = ?1 AND id = ?2)",
            params![workspace_id, id.to_string()],
            |row| row.get(0),
        ))?;
        if !exists {
            return Err(ApiError::bad_request());
        }
    }
    Ok(())
}

fn ensure_revision(current: &Task, expected: i64) -> Result<(), ApiError> {
    if current.revision != expected {
        return Err(ApiError::conflict()
            .with_details(json!({ "currentRevision": current.revision, "currentTask": current })));
    }
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Subtask {
    id: String,
    workspace_id: String,
    task_id: String,
    title: String,
    completed: bool,
    revision: i64,
    created_by: String,
    updated_at: i64,
    deleted_at: Option<i64>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CreateSubtask {
    operation_id: Uuid,
    title: String,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct UpdateSubtask {
    operation_id: Uuid,
    expected_revision: i64,
    title: Option<String>,
    completed: Option<bool>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SubtaskMutation {
    subtask: Subtask,
    replayed: bool,
}

async fn list_subtasks(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(task_id): Path<String>,
) -> Result<Json<Vec<Subtask>>, ApiError> {
    let principal = principal(&state, &headers)?;
    let connection = state.lock()?;
    let workspace = authorize(&connection, &principal, false)?;
    let task_id = canonical_id(&task_id).ok_or_else(ApiError::not_found)?;
    if task_by_id(&connection, &workspace.id, &task_id, false)?.is_none() {
        return Err(ApiError::not_found());
    }
    let mut statement = db(connection.prepare("SELECT id, workspace_id, task_id, title, completed, revision, created_by, updated_at, deleted_at FROM task_subtasks WHERE workspace_id = ?1 AND task_id = ?2 AND deleted_at IS NULL ORDER BY id"))?;
    let rows = db(statement.query_map(params![workspace.id, task_id], subtask_from_row))?;
    Ok(Json(
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|_| ApiError::internal())?,
    ))
}

async fn create_subtask(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(task_id): Path<String>,
    Json(input): Json<CreateSubtask>,
) -> Result<(StatusCode, Json<SubtaskMutation>), ApiError> {
    let principal = principal(&state, &headers)?;
    if input.title.trim().is_empty()
        || input.title.chars().count() > 120
        || input.title.chars().any(char::is_control)
    {
        return Err(ApiError::bad_request());
    }
    let task_id = canonical_id(&task_id).ok_or_else(ApiError::not_found)?;
    let hash = request_hash("task_subtask.create", &input)?;
    let mut connection = state.lock()?;
    let tx = connection.transaction().map_err(|_| ApiError::internal())?;
    let workspace = authorize(&tx, &principal, true)?;
    if let Some(receipt) = check_receipt(
        &tx,
        &workspace.id,
        &principal.user_id,
        input.operation_id,
        "task_subtask",
        &hash,
    )? {
        let subtask = subtask_by_id(&tx, &workspace.id, &receipt.entity_id, true)?
            .ok_or_else(ApiError::not_found)?;
        tx.commit().map_err(|_| ApiError::internal())?;
        return Ok((
            StatusCode::OK,
            Json(SubtaskMutation {
                subtask,
                replayed: true,
            }),
        ));
    }
    if task_by_id(&tx, &workspace.id, &task_id, false)?.is_none() {
        return Err(ApiError::not_found());
    }
    let id = Uuid::new_v4().to_string();
    let now = now_ms();
    db(tx.execute("INSERT INTO task_subtasks(workspace_id, id, task_id, title, created_by, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)", params![workspace.id, id, task_id, input.title.trim(), principal.user_id, now]))?;
    record_revision(
        &tx,
        &workspace.id,
        &principal.user_id,
        "task_subtask",
        &id,
        1,
        "create",
        input.operation_id,
        now,
    )?;
    insert_receipt(
        &tx,
        &workspace.id,
        &principal.user_id,
        input.operation_id,
        &hash,
        "task_subtask",
        &id,
        1,
        now,
    )?;
    let subtask = subtask_by_id(&tx, &workspace.id, &id, false)?.ok_or_else(ApiError::internal)?;
    tx.commit().map_err(|_| ApiError::internal())?;
    Ok((
        StatusCode::CREATED,
        Json(SubtaskMutation {
            subtask,
            replayed: false,
        }),
    ))
}

async fn update_subtask(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(subtask_id): Path<String>,
    Json(input): Json<UpdateSubtask>,
) -> Result<Json<SubtaskMutation>, ApiError> {
    let principal = principal(&state, &headers)?;
    if input.expected_revision < 1
        || input.title.as_ref().is_some_and(|title| {
            title.trim().is_empty()
                || title.chars().count() > 120
                || title.chars().any(char::is_control)
        })
        || (input.title.is_none() && input.completed.is_none())
    {
        return Err(ApiError::bad_request());
    }
    let id = canonical_id(&subtask_id).ok_or_else(ApiError::not_found)?;
    let hash = request_hash("task_subtask.update", &input)?;
    let mut connection = state.lock()?;
    let tx = connection.transaction().map_err(|_| ApiError::internal())?;
    let workspace = authorize(&tx, &principal, true)?;
    if let Some(receipt) = check_receipt(
        &tx,
        &workspace.id,
        &principal.user_id,
        input.operation_id,
        "task_subtask",
        &hash,
    )? {
        let subtask = subtask_by_id(&tx, &workspace.id, &receipt.entity_id, true)?
            .ok_or_else(ApiError::not_found)?;
        tx.commit().map_err(|_| ApiError::internal())?;
        return Ok(Json(SubtaskMutation {
            subtask,
            replayed: true,
        }));
    }
    let current = subtask_by_id(&tx, &workspace.id, &id, false)?.ok_or_else(ApiError::not_found)?;
    if current.revision != input.expected_revision {
        return Err(
            ApiError::conflict().with_details(json!({ "currentRevision": current.revision }))
        );
    }
    let title = input.title.as_deref().unwrap_or(&current.title).trim();
    let completed = input.completed.unwrap_or(current.completed);
    let now = now_ms();
    db(tx.execute("UPDATE task_subtasks SET title = ?1, completed = ?2, revision = revision + 1, updated_at = ?3 WHERE workspace_id = ?4 AND id = ?5 AND revision = ?6 AND deleted_at IS NULL", params![title, completed, now, workspace.id, id, input.expected_revision]))?;
    let revision = input.expected_revision + 1;
    record_revision(
        &tx,
        &workspace.id,
        &principal.user_id,
        "task_subtask",
        &id,
        revision,
        "update",
        input.operation_id,
        now,
    )?;
    insert_receipt(
        &tx,
        &workspace.id,
        &principal.user_id,
        input.operation_id,
        &hash,
        "task_subtask",
        &id,
        revision,
        now,
    )?;
    let subtask = subtask_by_id(&tx, &workspace.id, &id, false)?.ok_or_else(ApiError::internal)?;
    tx.commit().map_err(|_| ApiError::internal())?;
    Ok(Json(SubtaskMutation {
        subtask,
        replayed: false,
    }))
}

async fn delete_subtask(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(subtask_id): Path<String>,
    Json(input): Json<DeleteRecord>,
) -> Result<Json<SubtaskMutation>, ApiError> {
    let principal = principal(&state, &headers)?;
    if input.expected_revision < 1 {
        return Err(ApiError::bad_request());
    }
    let id = canonical_id(&subtask_id).ok_or_else(ApiError::not_found)?;
    let hash = request_hash("task_subtask.delete", &input)?;
    let mut connection = state.lock()?;
    let tx = connection.transaction().map_err(|_| ApiError::internal())?;
    let workspace = authorize(&tx, &principal, true)?;
    if let Some(receipt) = check_receipt(
        &tx,
        &workspace.id,
        &principal.user_id,
        input.operation_id,
        "task_subtask",
        &hash,
    )? {
        let subtask = subtask_by_id(&tx, &workspace.id, &receipt.entity_id, true)?
            .ok_or_else(ApiError::not_found)?;
        tx.commit().map_err(|_| ApiError::internal())?;
        return Ok(Json(SubtaskMutation {
            subtask,
            replayed: true,
        }));
    }
    let current = subtask_by_id(&tx, &workspace.id, &id, false)?.ok_or_else(ApiError::not_found)?;
    if current.revision != input.expected_revision {
        return Err(
            ApiError::conflict().with_details(json!({ "currentRevision": current.revision }))
        );
    }
    let now = now_ms();
    db(tx.execute("UPDATE task_subtasks SET deleted_at = ?1, revision = revision + 1, updated_at = ?1 WHERE workspace_id = ?2 AND id = ?3 AND revision = ?4 AND deleted_at IS NULL", params![now, workspace.id, id, input.expected_revision]))?;
    let revision = input.expected_revision + 1;
    record_revision(
        &tx,
        &workspace.id,
        &principal.user_id,
        "task_subtask",
        &id,
        revision,
        "delete",
        input.operation_id,
        now,
    )?;
    insert_receipt(
        &tx,
        &workspace.id,
        &principal.user_id,
        input.operation_id,
        &hash,
        "task_subtask",
        &id,
        revision,
        now,
    )?;
    let subtask = subtask_by_id(&tx, &workspace.id, &id, true)?.ok_or_else(ApiError::internal)?;
    tx.commit().map_err(|_| ApiError::internal())?;
    Ok(Json(SubtaskMutation {
        subtask,
        replayed: false,
    }))
}

fn subtask_from_row(row: &rusqlite::Row<'_>) -> Result<Subtask, rusqlite::Error> {
    let completed: i64 = row.get(4)?;
    Ok(Subtask {
        id: row.get(0)?,
        workspace_id: row.get(1)?,
        task_id: row.get(2)?,
        title: row.get(3)?,
        completed: completed != 0,
        revision: row.get(5)?,
        created_by: row.get(6)?,
        updated_at: row.get(7)?,
        deleted_at: row.get(8)?,
    })
}

fn subtask_by_id(
    connection: &Connection,
    workspace_id: &str,
    id: &str,
    include_deleted: bool,
) -> Result<Option<Subtask>, ApiError> {
    connection.query_row("SELECT id, workspace_id, task_id, title, completed, revision, created_by, updated_at, deleted_at FROM task_subtasks WHERE workspace_id = ?1 AND id = ?2 AND (?3 = 1 OR deleted_at IS NULL)", params![workspace_id, id, include_deleted], subtask_from_row).optional().map_err(|_| ApiError::internal())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SyncQuery {
    #[serde(default)]
    after: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SyncEvent {
    sequence: i64,
    entity_type: String,
    entity_id: String,
    revision: i64,
    change_kind: String,
    committed_at: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SyncPage {
    next_cursor: i64,
    changes: Vec<SyncEvent>,
}

async fn sync_changes(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<SyncQuery>,
) -> Result<Json<SyncPage>, ApiError> {
    let principal = principal(&state, &headers)?;
    if query.after < 0 {
        return Err(ApiError::bad_request());
    }
    let connection = state.lock()?;
    let workspace = authorize(&connection, &principal, false)?;
    let mut statement = db(connection.prepare("SELECT sequence, entity_type, entity_id, revision, change_kind, committed_at FROM record_revisions WHERE workspace_id = ?1 AND sequence > ?2 ORDER BY sequence LIMIT 500"))?;
    let rows = db(
        statement.query_map(params![workspace.id, query.after], |row| {
            Ok(SyncEvent {
                sequence: row.get(0)?,
                entity_type: row.get(1)?,
                entity_id: row.get(2)?,
                revision: row.get(3)?,
                change_kind: row.get(4)?,
                committed_at: row.get(5)?,
            })
        }),
    )?;
    let changes = rows
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| ApiError::internal())?;
    let next_cursor = changes
        .last()
        .map(|event| event.sequence)
        .unwrap_or(query.after);
    Ok(Json(SyncPage {
        next_cursor,
        changes,
    }))
}

async fn upload_media(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<(StatusCode, Json<MediaMetadata>), ApiError> {
    let principal = principal(&state, &headers)?;
    let content_type = headers
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .ok_or_else(ApiError::bad_request)?;
    let content_type = content_type
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    if body.is_empty()
        || body.len() > MAX_MEDIA_BYTES
        || !valid_media_signature(&content_type, &body)
    {
        return Err(ApiError::bad_request());
    }
    let linked_task = match headers.get("x-linked-task-id") {
        None => None,
        Some(value) => Some(
            canonical_id(value.to_str().map_err(|_| ApiError::bad_request())?)
                .ok_or_else(ApiError::bad_request)?,
        ),
    };
    let mut connection = state.lock()?;
    let tx = connection.transaction().map_err(|_| ApiError::internal())?;
    let workspace = authorize(&tx, &principal, true)?;
    if let Some(task_id) = &linked_task {
        if task_by_id(&tx, &workspace.id, task_id, false)?.is_none() {
            return Err(ApiError::bad_request());
        }
    }
    let id = Uuid::new_v4().to_string();
    let digest = sha256_hex(&body);
    let now = now_ms();
    db(tx.execute("INSERT INTO media_objects(workspace_id, id, linked_task_id, content_type, byte_length, sha256, payload, uploaded_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)", params![workspace.id, id, linked_task, content_type, body.len() as i64, digest, body.as_ref(), principal.user_id, now]))?;
    tx.commit().map_err(|_| ApiError::internal())?;
    Ok((
        StatusCode::CREATED,
        Json(MediaMetadata {
            id,
            workspace_id: workspace.id,
            linked_task_id: linked_task,
            content_type,
            byte_length: body.len(),
            sha256: digest,
            created_at: now,
        }),
    ))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MediaMetadata {
    id: String,
    workspace_id: String,
    linked_task_id: Option<String>,
    content_type: String,
    byte_length: usize,
    sha256: String,
    created_at: i64,
}

async fn read_media(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(media_id): Path<String>,
) -> Result<Response, ApiError> {
    let principal = principal(&state, &headers)?;
    let id = canonical_id(&media_id).ok_or_else(ApiError::not_found)?;
    let connection = state.lock()?;
    let workspace = authorize(&connection, &principal, false)?;
    let result: Option<(String, Vec<u8>, String)> = connection.query_row("SELECT content_type, payload, sha256 FROM media_objects WHERE workspace_id = ?1 AND id = ?2 AND deleted_at IS NULL", params![workspace.id, id], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?))).optional().map_err(|_| ApiError::internal())?;
    let (content_type, bytes, digest) = result.ok_or_else(ApiError::not_found)?;
    let mut response = Response::new(Body::from(bytes));
    *response.status_mut() = StatusCode::OK;
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_str(&content_type).map_err(|_| ApiError::internal())?,
    );
    response.headers_mut().insert(
        header::ETAG,
        HeaderValue::from_str(&format!("\"{digest}\"")).map_err(|_| ApiError::internal())?,
    );
    Ok(response)
}

async fn delete_media(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(media_id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let principal = principal(&state, &headers)?;
    let id = canonical_id(&media_id).ok_or_else(ApiError::not_found)?;
    let mut connection = state.lock()?;
    let tx = connection.transaction().map_err(|_| ApiError::internal())?;
    let workspace = authorize(&tx, &principal, true)?;
    let count = db(tx.execute("UPDATE media_objects SET payload = NULL, deleted_at = ?1 WHERE workspace_id = ?2 AND id = ?3 AND deleted_at IS NULL", params![now_ms(), workspace.id, id]))?;
    if count == 0 {
        return Err(ApiError::not_found());
    }
    tx.commit().map_err(|_| ApiError::internal())?;
    Ok(StatusCode::NO_CONTENT)
}

fn valid_media_signature(content_type: &str, bytes: &[u8]) -> bool {
    match content_type {
        "image/png" => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
        "image/jpeg" => bytes.starts_with(&[0xff, 0xd8, 0xff]),
        "image/webp" => bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP",
        _ => false,
    }
}

fn canonical_id(value: &str) -> Option<String> {
    Uuid::parse_str(value).ok().map(|id| id.to_string())
}

#[derive(Clone)]
struct Receipt {
    entity_id: String,
}

fn check_receipt(
    tx: &Transaction<'_>,
    workspace: &str,
    actor: &str,
    operation_id: Uuid,
    entity_type: &str,
    request_hash: &str,
) -> Result<Option<Receipt>, ApiError> {
    let row: Option<(String, String, String)> = tx.query_row("SELECT entity_type, entity_id, request_hash FROM operation_receipts WHERE workspace_id = ?1 AND actor_user_id = ?2 AND operation_id = ?3", params![workspace, actor, operation_id.to_string()], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?))).optional().map_err(|_| ApiError::internal())?;
    match row {
        Some((saved_type, entity_id, saved_hash))
            if saved_type == entity_type && saved_hash == request_hash =>
        {
            Ok(Some(Receipt { entity_id }))
        }
        Some(_) => {
            Err(ApiError::conflict().with_details(json!({ "reason": "idempotency_key_reused" })))
        }
        None => Ok(None),
    }
}

fn insert_receipt(
    tx: &Transaction<'_>,
    workspace: &str,
    actor: &str,
    operation_id: Uuid,
    request_hash: &str,
    entity_type: &str,
    entity_id: &str,
    revision: i64,
    now: i64,
) -> Result<(), ApiError> {
    db(tx.execute("INSERT INTO operation_receipts(workspace_id, actor_user_id, operation_id, request_hash, entity_type, entity_id, resulting_revision, accepted_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)", params![workspace, actor, operation_id.to_string(), request_hash, entity_type, entity_id, revision, now]))?;
    Ok(())
}

fn record_revision(
    tx: &Transaction<'_>,
    workspace: &str,
    actor: &str,
    entity_type: &str,
    id: &str,
    revision: i64,
    change: &str,
    operation_id: Uuid,
    now: i64,
) -> Result<(), ApiError> {
    db(tx.execute("INSERT INTO record_revisions(workspace_id, sequence, entity_type, entity_id, revision, change_kind, operation_id, actor_user_id, committed_at) SELECT ?1, COALESCE(MAX(sequence), 0) + 1, ?2, ?3, ?4, ?5, ?6, ?7, ?8 FROM record_revisions WHERE workspace_id = ?1", params![workspace, entity_type, id, revision, change, operation_id.to_string(), actor, now]))?;
    Ok(())
}

fn request_hash<T: Serialize>(domain: &str, request: &T) -> Result<String, ApiError> {
    let bytes = serde_json::to_vec(&(domain, request)).map_err(|_| ApiError::internal())?;
    Ok(sha256_hex(&bytes))
}

fn sha256_hex(value: &[u8]) -> String {
    let digest = Sha256::digest(value);
    let mut output = String::with_capacity(digest.len() * 2);
    for byte in digest {
        use std::fmt::Write as _;
        let _ = write!(output, "{byte:02x}");
    }
    output
}

fn slugify(value: &str) -> Option<String> {
    let mut output = String::new();
    let mut dash = false;
    for c in value.trim().to_ascii_lowercase().chars() {
        if c.is_ascii_alphanumeric() {
            output.push(c);
            dash = false;
        } else if c.is_ascii_whitespace() || c == '-' || c == '_' {
            if !output.is_empty() && !dash {
                output.push('-');
                dash = true;
            }
        } else {
            return None;
        }
    }
    while output.ends_with('-') {
        output.pop();
    }
    (!output.is_empty()).then_some(output)
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
        .min(i64::MAX as u128) as i64
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::to_bytes, http::Request};
    use tower::ServiceExt;

    const PNG_1X1: &[u8] = b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\x0bIDAT\x08\xd7c\xf8\xcf\xc0\xf0\x1f\x00\x05\x00\x01\xff\x89\x99\x3d\x1d\x00\x00\x00\x00IEND\xaeB`\x82";

    #[derive(Clone)]
    struct Client {
        app: Router,
        cookie: Option<String>,
    }

    impl Client {
        fn new(app: Router) -> Self {
            Self { app, cookie: None }
        }
        async fn sign_in(&mut self, identity: &str) -> StatusCode {
            let response = self
                .send(
                    "POST",
                    "/api/dev/session",
                    Some(json!({"identity": identity})),
                    None,
                    None,
                )
                .await;
            let status = response.status();
            if let Some(value) = response
                .headers()
                .get(header::SET_COOKIE)
                .and_then(|v| v.to_str().ok())
            {
                self.cookie = value.split(';').next().map(str::to_owned);
            }
            status
        }
        async fn sign_out(&mut self) -> StatusCode {
            let response = self.send("DELETE", "/api/session", None, None, None).await;
            self.cookie = None;
            response.status()
        }
        async fn send(
            &self,
            method: &str,
            uri: &str,
            json_body: Option<Value>,
            content_type: Option<&str>,
            raw: Option<&[u8]>,
        ) -> Response {
            let mut builder = Request::builder()
                .method(method)
                .uri(uri)
                .header(header::HOST, "127.0.0.1:4193");
            if let Some(cookie) = &self.cookie {
                builder = builder.header(header::COOKIE, cookie);
            }
            let body = if let Some(value) = json_body {
                builder = builder.header(header::CONTENT_TYPE, "application/json");
                Body::from(value.to_string())
            } else if let Some(bytes) = raw {
                builder = builder.header(
                    header::CONTENT_TYPE,
                    content_type.unwrap_or("application/octet-stream"),
                );
                Body::from(bytes.to_vec())
            } else {
                Body::empty()
            };
            self.app
                .clone()
                .oneshot(builder.body(body).unwrap())
                .await
                .unwrap()
        }
        async fn json(&self, method: &str, uri: &str, body: Value) -> (StatusCode, Value) {
            let response = self.send(method, uri, Some(body), None, None).await;
            let status = response.status();
            let bytes = to_bytes(response.into_body(), 2_000_000).await.unwrap();
            let value = if bytes.is_empty() {
                Value::Null
            } else {
                serde_json::from_slice(&bytes).unwrap()
            };
            (status, value)
        }
    }

    fn app() -> Router {
        router(AppState::in_memory())
    }
    fn operation() -> String {
        Uuid::new_v4().to_string()
    }
    fn create_task_body(title: &str, operation_id: String) -> Value {
        json!({"operationId": operation_id, "title": title, "description": "Synthetic test", "priority": "normal"})
    }

    async fn signed_in(app: Router, identity: &str) -> Client {
        let mut client = Client::new(app);
        assert_eq!(client.sign_in(identity).await, StatusCode::OK);
        client
    }

    #[tokio::test]
    async fn unauthenticated_and_invalid_synthetic_identity_are_rejected() {
        let app = app();
        let guest = Client::new(app.clone());
        assert_eq!(
            guest
                .send("GET", "/api/tasks", None, None, None)
                .await
                .status(),
            StatusCode::UNAUTHORIZED
        );
        let mut bad = Client::new(app);
        assert_eq!(
            bad.sign_in("not-a-synthetic-user").await,
            StatusCode::UNAUTHORIZED
        );
    }

    #[tokio::test]
    async fn host_and_mutation_origin_are_restricted_to_loopback_demo_origins() {
        let app = app();
        let bad_host = Request::builder()
            .method("GET")
            .uri("/api/health")
            .header(header::HOST, "attacker.example")
            .body(Body::empty())
            .unwrap();
        assert_eq!(
            app.clone().oneshot(bad_host).await.unwrap().status(),
            StatusCode::MISDIRECTED_REQUEST
        );

        let bad_origin = Request::builder()
            .method("POST")
            .uri("/api/dev/session")
            .header(header::HOST, "127.0.0.1:4193")
            .header(header::ORIGIN, "https://attacker.example")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(json!({"identity":"synthetic-a"}).to_string()))
            .unwrap();
        assert_eq!(
            app.oneshot(bad_origin).await.unwrap().status(),
            StatusCode::FORBIDDEN
        );
    }

    #[tokio::test]
    async fn sign_out_revokes_session_and_expired_session_is_rejected() {
        let app = app();
        let mut client = signed_in(app.clone(), "synthetic-a").await;
        assert_eq!(client.sign_out().await, StatusCode::NO_CONTENT);
        assert_eq!(
            client
                .send("GET", "/api/tasks", None, None, None)
                .await
                .status(),
            StatusCode::UNAUTHORIZED
        );

        let state = AppState::in_memory();
        let token = Uuid::new_v4().simple().to_string();
        let conn = state.lock().unwrap();
        conn.execute("INSERT INTO sessions(token_hash, user_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)", params![token_hash(&token), USER_A_ID, now_ms() - 100, now_ms() - 10]).unwrap();
        drop(conn);
        let mut expired = Client::new(router(state));
        expired.cookie = Some(format!("{SESSION_COOKIE}={token}"));
        assert_eq!(
            expired
                .send("GET", "/api/tasks", None, None, None)
                .await
                .status(),
            StatusCode::UNAUTHORIZED
        );
        expired.cookie = Some(format!("{SESSION_COOKIE}=not-a-valid-token"));
        assert_eq!(
            expired
                .send("GET", "/api/tasks", None, None, None)
                .await
                .status(),
            StatusCode::UNAUTHORIZED
        );
    }

    #[tokio::test]
    async fn role_downgrade_and_membership_removal_apply_to_existing_sessions() {
        let state = AppState::in_memory();
        let client = signed_in(router(state.clone()), "synthetic-a").await;
        state.lock().unwrap().execute(
            "UPDATE workspace_memberships SET role = 'viewer' WHERE workspace_id = ?1 AND user_id = ?2",
            params![WORKSPACE_A_ID, USER_A_ID],
        ).unwrap();
        assert_eq!(
            client.json("GET", "/api/tasks", Value::Null).await.0,
            StatusCode::OK
        );
        assert_eq!(
            client
                .json(
                    "POST",
                    "/api/tasks",
                    create_task_body("Viewer write", operation())
                )
                .await
                .0,
            StatusCode::FORBIDDEN
        );
        state.lock().unwrap().execute(
            "UPDATE workspace_memberships SET status = 'removed' WHERE workspace_id = ?1 AND user_id = ?2",
            params![WORKSPACE_A_ID, USER_A_ID],
        ).unwrap();
        for route in [
            "/api/session",
            "/api/tasks",
            "/api/categories",
            "/api/sync?after=0",
        ] {
            assert_eq!(
                client.json("GET", route, Value::Null).await.0,
                StatusCode::FORBIDDEN
            );
        }
    }

    #[tokio::test]
    async fn synthetic_user_reads_only_its_workspace_and_cannot_forge_workspace_or_membership() {
        let app = app();
        let a = signed_in(app.clone(), "synthetic-a").await;
        let b = signed_in(app.clone(), "synthetic-b").await;
        let (status, created) = a
            .json(
                "POST",
                "/api/tasks",
                create_task_body("A-only task", operation()),
            )
            .await;
        assert_eq!(status, StatusCode::CREATED);
        let id = created["task"]["id"].as_str().unwrap();
        let (status_b, tasks_b) = b.json("GET", "/api/tasks", Value::Null).await;
        assert_eq!(status_b, StatusCode::OK);
        assert_eq!(tasks_b.as_array().unwrap().len(), 0);
        assert_eq!(
            b.send("GET", &format!("/api/tasks/{id}"), None, None, None)
                .await
                .status(),
            StatusCode::NOT_FOUND
        );
        assert_eq!(b.send("PATCH", &format!("/api/tasks/{id}"), Some(json!({"operationId":operation(),"expectedRevision":1,"title":"stolen","priority":"normal"})), None, None).await.status(), StatusCode::NOT_FOUND);
        assert_eq!(
            b.send(
                "DELETE",
                &format!("/api/tasks/{id}"),
                Some(json!({"operationId":operation(),"expectedRevision":1})),
                None,
                None
            )
            .await
            .status(),
            StatusCode::NOT_FOUND
        );
        assert_eq!(a.send("POST", "/api/tasks", Some(json!({"operationId":operation(),"workspaceId":WORKSPACE_B_ID,"title":"forged","priority":"normal"})), None, None).await.status(), StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(
            b.send(
                "POST",
                "/api/memberships",
                Some(json!({"workspaceId":WORKSPACE_A_ID,"userId":USER_B_ID,"role":"owner"})),
                None,
                None
            )
            .await
            .status(),
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            b.send(
                "POST",
                "/api/tasks",
                Some(json!({"operationId":operation(),"workspaceId":WORKSPACE_A_ID,"title":"cross-workspace insert","priority":"normal"})),
                None,
                None
            )
            .await
            .status(),
            StatusCode::UNPROCESSABLE_ENTITY
        );
        assert_eq!(status, StatusCode::CREATED);
    }

    #[tokio::test]
    async fn categories_and_cross_workspace_category_references_are_enforced() {
        let app = app();
        let a = signed_in(app.clone(), "synthetic-a").await;
        let b = signed_in(app, "synthetic-b").await;
        let (status, category) = b
            .json(
                "POST",
                "/api/categories",
                json!({"operationId":operation(),"name":"Study"}),
            )
            .await;
        assert_eq!(status, StatusCode::CREATED);
        let foreign = category["category"]["id"].as_str().unwrap();
        assert_eq!(
            b.json(
                "POST",
                "/api/categories",
                json!({"operationId":operation(),"name":" study "})
            )
            .await
            .0,
            StatusCode::CONFLICT
        );
        let payload = json!({"operationId":operation(),"title":"Must not cross","priority":"normal","categoryId":foreign});
        assert_eq!(
            a.send("POST", "/api/tasks", Some(payload), None, None)
                .await
                .status(),
            StatusCode::BAD_REQUEST
        );
        assert_eq!(
            a.json("GET", "/api/tasks", Value::Null)
                .await
                .1
                .as_array()
                .unwrap()
                .len(),
            0
        );
    }

    #[tokio::test]
    async fn task_create_list_read_update_complete_delete_and_tombstone_work() {
        let app = app();
        let a = signed_in(app.clone(), "synthetic-a").await;
        let (status, created) = a
            .json(
                "POST",
                "/api/tasks",
                create_task_body("First task", operation()),
            )
            .await;
        assert_eq!(status, StatusCode::CREATED);
        let task = created["task"].clone();
        let id = task["id"].as_str().unwrap();
        assert_eq!(
            a.json("GET", &format!("/api/tasks/{id}"), Value::Null)
                .await
                .0,
            StatusCode::OK
        );
        assert_eq!(a.json("PATCH", &format!("/api/tasks/{id}"), json!({"operationId":operation(),"expectedRevision":1,"title":"Renamed","description":"Updated","priority":"high"})).await.1["task"]["revision"], 2);
        assert_eq!(
            a.json(
                "POST",
                &format!("/api/tasks/{id}/complete"),
                json!({"operationId":operation(),"expectedRevision":2,"completed":true})
            )
            .await
            .1["task"]["completedAt"]
                .is_i64(),
            true
        );
        let (status, deleted) = a
            .json(
                "DELETE",
                &format!("/api/tasks/{id}"),
                json!({"operationId":operation(),"expectedRevision":3}),
            )
            .await;
        assert_eq!(status, StatusCode::OK);
        assert!(deleted["task"]["deletedAt"].is_i64());
        assert_eq!(
            a.json("GET", "/api/tasks", Value::Null)
                .await
                .1
                .as_array()
                .unwrap()
                .len(),
            0
        );
        assert_eq!(
            a.send("GET", &format!("/api/tasks/{id}"), None, None, None)
                .await
                .status(),
            StatusCode::NOT_FOUND
        );
    }

    #[tokio::test]
    async fn accepted_operation_retries_are_idempotent_and_changed_replays_conflict() {
        let app = app();
        let a = signed_in(app.clone(), "synthetic-a").await;
        let op = operation();
        let body = create_task_body("Exactly once", op.clone());
        let (first_status, first) = a.json("POST", "/api/tasks", body.clone()).await;
        let (replay_status, replay) = a.json("POST", "/api/tasks", body).await;
        assert_eq!(first_status, StatusCode::CREATED);
        assert_eq!(replay_status, StatusCode::OK);
        assert_eq!(first["task"]["id"], replay["task"]["id"]);
        assert_eq!(replay["replayed"], true);
        assert_eq!(
            a.json("GET", "/api/tasks", Value::Null)
                .await
                .1
                .as_array()
                .unwrap()
                .len(),
            1
        );
        assert_eq!(
            a.send(
                "POST",
                "/api/tasks",
                Some(create_task_body("Changed payload", op)),
                None,
                None
            )
            .await
            .status(),
            StatusCode::CONFLICT
        );
    }

    #[tokio::test]
    async fn stale_writes_are_rejected_and_current_record_is_safe_conflict_context() {
        let app = app();
        let a = signed_in(app.clone(), "synthetic-a").await;
        let (_, created) = a
            .json(
                "POST",
                "/api/tasks",
                create_task_body("Original", operation()),
            )
            .await;
        let id = created["task"]["id"].as_str().unwrap();
        assert_eq!(a.json("PATCH", &format!("/api/tasks/{id}"), json!({"operationId":operation(),"expectedRevision":1,"title":"Winner","priority":"normal"})).await.0, StatusCode::OK);
        let (status, conflict) = a.json("PATCH", &format!("/api/tasks/{id}"), json!({"operationId":operation(),"expectedRevision":1,"title":"Stale overwrite","priority":"normal"})).await;
        assert_eq!(status, StatusCode::CONFLICT);
        assert_eq!(conflict["currentRevision"], 2);
        assert_eq!(conflict["currentTask"]["title"], "Winner");
    }

    #[tokio::test]
    async fn two_synthetic_devices_sync_task_changes_without_duplicate_retries() {
        let app = app();
        let device_a = signed_in(app.clone(), "synthetic-a").await;
        let device_b = signed_in(app.clone(), "synthetic-a").await;
        let (status, created) = device_a
            .json(
                "POST",
                "/api/tasks",
                create_task_body("Device A task", operation()),
            )
            .await;
        assert_eq!(status, StatusCode::CREATED);
        let id = created["task"]["id"].as_str().unwrap();
        assert_eq!(
            device_b.json("GET", "/api/tasks", Value::Null).await.1[0]["id"],
            id
        );
        let updated = json!({"operationId":operation(),"expectedRevision":1,"title":"Changed on device B","priority":"high"});
        assert_eq!(
            device_b
                .json("PATCH", &format!("/api/tasks/{id}"), updated.clone())
                .await
                .0,
            StatusCode::OK
        );
        assert_eq!(
            device_b
                .json("PATCH", &format!("/api/tasks/{id}"), updated)
                .await
                .1["replayed"],
            true
        );
        assert_eq!(
            device_a.json("GET", "/api/tasks", Value::Null).await.1[0]["revision"],
            2
        );
        let (status, sync) = device_a.json("GET", "/api/sync?after=1", Value::Null).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(sync["changes"][0]["changeKind"], "update");
        assert_eq!(sync["nextCursor"], 2);
        assert_eq!(
            device_b
                .json(
                    "DELETE",
                    &format!("/api/tasks/{id}"),
                    json!({"operationId":operation(),"expectedRevision":2})
                )
                .await
                .0,
            StatusCode::OK
        );
        let (status, deleted_sync) = device_a.json("GET", "/api/sync?after=2", Value::Null).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(deleted_sync["changes"][0]["changeKind"], "delete");
        assert_eq!(
            device_a
                .json("GET", "/api/tasks", Value::Null)
                .await
                .1
                .as_array()
                .unwrap()
                .len(),
            0
        );
    }

    #[tokio::test]
    async fn simultaneous_stale_writes_have_one_winner_and_one_conflict() {
        let app = app();
        let first = signed_in(app.clone(), "synthetic-a").await;
        let second = signed_in(app.clone(), "synthetic-a").await;
        let (_, created) = first
            .json(
                "POST",
                "/api/tasks",
                create_task_body("Concurrent", operation()),
            )
            .await;
        let id = created["task"]["id"].as_str().unwrap().to_owned();
        let body_a = json!({"operationId":operation(),"expectedRevision":1,"title":"A wins","priority":"normal"});
        let body_b = json!({"operationId":operation(),"expectedRevision":1,"title":"B loses safely","priority":"normal"});
        let uri = format!("/api/tasks/{id}");
        let (a, b) = tokio::join!(
            first.json("PATCH", &uri, body_a),
            second.json("PATCH", &uri, body_b)
        );
        assert!(matches!(
            (a.0, b.0),
            (StatusCode::OK, StatusCode::CONFLICT) | (StatusCode::CONFLICT, StatusCode::OK)
        ));
    }

    #[tokio::test]
    async fn subtasks_are_workspace_scoped_and_cross_workspace_parents_fail() {
        let app = app();
        let a = signed_in(app.clone(), "synthetic-a").await;
        let b = signed_in(app.clone(), "synthetic-b").await;
        let (_, task) = a
            .json(
                "POST",
                "/api/tasks",
                create_task_body("Parent", operation()),
            )
            .await;
        let task_id = task["task"]["id"].as_str().unwrap();
        let (status, subtask) = a
            .json(
                "POST",
                &format!("/api/tasks/{task_id}/subtasks"),
                json!({"operationId":operation(),"title":"Child"}),
            )
            .await;
        assert_eq!(status, StatusCode::CREATED);
        let id = subtask["subtask"]["id"].as_str().unwrap();
        assert_eq!(
            b.send(
                "POST",
                &format!("/api/tasks/{task_id}/subtasks"),
                Some(json!({"operationId":operation(),"title":"Foreign child"})),
                None,
                None
            )
            .await
            .status(),
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            b.send(
                "GET",
                &format!("/api/tasks/{task_id}/subtasks"),
                None,
                None,
                None
            )
            .await
            .status(),
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            b.send(
                "PATCH",
                &format!("/api/subtasks/{id}"),
                Some(json!({"operationId":operation(),"expectedRevision":1,"title":"Changed"})),
                None,
                None
            )
            .await
            .status(),
            StatusCode::NOT_FOUND
        );
        let (updated, value) = a
            .json(
                "PATCH",
                &format!("/api/subtasks/{id}"),
                json!({"operationId":operation(),"expectedRevision":1,"completed":true}),
            )
            .await;
        assert_eq!(updated, StatusCode::OK);
        assert_eq!(value["subtask"]["completed"], true);
        assert_eq!(
            a.send(
                "POST",
                &format!("/api/tasks/{task_id}/subtasks"),
                Some(
                    json!({"operationId":operation(),"title":"forged","workspaceId":WORKSPACE_B_ID})
                ),
                None,
                None
            )
            .await
            .status(),
            StatusCode::UNPROCESSABLE_ENTITY
        );
    }

    #[tokio::test]
    async fn media_is_private_validated_limited_and_deleted_by_workspace() {
        let app = app();
        let a = signed_in(app.clone(), "synthetic-a").await;
        let b = signed_in(app.clone(), "synthetic-b").await;
        let task_a = a
            .json(
                "POST",
                "/api/tasks",
                create_task_body("A media parent", operation()),
            )
            .await
            .1["task"]["id"]
            .as_str()
            .unwrap()
            .to_owned();
        let task_b = b
            .json(
                "POST",
                "/api/tasks",
                create_task_body("B media parent", operation()),
            )
            .await
            .1["task"]["id"]
            .as_str()
            .unwrap()
            .to_owned();
        let foreign_link = Request::builder()
            .method("POST")
            .uri("/api/media")
            .header(header::HOST, "127.0.0.1:4193")
            .header(header::COOKIE, a.cookie.as_deref().unwrap())
            .header(header::CONTENT_TYPE, "image/png")
            .header("x-linked-task-id", &task_b)
            .body(Body::from(PNG_1X1))
            .unwrap();
        assert_eq!(
            app.clone().oneshot(foreign_link).await.unwrap().status(),
            StatusCode::BAD_REQUEST
        );
        let owned_link = Request::builder()
            .method("POST")
            .uri("/api/media")
            .header(header::HOST, "127.0.0.1:4193")
            .header(header::COOKIE, a.cookie.as_deref().unwrap())
            .header(header::CONTENT_TYPE, "image/png")
            .header("x-linked-task-id", &task_a)
            .body(Body::from(PNG_1X1))
            .unwrap();
        assert_eq!(
            app.clone().oneshot(owned_link).await.unwrap().status(),
            StatusCode::CREATED
        );
        let response = a
            .send("POST", "/api/media", None, Some("image/png"), Some(PNG_1X1))
            .await;
        assert_eq!(response.status(), StatusCode::CREATED);
        let body = to_bytes(response.into_body(), 2048).await.unwrap();
        let uploaded: Value = serde_json::from_slice(&body).unwrap();
        let id = uploaded["id"].as_str().unwrap();
        assert_eq!(
            a.send("GET", &format!("/api/media/{id}"), None, None, None)
                .await
                .status(),
            StatusCode::OK
        );
        assert_eq!(
            b.send("GET", &format!("/api/media/{id}"), None, None, None)
                .await
                .status(),
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            b.send("DELETE", &format!("/api/media/{id}"), None, None, None)
                .await
                .status(),
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            a.send("DELETE", &format!("/api/media/{id}"), None, None, None)
                .await
                .status(),
            StatusCode::NO_CONTENT
        );
        assert_eq!(
            a.send("GET", &format!("/api/media/{id}"), None, None, None)
                .await
                .status(),
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            a.send(
                "POST",
                "/api/media",
                None,
                Some("image/png"),
                Some(b"not an image")
            )
            .await
            .status(),
            StatusCode::BAD_REQUEST
        );
        assert_eq!(
            a.send(
                "POST",
                "/api/media",
                None,
                Some("image/svg+xml"),
                Some(b"<svg/> ")
            )
            .await
            .status(),
            StatusCode::BAD_REQUEST
        );
        assert_eq!(
            a.send("POST", "/api/media", None, Some("image/png"), Some(PNG_1X1))
                .await
                .status(),
            StatusCode::CREATED
        );
        assert_eq!(
            a.send(
                "GET",
                "/api/media/../../workspace.sqlite3",
                None,
                None,
                None
            )
            .await
            .status(),
            StatusCode::NOT_FOUND
        );
    }

    #[tokio::test]
    async fn migration_is_transactional_idempotent_and_survives_restart() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("migration.sqlite3");
        {
            let mut connection = Connection::open(&path).unwrap();
            connection.execute_batch("PRAGMA foreign_keys=ON;").unwrap();
            migrate(&mut connection).unwrap();
            seed_synthetic_users(&mut connection).unwrap();
            let count: i64 = connection
                .query_row("SELECT count(*) FROM workspace_memberships", [], |row| {
                    row.get(0)
                })
                .unwrap();
            assert_eq!(count, 2);
            migrate(&mut connection).unwrap();
        }
        let mut reopened = Connection::open(&path).unwrap();
        reopened.execute_batch("PRAGMA foreign_keys=ON;").unwrap();
        migrate(&mut reopened).unwrap();
        seed_synthetic_users(&mut reopened).unwrap();
        let versions: i64 = reopened
            .query_row(
                "SELECT count(*) FROM schema_migrations WHERE version = 1",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(versions, 1);
    }

    #[test]
    fn migration_failure_rolls_back_partial_ddl() {
        let mut connection = Connection::open_in_memory().unwrap();
        let tx = connection.transaction().unwrap();
        assert!(
            tx.execute_batch("CREATE TABLE migration_probe(id INTEGER); THIS IS NOT SQL;")
                .is_err()
        );
        drop(tx);
        let exists: i64 = connection
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = 'migration_probe'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(exists, 0);
    }

    #[test]
    fn composite_foreign_keys_reject_cross_workspace_category_and_subtask_links() {
        let state = AppState::in_memory();
        let connection = state.lock().unwrap();
        let now = now_ms();
        let category_b = Uuid::new_v4().to_string();
        connection
            .execute(
                "INSERT INTO task_categories(workspace_id, id, name, slug, created_by, created_at, updated_at) VALUES (?1, ?2, 'B only', 'b-only', ?3, ?4, ?4)",
                params![WORKSPACE_B_ID, category_b, USER_B_ID, now],
            )
            .unwrap();
        let task_b = Uuid::new_v4().to_string();
        connection
            .execute(
                "INSERT INTO tasks(workspace_id, id, title, priority, created_by, updated_by, created_at, updated_at) VALUES (?1, ?2, 'B only task', 'normal', ?3, ?3, ?4, ?4)",
                params![WORKSPACE_B_ID, task_b, USER_B_ID, now],
            )
            .unwrap();
        let task_a = Uuid::new_v4().to_string();
        assert!(connection
            .execute(
                "INSERT INTO tasks(workspace_id, id, title, category_id, priority, created_by, updated_by, created_at, updated_at) VALUES (?1, ?2, 'invalid reference', ?3, 'normal', ?4, ?4, ?5, ?5)",
                params![WORKSPACE_A_ID, task_a, category_b, USER_A_ID, now],
            )
            .is_err());
        assert!(connection
            .execute(
                "INSERT INTO task_subtasks(workspace_id, id, task_id, title, created_by, updated_at) VALUES (?1, ?2, ?3, 'invalid parent', ?4, ?5)",
                params![WORKSPACE_A_ID, Uuid::new_v4().to_string(), task_b, USER_A_ID, now],
            )
            .is_err());
    }

    #[test]
    fn synthetic_directory_guard_rejects_live_workspace_and_unmarked_paths() {
        assert!(
            validate_synthetic_directory(FsPath::new(
                r"C:\Users\example\AppData\Local\com.prachi.tada\stage11e2-synthetic-data"
            ))
            .is_err()
        );
        assert!(
            validate_synthetic_directory(FsPath::new(
                r"C:\Users\example\Documents\ta-da\target\some-other-folder"
            ))
            .is_err()
        );
        assert!(validate_synthetic_directory(&default_data_dir()).is_ok());
    }

    #[tokio::test]
    async fn invalid_media_type_size_and_missing_auth_are_rejected() {
        let app = app();
        let guest = Client::new(app.clone());
        assert_eq!(
            guest
                .send("POST", "/api/media", None, Some("image/png"), Some(PNG_1X1))
                .await
                .status(),
            StatusCode::UNAUTHORIZED
        );
        let a = signed_in(app, "synthetic-a").await;
        assert_eq!(
            a.send(
                "POST",
                "/api/media",
                None,
                Some("image/png"),
                Some(&vec![0u8; MAX_MEDIA_BYTES + 1])
            )
            .await
            .status(),
            StatusCode::PAYLOAD_TOO_LARGE
        );
    }
}
