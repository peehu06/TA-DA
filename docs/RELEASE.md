# Release preparation

The intended repository is `peehu06/TA-DA`, but it has not been created. The copyright-holder and public commit identity are pending. This page is a future release-process draft; it does not publish files.

## Versioning

Use `MAJOR.MINOR.PATCH` for stable app releases and a clear prerelease suffix such as `-rc.1` for candidates. Tag the exact reviewed source commit. Release notes must identify supported platform/architecture, data and migration behavior, known limitations, third-party notices, and a safe feedback route.

## Artifacts and checksums

Publish source separately from binaries. For every approved binary, build from the reviewed commit, record the toolchain and package identity, sign through an approved Authenticode or Store process, and generate SHA-256 after signing:

```powershell
Get-FileHash .\TA-DA-installer.exe -Algorithm SHA256
```

Attach the checksum, installation guide, exact third-party notices/SBOM, and known limitations. A checksum checks integrity only; it does not prove identity, remove a SmartScreen warning, or make an unsigned installer trusted. The existing unsigned NSIS installer must not be published as a public download.

## Current distribution state

- Windows: a Store MSIX remains under preparation and requires owner authorization, rights clearance, package testing, WACK, account eligibility, and certification. No Store link exists.
- PWA: installable browser shell is implemented, but there is no public website or hosted workspace service. Users need an owner-managed server for Connected records.
- macOS, Linux, Android, and iPhone native packages: not provided. PWA installation on mobile is the current route, subject to the same server requirement and browser capabilities.

Do not create a GitHub release or upload a package until a separate release approval is recorded.
