# Third-party notices

This source snapshot includes third-party packages and resources under their own licenses. The MIT license at the repository root applies to original TA-DA application code and does not replace the licenses or notices for those components.

## Dependency inventories

- [`docs/licensing/npm.spdx.json`](docs/licensing/npm.spdx.json) is an SPDX 2.3 JSON SBOM generated from the exact `package-lock.json` using npm's built-in SBOM command. It contains the root package plus 251 locked npm dependency records, including development dependencies; it does not identify which modules are ultimately bundled into a particular binary.
- [`docs/licensing/rust-dependency-inventory.json`](docs/licensing/rust-dependency-inventory.json) records offline Cargo metadata for the locked, all-features Windows MSVC target graph: 359 records including TA-DA, with 358 third-party packages. It is a sanitized Cargo metadata inventory, not a standard SPDX or CycloneDX SBOM and not proof that every listed crate is linked into an executable.
- The Stage 11E.2 synthetic prototype has its own [Cargo.lock](experiments/stage-11e2-prototype/backend/Cargo.lock). The inventory above covers src-tauri/Cargo.lock, not the prototype lockfile. The prototype is source-only; before any binary distribution, generate and review a separate dependency and license inventory for its exact lockfile.
- The included source license texts are in [`public/licenses/`](public/licenses/). Review the license expression and the corresponding upstream terms before redistributing any modified or packaged component.

The npm lockfile includes both runtime and development packages. Rust metadata includes packages selected by the declared feature/target configuration, including build and test dependencies when present. All 358 third-party packages in the Windows target Cargo query declared license expressions; five declare MPL-2.0. The query found no GPL, LGPL, or AGPL expression, but package metadata was not independently adjudicated. The source snapshot does not vendor registry package source. No binary-distributed component is included in this source snapshot. Binary releases require a separate package-specific SBOM and redistribution review.

## Notable source components and notices

- DM Sans and Fraunces fonts: SIL Open Font License 1.1; notices are included in `public/licenses/DM-Sans.txt` and `public/licenses/Fraunces.txt`.
- Lucide icons: ISC; its applicable Feather notice is retained in `public/licenses/Lucide.txt`.
- Meditation audio: CC0-1.0, described in `public/licenses/Meditation-Audio.txt`.
- SQLCipher, SQLite, and LibTomCrypt: their notices and licensing information are included in `public/licenses/SQLCipher.txt`. The Rust build crate `sqlcipher-src` declares `MIT AND BSD-3-Clause AND blessing AND WTFPL`; this third-party expression is not replaced by the project MIT license and must be checked against the exact upstream source for any binary distribution.
- OpenSSL 3 used by the vendored SQLCipher/OpenSSL build path: Apache-2.0 notice in `public/licenses/OpenSSL.txt`.
The npm expression counts and exact Rust package names/versions are listed in [`docs/licensing/README.md`](docs/licensing/README.md) and the machine-readable inventories. Preserve applicable upstream notices and review source obligations before modifying or redistributing dependency code. The absence of a copyleft expression in this query is not a legal determination or a binary scan. SPDX expressions are reproduced from package metadata and may require upstream verification for a release.

## Artwork and generated resources

Replacement SVGs, Dreamscape stickers, and PWA/native platform icons are catalogued with hashes in [`docs/ASSET_PROVENANCE.md`](docs/ASSET_PROVENANCE.md). They were created from generic geometric motifs by the included generator; no third-party visual assets or historical private artwork were used as inputs. The redistribution basis and its limits are recorded there. The replacement vectors and icons have stable paths and preserve the 43 Dreamscape sticker identifiers. No external artwork attribution was identified. The exact asset set has not received legal review, and no trademark clearance is claimed.

## Windows binary distribution remains separate

The Tauri configuration requests Visual C++ runtime bundling. The exact redistributed runtime files and eligibility have not been verified. WebView2 uses a download-bootstrapper mode. The source snapshot includes no installer or executable. Before distributing a Windows binary, inspect the exact packaged files, establish applicable Visual C++ redistribution rights, review WebView2 terms, generate a binary SBOM, include all required notices, and complete signing, installation, and compatibility checks. The existing unsigned installer is not a public release artifact.
