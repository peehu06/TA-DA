# TA-DA Stage 11E.2 — Local multi-user workspace prototype

**Status:** Local synthetic prototype implemented; task/API/client automated checks passed. Existing desktop and shared-server regressions passed with one test thread. The default parallel desktop test run exposed an unresolved SQLCipher initialization finding documented below. This is not production authentication, a cloud deployment, PostgreSQL RLS verification, or an addition to the installed TA-DA app.

**Product and release:** TA-DA branding and the free/₹0 constraints are unchanged. Public distribution remains paused pending name clearance. No provider project, account, remote, hosted service, public listener, or billing configuration was created.

## Scope and isolation

The prototype is a separate Rust crate and React client at `experiments/stage-11e2-prototype/`. It does not modify the Tauri application, production shared server, PWA, or SQLite migrations `001–019`. It has its own versioned migration at `experiments/stage-11e2-prototype/backend/migrations/001_multi_user_task_foundation.sql`.

PostgreSQL 19 was present and listening on loopback, but a read-only connection to its `postgres` database was refused because the process had no password. No local database was enumerated or changed, no credentials were requested, and no database was created. The working prototype therefore uses bundled SQLite and explicit Rust-side authorization. **This does not establish PostgreSQL row-level security (RLS).** No Postgres policy was applied or tested.

Synthetic SQLite data is plaintext and belongs only in the fixed repository path `target/stage11e2-synthetic-data/`; there is no data-path environment override. The server refuses any other directory, a path containing the known live-workspace/shared-server/release markers, an unmarked non-empty directory, a mismatched marker, an unexpected file, or a directory whose canonical path differs from the dedicated target path. It rejects symbolic links and Windows reparse points for the data directory, marker, database and sidecars before opening the database. It creates an explicit synthetic marker and one synthetic database. Never place personal records there. The root `target/` ignore rule excludes this data and the isolated build outputs. These checks protect against accidental path reuse; they do not defend against a malicious local process racing filesystem operations.

The Stage 11D.3 publication snapshot was not opened or changed. The installed application, production workspace, encryption keys, recovery archives, installers, release tags, and private beta package were not accessed. No existing records were imported. Little Genie and external AI are not connected.

## Architecture

```mermaid
flowchart LR
  Browser[React synthetic client\n127.0.0.1:4192] -->|same-origin fetch via Vite proxy| API[Axum debug server\n127.0.0.1:4193]
  API --> Guard[Cookie session + centralized membership check]
  Guard --> SQLite[(Isolated synthetic SQLite\nversioned migration)]
  SQLite --> Tenant[Workspace-scoped rows\ncomposite FKs + revisions + receipts]
```

The client uses existing repository React, TypeScript, Zustand, Vite, React Testing Library, Vitest, Lucide, and locally bundled DM Sans/Fraunces packages. It is a separate Vite app with a same-origin `/api` proxy. Views call the typed HTTP storage service through the prototype's Zustand adapter; SQL and authorization stay in Rust. It does not import the production storage adapter or become an installed route. A future backend can keep this HTTP/domain-record contract while replacing identity or database internals; no hosted provider adapter is implemented yet.

The API uses Rust, Axum, Tokio, `rusqlite` with bundled SQLite, Serde, UUID v4, and the existing locked SHA-256 crate. SQLite calls are parameterized. The service binds a fixed `127.0.0.1:4193`; the client binds fixed `127.0.0.1:4192`. Host validation accepts only those two loopback hosts. Mutations with an Origin header accept only those corresponding HTTP loopback origins. API replies use `Cache-Control: no-store`; Vite and the API are development-only.

The single test migration creates:

- Synthetic users and profiles, workspaces, owner memberships, and session metadata.
- Task categories, tasks, and subtasks.
- Append-only per-workspace record revisions and payload-free idempotency receipts.
- Media ownership metadata and bounded image bytes.

Stable UUIDs identify synthetic users/workspaces and new domain records. Every task, category, subtask, revision, receipt, and media row is tenant scoped. Composite foreign keys include `workspace_id` so SQLite itself rejects a task-to-category, subtask-to-task, or media-to-task association across workspaces. Indexes support active task lists, task subtasks, sessions, receipts, and media lookups.

Migration 001 runs inside a SQLite transaction. Its source checksum and version are recorded in `schema_migrations`; reapplication is a no-op only when the recorded name/checksum matches. A mismatched applied migration fails closed. The migration tests cover rollback of partial DDL, repeat application, and close/reopen persistence. The production SQLite migration history remains unchanged.

## Synthetic authentication limitations

Only the two fictional identities `synthetic-a` and `synthetic-b` exist. The sign-in route accepts an identity label and has no password. It is a test harness, not proof of user authentication. Two separate sessions for User A model two devices.

`POST /api/dev/session` is compiled only with Rust debug assertions. The standalone release executable returns an error before opening data or binding a port. A release build was produced and run to verify this refusal. Do not use the debug harness on an untrusted device or expose it beyond loopback.

The debug server issues a 30-minute `HttpOnly; SameSite=Strict` cookie. Only a SHA-256 hash of the synthetic token is stored in the sessions table; logout sets `revoked_at`, and the API rejects revoked, expired, absent, or invalid sessions. `Secure` is not set because this local-only demo uses plain HTTP on loopback. Production requires real provider-managed identity, TLS, account recovery and verification, session/device revocation, abuse controls, CSRF protections, and audited deletion flows. No user-selectable role, membership mutation, or admin endpoint is exposed.

## Workspace authorization

Every protected route resolves the principal from the cookie, then calls the shared `authorize` function to load an active membership and its role. The current prototype uses one automatically selected workspace per synthetic identity. The request schemas deny unknown fields; `workspaceId`, actor, role, owner, and database path are never accepted as write authority. Record queries are scoped by the authenticated member's workspace and stable record ID. Writes require an owner/editor membership; no viewer is seeded.

User A owns “Nova A Workspace”; User B owns “Sol B Workspace”. They start empty. User A's task lookup by User B returns the same `404` as a missing task. This avoids confirming that another tenant's record exists. Membership creation and workspace-admin routes do not exist. A forged workspace field fails request deserialization, and direct composite-FK tests reject cross-workspace references.

This authorization is enforced by the application and SQLite schema, not by RLS. Anyone with process-level database access can read or change the local synthetic database. This is acceptable only for fictional test records and is a production blocker for a shared database design.

## Task API and synchronization behavior

All routes below are under `http://127.0.0.1:4193` (or proxied by the Vite client on port 4192):

| Method and route                              | Behavior                                                           |
| --------------------------------------------- | ------------------------------------------------------------------ |
| `POST /api/dev/session`                       | Debug-only sign-in as `synthetic-a` or `synthetic-b`               |
| `GET /api/session`, `DELETE /api/session`     | Read or revoke the active synthetic session                        |
| `GET /api/workspaces`                         | List only the current user's active memberships                    |
| `GET /api/categories`, `POST /api/categories` | List/create categories; duplicate slugs return a conflict          |
| `GET /api/tasks`, `POST /api/tasks`           | List/create active tasks in the server-selected workspace          |
| `GET /api/tasks/:id`, `PATCH /api/tasks/:id`  | Read/update an authorized task                                     |
| `POST /api/tasks/:id/complete`                | Complete or reopen with an expected revision                       |
| `DELETE /api/tasks/:id`                       | Write a deletion tombstone; no physical removal                    |
| `GET/POST /api/tasks/:id/subtasks`            | List/create subtasks of an authorized active task                  |
| `PATCH/DELETE /api/subtasks/:id`              | Update/delete a workspace-owned subtask                            |
| `GET /api/sync?after=<sequence>`              | Return up to 500 authorized change metadata entries after a cursor |
| `POST /api/media`                             | Upload a bounded PNG, JPEG, or WebP byte sequence                  |
| `GET/DELETE /api/media/:uuid`                 | Read/delete a media object in the active workspace                 |

Task title is 1–120 characters, description at most 2,000 characters, priority is `low`, `normal`, or `high`. Category and subtask references are checked against the same workspace. Media is limited to 1 MiB and must match a PNG/JPEG/WebP leading signature and declared MIME type; it is stored as a SQLite BLOB with a SHA-256 integrity value. The API accepts opaque UUIDs only and never accepts a filesystem path or filename. Deleted media loses its payload and retains a tombstone.

Each mutation supplies a UUID `operationId`. The server hashes the typed request with SHA-256, then records `(workspace, actor, operationId, requestHash, entity, resultingRevision)` in the same transaction as the change. An identical retry returns the original entity identity without a second write. Reusing an operation ID with a different request returns `409`. Receipts do not store submitted task text or credentials.

Task/subtask mutations require `expectedRevision`. The server rejects a stale revision with `409`, returns the current revision, and includes current task content only when it is in the caller's own authorized workspace. Concurrent updates serialize in SQLite: one update wins and the stale writer receives a conflict. Delete is a revisioned tombstone. Other clients refresh the task list and/or poll the revision cursor. There is no realtime push, offline write queue, automatic import, or background sync.

## Client demonstration

The Dreamy Celestial lab client demonstrates synthetic sign-in, active workspace identity, task creation/editing/completion/reopening/deletion, category creation, subtask completion updates, explicit refresh, conflict display, and sign-out. On sign-out or identity change it aborts all in-flight record fetches/mutations and clears task/category/subtask state and editor drafts; generation checks ignore late successes and errors from the previous identity. Sign-in buttons wait for sign-out completion so an older logout cannot race the next account's cookie. A failed server sign-out is explicitly reported. The editor saves against the revision captured when editing began, including after an explicit refresh; a refreshed revision cannot silently authorize an older draft.

The UI is visually styled for the TA-DA design, but it is experimental and not the production app. No production mode or existing Standalone/Connected Workspace mode was changed. No browser profile, mobile device, or installed TA-DA app was opened. Client behavior has React/jsdom tests, and real HTTP requests were exercised through the development client's Vite proxy. The production client bundle was built separately. Browser interaction, visual, physical-device and the normal desktop entry-point checks remain unverified; the prototype is not reported as a completed installed-app UI feature.

## Local run procedure

From `<repository-root>` in one PowerShell or VS Code terminal, start the debug-only API:

```powershell
$env:CARGO_TARGET_DIR = Join-Path (Get-Location) 'target/stage11e2-prototype-rust'
cargo run --manifest-path experiments/stage-11e2-prototype/backend/Cargo.toml --offline --locked
```

It binds only `127.0.0.1:4193` and creates/uses the guarded `target/stage11e2-synthetic-data/` directory. This procedure reuses the isolated compiled dependencies; no data-directory environment override is supported. The existing root `node_modules` and offline Cargo dependency cache are prerequisites; no provider key, account or credentials are needed.

In a second terminal, start the development client:

```powershell
npm --prefix experiments/stage-11e2-prototype/client run dev
```

Open `http://127.0.0.1:4192/`. For a two-device simulation, use two separate browser profiles, sign both in as User A, create a task in one, and press **Refresh from server** in the other. Use another profile for User B; User B must not see A's records. Close both terminal processes with `Ctrl+C` when finished. The prototype is not exposed on LAN or the internet.

Optional human verification (not executed here):

1. Sign in as A. Create a category and a fictional task, edit its description/category/priority, add a subtask and toggle its completion. Complete and reopen the task.
2. Sign in as A in a second independent browser profile. Refresh to retrieve the same task and revision; edit it there. This simulates two sessions, not two physical devices.
3. Begin editing on the first client, change the same task from the second, then save the older draft on the first. Expect a conflict notice and the latest server copy; repeat with an explicit refresh while editing to verify the old draft still uses its original revision.
4. Sign in as B in a third independent profile. A's records must be absent. The automated API tests cover manipulated IDs and foreign references that the interface does not offer.
5. Delete the task as A and refresh the second A client. It disappears from active lists; its tombstone remains in authorized change metadata. Sign out and switch to B; records and drafts must clear.
6. Stop both processes with `Ctrl+C`. There should be no listener on 4192 or 4193. Do not use personal records or images in this demo. Media authorization and duplicate operation retries are covered by the backend tests; a full media or retry interface is not provided.

## Verification results

Checks run on 2026-12-12 and 2026-12-13 (Asia/Kolkata) against the isolated candidate and current source:

| Check                                | Result                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prototype Rust formatting            | `cargo fmt --manifest-path experiments/stage-11e2-prototype/backend/Cargo.toml --all -- --check` — passed.                                                                                                                                                                                                                                                                                                    |
| Prototype backend tests              | `cargo test --manifest-path experiments/stage-11e2-prototype/backend/Cargo.toml --offline --locked` — 18 passed, 0 failed. Covers migration rollback/restart, workspace scoping, role downgrade/removal, task lifecycle, subtasks, idempotency, concurrent revision conflicts, session expiry/revocation, media boundaries, sync, and input guards.                                                           |
| Prototype release build              | `cargo build --release --manifest-path experiments/stage-11e2-prototype/backend/Cargo.toml --offline` — passed. Running the resulting binary exited 1 with the expected message that the synthetic harness is disabled in release builds.                                                                                                                                                                     |
| Prototype client typecheck           | `npm --prefix experiments/stage-11e2-prototype/client run typecheck` — passed.                                                                                                                                                                                                                                                                                                                                |
| Prototype client tests               | `npm --prefix experiments/stage-11e2-prototype/client run test` — 4 passed. Covers clearing records and drafts on account switch, ignoring late task/subtask/mutation success or error responses, and retaining the original edit revision after refresh with safe conflict handling.                                                                                                                         |
| Prototype client production build    | `npm --prefix experiments/stage-11e2-prototype/client run build` — passed; Vite emitted the isolated client into its ignored `dist/` directory.                                                                                                                                                                                                                                                               |
| HTTP smoke, API and Vite proxy       | `node experiments/stage-11e2-prototype/scripts/http-smoke.mjs` and the same command with `TA_DA_STAGE11E2_API_ORIGIN=http://127.0.0.1:4192` — both passed. Each exercised startup, A sign-in, task creation/list, B's 404 isolation, and logout revocation. Both local processes were stopped afterward.                                                                                                      |
| Existing application frontend checks | `npm run format:check`, `npm run typecheck`, `npm test`, `npm run build`, and `npm run build:web` passed in this verification cycle: 179 tests across 35 files passed; desktop frontend and PWA bundles built. Vitest emitted a jsdom `requestAnimationFrame is not defined` console error through `src/components/ui/dialog.tsx`, but exited successfully. That test-environment warning was not fixed here. |
| Existing desktop Rust formatting     | `cargo fmt --manifest-path src-tauri/Cargo.toml --check` — passed.                                                                                                                                                                                                                                                                                                                                            |
| Existing desktop Rust tests          | `cargo test --manifest-path src-tauri/Cargo.toml --offline --locked -- --test-threads=1` — 123 passed, 0 failed, exit 0 (549.53s). Log: `target/stage11e2-desktop-regression.log`. See the parallel-run finding below.                                                                                                                                                                                        |
| Existing shared-server Rust tests    | `cargo test --manifest-path src-tauri/Cargo.toml --no-default-features --features sync-server --offline --locked -- --test-threads=1` — 132 passed, 0 failed, exit 0 (373.13s). Log: `target/stage11e2-shared-regression.log`.                                                                                                                                                                                |
| PostgreSQL RLS                       | Not tested. PostgreSQL rejected the read-only connection without a password; no credentials were supplied and no database was changed.                                                                                                                                                                                                                                                                        |

The client was exercised through its actual same-origin Vite proxy and the API over loopback; no browser automation, mobile-device, hosted-server, or visual inspection claim is made. Both prototype listeners were stopped and the absence of listeners on 4192/4193 was checked. Prototype TypeScript/CSS/HTML/JSON/script formatting and the HTTP smoke script's `node --check` also passed. These SQLite prototype results do not establish PostgreSQL RLS behavior. The existing application regression results only validate the code and tests listed above; they do not verify a hosted multi-user deployment.

Native regression setup used the existing portable Strawberry Perl with process-scoped `PATH` and `OPENSSL_SRC_PERL`. The interrupted isolated native build restarted vendored OpenSSL; that duplicate build was stopped and the existing `src-tauri/target` development artifacts were reused. The production dependency lockfile, system PATH and Windows security settings were not changed. Rust emitted existing unused-code and OpenSSL debug-symbol (`LNK4099`) warnings; the serial commands exited 0. Logs contain only synthetic test diagnostics.

**Parallel-run finding:** Before the serial rerun, the default desktop test harness reported SQLCipher `sqlcipher not initialized` errors and failures in `academic::tests::encrypted_academic_crud_sessions_completion_and_metadata` and `academic::tests::two_connections_reject_stale_writes_and_replay_receipts_survive_reopen`. That run was interrupted after those failures; no aggregate pass count is claimed for it. Both tests and all other desktop tests passed in the completed serial run. This is consistent with a concurrency-sensitive initialization problem, but its cause was not conclusively established or repaired here. The serial pass does not establish that concurrent initialization is safe. Track it as a separate native stabilization concern before production multi-user integration; no production source was changed to hide or suppress it.

## Known limitations and security findings

- **PostgreSQL RLS: not tested.** Local PostgreSQL rejected unauthenticated read-only access; no password was supplied and no database was created.
- **Native test concurrency:** the two default parallel desktop failures above remain unresolved even though the full serial desktop/shared suites passed.
- SQLite application-level authorization is not a defense against another local process or database file access. Synthetic SQLite is plaintext by design and must never contain personal information.
- Sign-in is identity selection, not authentication. There is no password, email verification, recovery, signup, invitation, multi-workspace picker, account deletion or real provider identity.
- The fixed loopback HTTP server and synthetic debug route are not suitable for a hosted service. The production executable intentionally refuses to start.
- Media is a minimal local BLOB foundation; it is not encrypted, virus scanned, image-decoded, quota-managed, or backed up. Only byte size, declared MIME, leading file signature, scoped ownership and UUID path handling are checked.
- Sync is explicit list refresh plus cursor polling. No websocket/realtime, offline queue, conflict-resolution UI beyond safe refresh, or network retry scheduler is implemented.
- The API deduplicates identical operation IDs and rejects changed replays; the lab UI does not provide a receipt lookup/retry workflow for uncertain network outcomes. An aborted HTTP request may already have committed. Do not treat cancellation as a database rollback.
- No Postgres schema, RLS policy, object storage, account-provider adapter, API gateway, cloud transfer, PWA session, hosting, or app integration is implemented.
- The user's stated use-purpose, no-payment/signup, email recovery, backup, data residency, and age-eligibility gates from Stage 11E.1 remain unresolved. No provider was selected or provisioned.

## Source files and preserved boundaries

Created under `experiments/stage-11e2-prototype/`:

- `.gitignore`.
- `backend/Cargo.toml`, `backend/Cargo.lock`, `backend/src/main.rs`, `backend/src/lib.rs`, and `backend/migrations/001_multi_user_task_foundation.sql`.
- `client/package.json`, `client/index.html`, `client/tsconfig.json`, `client/vite.config.ts`, `client/vitest.config.ts`, `client/src/main.tsx`, `client/src/storage.ts`, `client/src/main.test.tsx`, and `client/src/style.css`.
- `scripts/http-smoke.mjs`.

This report is the implementation record. The existing prototype plan receives only a dated progress note pointing here. The repository's pre-existing modified/untracked application, publication and licensing files were retained; no commit, tag, remote or publication was created. Existing application source and local migrations were not edited by this stage. Build outputs and fictional records are generated under ignored development paths. The `src-tauri/target` development cache was reused for regression checks; no installer or release artifact was rebuilt or opened.

## Stage 11E.3 recommendation

Do not move to real accounts or data yet. The next gate should first establish a disposable local PostgreSQL 19 database and a least-privileged non-owner test role using owner-supplied local credentials or a separately authorized isolated setup. Then implement an independent append-only Postgres migration set and test actual RLS for every read/write operation, membership changes, views/functions and private media policy with at least two synthetic users. Keep SQLite results as application-level coverage only. Stop before any hosted project, billing details, real user, personal record transfer or public deployment until a qualifying provider and its eligibility, recovery, residency and price terms are separately confirmed.
