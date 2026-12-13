# Privacy Overview

This technical overview describes the current TA-DA candidate and is not a final legal privacy notice. It must be reviewed against the exact package and operating jurisdictions before public distribution. Ordinary support is planned through GitHub Issues after the repository opens. Private vulnerability reports require GitHub's feature to be enabled first; it is not currently active.

## Local Windows Standalone workspace

The Windows desktop app stores its Standalone workspace in the current Windows user's app-local data area. New primary and PC Activity databases use SQLCipher; their keys are wrapped with current-user DPAPI. Legacy databases can remain plaintext until an explicit protected migration is confirmed. Encryption at rest does not protect data while the account/app is unlocked or compromised.

## Connected Workspace and PWA

Connected Workspace sends supported records to the server origin explicitly configured by its owner. The server stores one shared workspace and uses SQLCipher when configured with a host-only database key. The running server and authorized workspace users can read its data; this is server-side encryption, not end-to-end encryption. The current server is not a hosted multi-user service and must not be shared among unrelated users.

The PWA caches static app-shell assets. Authenticated API responses and private media are not service-worker cached. Clearing browser site data can remove local preferences and a device identity pin; it does not delete server records.

## Private records, media, exports, and backups

Journals, moods, reflections, notes, and personal media are stored in the workspace. New password-protected `.tada` archives use authenticated encryption. Exports and downloaded or printed files may contain readable plaintext; users control where those copies go. Older media files and pre-migration workspaces may not inherit SQLCipher protection until an explicit migration completes.

## Optional PC Activity

PC Activity is Windows-only and starts off. When enabled, it records normalized application names and active/idle intervals in a separate local database. It does not record keystrokes, clipboard, window titles, browsing history, screenshots, messages, or document contents. It is not sent to the shared workspace.

## Optional Little Genie

Little Genie is an optional shared-PWA feature. It sends a prompt only after a direct user request. Selected tasks or study goals are attached only after a preview and one-time approval. Journals, moods, reflections, PC Activity, and private notes are not automatically included. The Gemini credential stays on the backend, and chat is not persisted as workspace history. Google handles submitted content under its terms; eligibility and quotas can change. TA-DA cannot ensure an operator's Google project has no billing arrangement, so keep AI disabled unless the operator verifies account eligibility.

## Network, reminders, and hosting

The Windows app does not open a public network port or configure hosting. Remote Connected Workspace use requires HTTPS. Windows reminder delivery depends on the desktop process and Windows notification settings; the app does not guarantee delivery while the process is stopped. PWA in-app reminders are not web push and are not guaranteed after the browser is closed.

TA-DA does not operate a hosted workspace, account service, analytics platform, or public website. This review did not perform an independent network-traffic audit.
