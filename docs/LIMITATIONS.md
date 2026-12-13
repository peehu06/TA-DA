# Known limitations and verification status

This is a source-only publication candidate. It is not a public release. The product-name review below is a publication blocker.

## Publication blocker: product name

Public use of **TA-DA** is on hold pending a proper trademark/name review or a product rename. Public search surfaced an existing open-source “Ta-Da!” PWA with a closely related focus, timer, reflection, and personal-growth/productivity purpose, along with other TA-DA/Ta-da task products. This is a material naming concern, not a finding of infringement or a legal conclusion. No formal trademark clearance was completed.

The affected identity is not limited to one image. It includes `src/assets/branding/tada-wordmark.svg`, `src/assets/branding/tada-wordmark-light.svg`, `src/assets/branding/tada-app-icon.svg`, `src/assets/branding/tada-maskable-icon.svg`, `src/assets/branding/tada-monochrome.svg`, `src/assets/branding/tada-small.svg`, `public/brand/tada-mark.svg`, generated native/PWA icons, user-visible `TA-DA` product names, and package/application metadata. A rename would need a planned, reviewed update across these assets and identifiers while preserving data and database compatibility. The generic moon-and-stars visual motif alone was not identified as a copied work.

No exact “Moonrise Spark” result surfaced in the limited public web search, but that is not a complete trademark search. The official [USPTO trademark search](https://tmsearch.uspto.gov/search/) describes its database and search process; no clearance search across jurisdictions, related marks, goods/services, or design marks is claimed here.

## Product and platform limits

- The Windows x64 installer is unsigned and has triggered a user-reported SmartScreen warning. Checksums establish file identity, not publisher trust. Do not publish it as a public download or advise users to bypass SmartScreen.
- Public binary distribution remains blocked pending package-specific SBOM and notice review, redistribution-rights review for bundled runtimes, signing, certification, installation testing, and release approval. No installer or executable is included here.
- The current Connected Workspace is one shared workspace, not an isolated multi-user service. No hosted account service is operated. Do not expose the shared server publicly.
- Windows desktop is Windows-only. Other devices use the installable browser PWA and require a configured shared server for record operations.
- Browser reminders are in-app and are not guaranteed after the browser closes. Windows reminders depend on the running process and Windows notification settings.
- Little Genie is optional and sends only explicit requests. Provider account eligibility and free quota availability can change; the application must remain usable with AI disabled.
- No existing screenshots have been cleared for publication; none are included.

## Verification scope

The isolated Stage 11D.2 source candidate passed 179 frontend tests, 123 desktop Rust tests, and 132 shared-server tests (434 total); frontend formatting, typecheck, desktop/PWA builds, Rust formatting, shared-server build, clean-room asset generation, and an isolated Windows Tauri `--no-bundle` build also passed. Stage 11D.3 changes are limited to licensing metadata, documentation, provenance generation wording, and dependency inventory files. Source application modules, migrations, and artwork bytes remain unchanged from the verified D.2 snapshot. Candidate-specific inventory, links, and hashes are rechecked for this snapshot; expensive application builds are reused because executable source and build configuration were not changed.

The isolated Tauri build took 30 minutes 17 seconds and emitted an OpenSSL PDB `LNK4099` diagnostic and Rust warnings. No installer was created and the executable was not launched.

The following remain unverified for this exact candidate: GitHub Actions/CI, every module and theme through independent visual inspection, connected-device interoperability, physical-device PWA behavior, notification delivery, performance measurements, production AI eligibility/billing behavior, full backup recovery, Windows runtime/install behavior, and public repository/account permissions. No result is represented as passed without evidence.

## License and community readiness

The root MIT license carries the approved 2026 copyright notice and applies to original TA-DA application code. Third-party packages, fonts, icons, audio, cryptographic components, and their notices remain under their own licenses; see [`../THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md) and `../licensing/` inventories. MIT permits use, modification, redistribution, sublicensing, and commercial use subject to its notice and disclaimer terms. It does not establish rights in third-party material or resolve the product-name issue.

The contribution, support, security, and conduct documents are prepared but not active community services. GitHub Issues and private vulnerability reporting must be enabled and verified after repository creation. The Code of Conduct still requires a monitored enforcement contact and appeal process before contributions are accepted. The workflow is prepared for review but has not run on GitHub.
