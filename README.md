# TA-DA

<p align="center"><img src="public/brand/tada-mark.svg" alt="TA-DA moon and stars emblem" width="120" height="120"></p>

**Your little universe of growth.** TA-DA brings planning, focus, learning, reflection, and personal growth into a calm workspace.

> Publication candidate only. The source snapshot is prepared for review and has not been published. Public use of the TA-DA name is blocked pending resolution of a potentially conflicting existing productivity PWA; see [known limitations](docs/LIMITATIONS.md). No trademark clearance is claimed.

## What TA-DA includes

The application has fourteen core areas:

1. My Universe
2. TA-DA Tasks
3. Reminder Center
4. Moonlight Meditation
5. Dreamscape
6. Little Star
7. Study Galaxy
8. Skill Constellation
9. Star Garden
10. Tiny Rituals
11. My 30-Day Plan
12. My Journey
13. PC Activity
14. Settings

Four appearance themes are available: Midnight Universe, Lavender Daydream, Enchanted Forest, and Peach Sunset. Little Genie is optional; all other application features work without AI.

## Platforms and workspace modes

- **Windows desktop:** Tauri 2 with a local Standalone workspace. New Windows databases use SQLCipher, with keys protected by the current Windows user's DPAPI.
- **Installable web app:** the shared React interface can be installed as a PWA on supported browsers and devices. Record operations require an owner-managed Connected Workspace server; TA-DA does not provide hosted accounts or public sync.
- **Connected Workspace:** a Rust server and authorized clients share one private workspace. This is a single-owner/shared-key model, not isolated accounts for unrelated public users.

## Technology and architecture

React, TypeScript, Vite, Zustand, Rust, Tauri 2, SQLite with SQLCipher, Axum for the optional shared server, and a service worker for the PWA shell. React views use the typed storage and state layers; Rust owns native validation, migrations, and parameterized SQLite access. Migrations are append-only.

The Windows installer is unsigned and is not included in this source snapshot. A private beta tester reported a Microsoft Defender SmartScreen warning for the installer. Do not treat it as a public download or bypass Windows protections. Public distribution remains paused pending name clearance and a trusted signing path; see [known limitations](docs/LIMITATIONS.md).

## Privacy boundaries

Windows Standalone data is stored locally. Connected records go only to the server origin configured by the workspace owner. Little Genie sends a prompt to Google Gemini only after an explicit user action; selected application context requires a separate on-screen approval. Journals, mood records, and private reflections are not automatically sent. The AI feature is optional and may be unavailable when provider quotas are exhausted or an operator has not configured an eligible free-tier account.

Read [privacy](PRIVACY.md) and [architecture](docs/ARCHITECTURE.md) before connecting a workspace or enabling an AI provider. The current shared server is not designed for unrelated public users. The PWA does not provide guaranteed background notifications or sync while offline.

## Screenshots and downloads

No screenshots, installers, hosted app links, or binary releases are included. Existing development screenshots have not been cleared for publication. There is no approved public download or hosted PWA URL.

## Development setup

Prerequisites and isolated test guidance are in [Development setup](docs/DEVELOPMENT.md). Install locked dependencies with `npm ci`, then run:

```powershell
npm run format:check
npm run typecheck
npm test
npm run build
npm run build:web
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo test --manifest-path src-tauri/Cargo.toml --locked
cargo test --manifest-path src-tauri/Cargo.toml --locked --no-default-features --features sync-server --lib
cargo build --manifest-path src-tauri/Cargo.toml --locked --no-default-features --features sync-server --bin ta-da-sync
```

Run development commands only with synthetic data and an isolated workspace. No CI result, download count, Store listing, public website, or release is claimed. Previous local checks are recorded in [known limitations](docs/LIMITATIONS.md); GitHub Actions has not run for this candidate.

## Contributions and support

Contribution and support routes are not active until repository creation and moderation settings are reviewed. The prepared [contribution guide](CONTRIBUTING.md), [security policy](SECURITY.md), and [support guide](SUPPORT.md) explain how to report issues safely. Never put databases, backups, credentials, private records, or identifying screenshots in a public issue.

## License and third-party components

The root [MIT License](LICENSE) applies to original TA-DA application code and project-created artwork. It permits use, copying, modification, redistribution, sublicensing, and commercial use subject to the license terms and disclaimer. Third-party components and assets retain their own licenses and notices; MIT does not replace them or grant trademark rights. See [third-party notices](THIRD_PARTY_NOTICES.md), the machine-readable [npm SPDX inventory](docs/licensing/npm.spdx.json), and the [Rust dependency inventory](docs/licensing/rust-dependency-inventory.json).

## Roadmap

- Resolve the product-name review and complete applicable source-publication approvals.
- Continue Microsoft Store packaging and certification work.
- Improve Android and iPhone PWA use without claiming unsupported background delivery.
- Design hosted multi-user service only after independent accounts, tenant isolation, authentication, rate limits, privacy review, and recovery are implemented and verified.
- Prepare an official website after its content and privacy disclosures are approved.

This is a source-only review candidate. No repository, website, installer, or binary has been published.

## Stage 11E.2 multi-user foundation (experimental)

A separate local synthetic-data prototype is included at [experiments/stage-11e2-prototype](experiments/stage-11e2-prototype/). It is a development harness only: its two sign-in identities are fictional, SQLite data is plaintext, PostgreSQL row-level security has not been verified, and it is not integrated with the installed application. Follow the isolated setup and limitations in the [Stage 11E.2 report](docs/stage-11/stage-11e/stage-11e2-multi-user-prototype.md). Never use personal data or expose the loopback service to a network.
