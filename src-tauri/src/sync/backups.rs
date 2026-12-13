use super::*;
use crate::protection::Secret;
use crate::{backup, data_management};
use std::sync::atomic::{AtomicBool, Ordering};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct BackupPassword {
    password: Secret,
}

static BUSY: AtomicBool = AtomicBool::new(false);
struct RequestGuard;
impl RequestGuard {
    fn enter() -> Option<Self> {
        BUSY.compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .ok()?;
        Some(Self)
    }
}
impl Drop for RequestGuard {
    fn drop(&mut self) {
        BUSY.store(false, Ordering::Release);
    }
}

fn check(server: &Server, headers: &HeaderMap) -> std::result::Result<RequestGuard, Response> {
    if !server.authorized(headers) {
        return Err(problem(
            StatusCode::UNAUTHORIZED,
            "Unlock this workspace first.",
        ));
    }
    RequestGuard::enter().ok_or_else(|| {
        problem(
            StatusCode::CONFLICT,
            "Another backup or data operation is running. Try again shortly.",
        )
    })
}

async fn blocking<T: Send + 'static>(
    guard: RequestGuard,
    action: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, Response> {
    tokio::task::spawn_blocking(move || {
        let _guard = guard;
        action()
    })
    .await
    .map_err(|_| {
        problem(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not finish this backup operation.",
        )
    })?
    .map_err(|message| problem(StatusCode::BAD_REQUEST, &message))
}

pub(super) async fn download(State(server): State<Server>, request: Request) -> Response {
    use axum::extract::FromRequest;
    let guard = match check(&server, request.headers()) {
        Ok(guard) => guard,
        Err(error) => return error,
    };
    let Ok(Json(input)) = Json::<BackupPassword>::from_request(request, &server).await else {
        return problem(
            StatusCode::BAD_REQUEST,
            "Enter a password to create an encrypted backup.",
        );
    };
    match blocking(guard, move || {
        let bytes = server
            .db
            .run(|db| backup::create(db, server.db.folder(), None, &input.password))?;
        backup::inspect(&bytes, false, &input.password).map_err(storage_error)?;
        Ok(bytes)
    })
    .await
    {
        Ok(bytes) => (
            [
                (header::CONTENT_TYPE, "application/octet-stream"),
                (
                    header::CONTENT_DISPOSITION,
                    "attachment; filename=\"ta-da-workspace.tada\"",
                ),
            ],
            bytes,
        )
            .into_response(),
        Err(error) => error,
    }
}

async fn archive(request: Request) -> Result<(Secret, Secret, axum::body::Bytes), Response> {
    let mut body = axum::body::to_bytes(request.into_body(), backup::ARCHIVE_LIMIT + 2052)
        .await
        .map_err(|_| {
            problem(
                StatusCode::PAYLOAD_TOO_LARGE,
                "Choose a backup no larger than 256 MiB.",
            )
        })?;
    fn take(body: &mut axum::body::Bytes) -> Option<Secret> {
        let len = u16::from_le_bytes(body.get(..2)?.try_into().ok()?) as usize;
        if len > 1024 {
            return None;
        }
        let value = Secret::new(std::str::from_utf8(body.get(2..2 + len)?).ok()?.to_owned());
        let _ = body.split_to(2 + len);
        Some(value)
    }
    let invalid = || {
        problem(
            StatusCode::BAD_REQUEST,
            "Could not read the backup request.",
        )
    };
    let password = take(&mut body).ok_or_else(invalid)?;
    let recovery = take(&mut body).ok_or_else(invalid)?;
    if body.len() > backup::ARCHIVE_LIMIT {
        return Err(invalid());
    }
    Ok((password, recovery, body))
}

pub(super) async fn inspect(State(server): State<Server>, request: Request) -> Response {
    let guard = match check(&server, request.headers()) {
        Ok(guard) => guard,
        Err(error) => return error,
    };
    let (password, _, bytes) = match archive(request).await {
        Ok(bytes) => bytes,
        Err(error) => return error,
    };
    match blocking(guard, move || {
        backup::inspect(&bytes, false, &password).map_err(storage_error)
    })
    .await
    {
        Ok(report) => Json(report).into_response(),
        Err(error) => error,
    }
}

pub(super) async fn restore(State(server): State<Server>, request: Request) -> Response {
    let guard = match check(&server, request.headers()) {
        Ok(guard) => guard,
        Err(error) => return error,
    };
    let Some(fingerprint) = request
        .headers()
        .get("x-tada-restore-confirmation")
        .and_then(|value| value.to_str().ok())
        .filter(|value| value.len() == 64 && value.bytes().all(|byte| byte.is_ascii_hexdigit()))
        .map(str::to_owned)
    else {
        return problem(
            StatusCode::BAD_REQUEST,
            "Review the backup and confirm replacement.",
        );
    };
    let (password, recovery, bytes) = match archive(request).await {
        Ok(bytes) => bytes,
        Err(error) => return error,
    };
    match blocking(guard, move || {
        server.db.run_mut(|db| {
            backup::restore(
                db,
                server.db.folder(),
                None,
                &bytes,
                true,
                &fingerprint,
                &password,
                &recovery,
            )
        })
    })
    .await
    {
        Ok(restored) => Json(restored).into_response(),
        Err(error) => error,
    }
}

pub(super) async fn delete(State(server): State<Server>, request: Request) -> Response {
    use axum::extract::FromRequest;
    let guard = match check(&server, request.headers()) {
        Ok(guard) => guard,
        Err(error) => return error,
    };
    let Ok(Json(input)) = Json::<data_management::Deletion>::from_request(request, &server).await
    else {
        return problem(StatusCode::BAD_REQUEST, "Check the requested deletion.");
    };
    if input.include_activity {
        return problem(
            StatusCode::BAD_REQUEST,
            "PC Activity is managed in the Windows app.",
        );
    }
    match blocking(guard, move || {
        server
            .db
            .run_mut(|db| data_management::delete(db, server.db.folder(), None, input))
    })
    .await
    {
        Ok(result) => Json(result).into_response(),
        Err(error) => error,
    }
}

fn storage_error(error: crate::storage::StorageError) -> String {
    error.for_ui()
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::{Body, to_bytes};
    use axum::http::HeaderName;
    use serde_json::{Value, json};
    use std::time::Instant;
    use uuid::Uuid;

    const PASSWORD: &str = "synthetic shared backup password";

    fn test_server(folder: &std::path::Path) -> Server {
        Server {
            db: crate::database::Database::protected(
                folder.to_path_buf(),
                crate::database_protection::KeySource::Server(std::sync::Arc::new(Secret::new(
                    "e".repeat(64),
                ))),
            ),
            origin: "http://127.0.0.1:8787".into(),
            host: "127.0.0.1:8787".into(),
            workspace_id: Uuid::new_v4().to_string(),
            secure: false,
            key: [b'a'; 64],
            access: std::sync::Arc::new(std::sync::Mutex::new(Access::default())),
        }
    }

    fn authenticated_headers(server: &Server) -> HeaderMap {
        let token = "b".repeat(64);
        server.access.lock().unwrap().sessions.insert(
            token.clone(),
            Instant::now() + std::time::Duration::from_secs(60),
        );
        let mut headers = HeaderMap::new();
        headers.insert(
            header::COOKIE,
            HeaderValue::from_str(&format!("tada_session={token}")).unwrap(),
        );
        headers
    }

    fn json_request(headers: &HeaderMap, body: Value) -> Request {
        Request::builder()
            .method("POST")
            .header(header::CONTENT_TYPE, "application/json")
            .header(header::COOKIE, headers[header::COOKIE].clone())
            .body(Body::from(body.to_string()))
            .unwrap()
    }

    fn archive_request(
        headers: &HeaderMap,
        password: &str,
        recovery: &str,
        bytes: &[u8],
    ) -> Request {
        let mut body = Vec::new();
        for value in [password, recovery] {
            body.extend((value.len() as u16).to_le_bytes());
            body.extend(value.as_bytes());
        }
        body.extend_from_slice(bytes);
        Request::builder()
            .method("POST")
            .header(header::COOKIE, headers[header::COOKIE].clone())
            .body(Body::from(body))
            .unwrap()
    }

    #[tokio::test]
    async fn shared_backup_endpoint_downloads_reviews_and_restores_encrypted_workspace() {
        let folder = tempfile::tempdir().unwrap();
        let server = test_server(folder.path());
        let headers = authenticated_headers(&server);
        server
            .db
            .run(|db| {
                db.execute(
                    "UPDATE preferences SET display_name='Synthetic original workspace' WHERE id=1",
                    [],
                )?;
                db.execute(
                    "INSERT INTO comfort_journal(id,title,body,mood,source,created_at,updated_at)
                     VALUES('synthetic-private-entry','Synthetic note','Synthetic private backup sentinel','steady','journal',1,2)",
                    [],
                )?;
                Ok(())
            })
            .unwrap();

        let download = download(
            State(server.clone()),
            json_request(&headers, json!({"password":PASSWORD})),
        )
        .await;
        assert_eq!(download.status(), StatusCode::OK);
        let archive = to_bytes(download.into_body(), backup::ARCHIVE_LIMIT + 2048)
            .await
            .unwrap();
        backup::inspect(&archive, false, PASSWORD).unwrap();
        assert!(archive.starts_with(crate::protection::MAGIC));
        assert!(
            !archive
                .windows(b"Synthetic private backup sentinel".len())
                .any(|part| part == b"Synthetic private backup sentinel")
        );

        let inspected = inspect(
            State(server.clone()),
            archive_request(&headers, PASSWORD, PASSWORD, &archive),
        )
        .await;
        assert_eq!(inspected.status(), StatusCode::OK);
        let inspected: Value =
            serde_json::from_slice(&to_bytes(inspected.into_body(), 4096).await.unwrap()).unwrap();
        let fingerprint = inspected["fingerprint"].as_str().unwrap().to_owned();
        assert_eq!(inspected["encrypted"], true);
        assert_eq!(inspected["includesPcActivity"], false);

        let rejected = inspect(
            State(server.clone()),
            archive_request(&headers, "incorrect synthetic password", PASSWORD, &archive),
        )
        .await;
        assert_eq!(rejected.status(), StatusCode::BAD_REQUEST);
        let error: Value =
            serde_json::from_slice(&to_bytes(rejected.into_body(), 4096).await.unwrap()).unwrap();
        let message = error["message"].as_str().unwrap();
        assert!(!message.contains("incorrect synthetic password"));
        assert!(!message.contains("Synthetic private backup sentinel"));

        server
            .db
            .run(|db| {
                db.execute(
                    "UPDATE preferences SET display_name='Synthetic later workspace state' WHERE id=1",
                    [],
                )?;
                Ok(())
            })
            .unwrap();
        let mut confirmation = archive_request(&headers, PASSWORD, PASSWORD, &archive);
        confirmation.headers_mut().insert(
            HeaderName::from_static("x-tada-restore-confirmation"),
            HeaderValue::from_str(&fingerprint).unwrap(),
        );
        let restored = restore(State(server.clone()), confirmation).await;
        assert_eq!(restored.status(), StatusCode::OK);
        let restored: Value =
            serde_json::from_slice(&to_bytes(restored.into_body(), 4096).await.unwrap()).unwrap();
        let name: String = server
            .db
            .run(|db| {
                db.query_row(
                    "SELECT display_name FROM preferences WHERE id=1",
                    [],
                    |row| row.get(0),
                )
                .map_err(Into::into)
            })
            .unwrap();
        assert_eq!(name, "Synthetic original workspace");

        let recovery_path = folder
            .path()
            .join("recovery-backups")
            .join(restored["recoveryFile"].as_str().unwrap());
        let recovery = backup::read_archive(&recovery_path).unwrap();
        let recovery_summary = backup::inspect(&recovery, false, PASSWORD).unwrap();
        let recovered_workspace = tempfile::tempdir().unwrap();
        let mut recovered_db =
            crate::storage::open(&recovered_workspace.path().join("ta-da.sqlite3")).unwrap();
        backup::restore(
            &mut recovered_db,
            recovered_workspace.path(),
            None,
            &recovery,
            true,
            &recovery_summary.fingerprint,
            PASSWORD,
            PASSWORD,
        )
        .unwrap();
        assert_eq!(
            recovered_db
                .query_row(
                    "SELECT display_name FROM preferences WHERE id=1",
                    [],
                    |row| { row.get::<_, String>(0) }
                )
                .unwrap(),
            "Synthetic later workspace state"
        );
        assert!(recovered_db
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM comfort_journal WHERE id='synthetic-private-entry')",
                [],
                |row| row.get::<_, bool>(0),
            )
            .unwrap());
    }
}

pub(super) async fn protection_status(
    State(server): State<Server>,
    headers: HeaderMap,
) -> Response {
    if !server.authorized(&headers) {
        return problem(StatusCode::UNAUTHORIZED, "Unlock this workspace first.");
    }
    match server.db.protection_status() {
        Ok(primary) => Json(serde_json::json!({"primary":primary})).into_response(),
        Err(message) => problem(StatusCode::BAD_REQUEST, &message),
    }
}

pub(super) async fn upgrade(State(server): State<Server>, request: Request) -> Response {
    use axum::extract::FromRequest;
    let guard = match check(&server, request.headers()) {
        Ok(guard) => guard,
        Err(error) => return error,
    };
    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Upgrade {
        password: Secret,
        confirmed: bool,
    }
    let Ok(Json(input)) = Json::<Upgrade>::from_request(request, &server).await else {
        return problem(
            StatusCode::BAD_REQUEST,
            "Review migration and enter the recovery backup password.",
        );
    };
    if !input.confirmed {
        return problem(StatusCode::BAD_REQUEST, "Confirm the database migration.");
    }
    match blocking(guard, move || server.db.upgrade(&input.password)).await {
        Ok(recovery) => Json(serde_json::json!({"recoveryFile":recovery})).into_response(),
        Err(error) => error,
    }
}
