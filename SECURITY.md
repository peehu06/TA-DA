# Security Policy

This policy is for the planned public repository `peehu06/TA-DA`. GitHub private vulnerability reporting is the selected route but is not active because the repository does not exist yet. The owner must enable and verify it before opening the repository. No email contact is invented here.

## Reporting a vulnerability

Do not post credentials, access tokens, exploit instructions, workspace files, personal records, or unredacted logs in a public issue. Before the repository opens, the owner must enable GitHub private vulnerability reporting and publish a response policy. If no private route is shown on the eventual repository, wait for one rather than disclose details publicly.

## Scope and limits

Security claims must be checked against the exact release and platform. Windows DPAPI protects database keys for the current Windows user; it does not protect an unlocked or compromised account. The shared server uses server-side SQLCipher encryption, not end-to-end encryption. The current shared workspace is not designed for unrelated public users. Little Genie sends explicit prompts to Google Gemini when enabled. See [Privacy](PRIVACY.md) and [Architecture](docs/ARCHITECTURE.md).

## Release verification

Unsigned installers are not trusted public downloads. Checksums prove file identity only; they do not establish publisher identity or SmartScreen reputation. Do not disable Windows security protections to install TA-DA.
