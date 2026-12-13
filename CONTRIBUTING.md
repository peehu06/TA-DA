# Contributing to TA-DA

This guide is prepared for a future repository. Contributions are not open until the product-name concern is resolved, repository settings and support routes are verified, and a monitored maintainer review process is in place.

## Before opening an issue or pull request

- Use synthetic data and a disposable workspace only.
- Never attach a database, SQLite sidecar, backup, recovery key, API key, workspace key, journal, mood record, private media, or screenshot containing personal information.
- Describe new network traffic, data collection, dependencies, permissions, assets, and licenses.
- Preserve SQLCipher, DPAPI, encrypted backup, authenticated media, and opt-in privacy boundaries.
- Do not add paid services, telemetry, ads, automatic AI requests, or automatic task/schedule changes.

## Development checks

Use the lockfiles. Run the commands in [Development](docs/DEVELOPMENT.md). Keep migrations append-only. Rust owns persistence validation and parameterized SQL; React should use the typed storage service and state store.

## Review process

Maintainers must review code, workflows, migrations, dependencies, assets, and privacy changes before merge. A pull request does not authorize release signing or publication. Security reports must follow [SECURITY.md](SECURITY.md), not a public issue.
