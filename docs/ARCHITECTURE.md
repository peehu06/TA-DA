# TA-DA architecture

This document describes the current application, not a future hosted service.

```mermaid
flowchart LR
  UI[React + TypeScript pages] --> Store[Zustand state]
  Store --> Typed[Typed storage services]
  Typed -->|Tauri IPC| Native[Rust Tauri commands]
  Native --> Local[(Windows SQLCipher workspace)]
  Typed -->|authenticated HTTPS API| Server[Rust Axum shared server]
  Server --> Shared[(One shared SQLCipher workspace)]
  Server --> Gemini[Optional Google Gemini API]
  Native --> DPAPI[Current-user Windows DPAPI]
  Worker[PWA service worker] --> Static[Static shell and chunks only]
```

## UI and persistence

React, TypeScript, and Vite provide the desktop and browser interfaces. Pages use Zustand state and typed services. In Windows Standalone mode, the service calls Tauri commands. Rust validates inputs, runs parameterized SQL, and applies append-only SQLite migrations. Related writes use transactions. Native commands are scoped by Tauri capabilities.

In Windows Connected mode, supported typed operations go through the authenticated Rust client to the shared server. Unsupported operations fail instead of silently falling back to the local database. A Standalone workspace and Connected workspace are separate.

## Encryption and recovery

New Windows primary and PC Activity databases use SQLCipher. Separate keys are wrapped for the current Windows account with DPAPI. The server database uses SQLCipher with a host-only key file. The server and authorized workspace users can read records while operating the shared service; this is encryption at rest, not end-to-end encryption.

Password-protected `.tada` archives use authenticated encryption and Argon2id key derivation. Restore replaces its selected destination; it does not merge. A legacy database may remain plaintext until the owner confirms its protected migration. Keep separate verified backups and do not copy DPAPI key files to another user/device expecting them to unlock.

## Connected Workspace and PWA

The PWA contains the same React routes and talks to the configured Rust server. A browser session uses an HttpOnly cookie. Windows keeps its authenticated session in the native client. The service worker caches the static app shell and emitted assets, but not authenticated API responses or private media. PWA records require a running, reachable server.

The current server serves one shared workspace. It does not implement independent user databases, multi-tenant authorization, or a managed public account service. Do not expose it for unrelated users. Public hosting requires separately verified identity, workspace/storage isolation, quotas, abuse protections, recovery, and privacy processes.

## Protected media

New uploaded Dreamscape images, reading covers, hobby images, and certificate attachments are stored as database blobs and inherit SQLCipher at rest when the database is encrypted. Authenticated server routes gate private media. Older legacy media files can remain outside the encrypted database until an explicit migration. Browser memory, exports, screenshots, downloads, and OS caches are outside the database encryption boundary.

## Little Genie

Little Genie is optional and available through the connected PWA server. Requests are user-started. Selected tasks or study goals require an on-screen preview and one-time approval. Sensitive journals, moods, reflections, PC Activity, and private notes are not automatically attached. The Gemini key is held and used by the backend, not sent in the frontend bundle. AI responses are suggestions; they do not write tasks or schedules. Chat is not persisted as workspace history. Provider eligibility, data handling, and quota rules can change.

## Timers and reminders

Focus and meditation timers use persisted timestamps and reconcile when the app opens or resumes. Windows reminders use the native Rust scheduler and Windows notifications; process-stop delivery is not guaranteed. Browser reminder states are in-app and are not web push.

## Migrations

Database migrations live in `src-tauri/migrations` and are ordered append-only. The source snapshot contains migrations 001–019. Tests use temporary synthetic databases; do not point development commands at a live app-data folder.
