# Development setup

## Prerequisites

- Node.js 24 or a compatible supported Node release and npm.
- Rust stable with the Windows MSVC target and `rustfmt`.
- Windows C++ Build Tools for Tauri desktop dependencies.
- WebView2 Runtime for the Windows app.
- Perl and OpenSSL build prerequisites required by vendored OpenSSL/SQLCipher on Windows. Do not change machine-wide PATH or security policy to satisfy a local build.

The review workflow pins Rust 1.100.1. Update that version deliberately after validating the Windows build. The PWA uses the same frontend source but requires a running, configured Connected Workspace server for record operations. TA-DA does not supply hosted accounts or servers.

## Install dependencies

```powershell
npm ci
```

Use `Cargo.lock` and the npm lockfile. Do not run development commands against the installed production workspace. Use an isolated test profile and synthetic data.

## Checks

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

This source candidate includes the replacement artwork and native icons at the referenced paths. Its check history and outstanding limits are recorded in [known limitations](LIMITATIONS.md). Do not stub or remove any artwork test to make checks pass.

This remediation candidate supplies new vector art and generated app-platform icons. Validate them with `node scripts/artwork/verify-assets.mjs` and check local Markdown links with `node scripts/artwork/verify-doc-links.mjs`. To regenerate on a fresh sanitized copy that has none of the asset output directories yet, run:

```powershell
node scripts/artwork/generate-assets.mjs
```

The generator refuses to overwrite an existing asset directory/file. It uses the lockfile-installed local Tauri CLI and writes only inside the candidate. Do not run it against a working copy containing the original assets.

## Run modes

`npm run dev` starts the Vite UI. `npm run tauri dev` starts the Windows desktop application and can create a workspace; only run it with an explicitly isolated synthetic app-data directory. The shared server command is listed in [Connected Workspace](ARCHITECTURE.md); set a disposable data directory, test-only access key, distinct port, and web directory first. Never use production credentials, a private server, or real workspace records for development.

The repository has no public CI result yet. The proposed workflow runs checks only; it does not sign, package, upload, or publish a release.
