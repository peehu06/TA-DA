# Installation status

There is currently no approved public installer or hosted PWA URL.

## Windows

Do not install the existing unsigned `1.0.0-rc.1` NSIS candidate from an untrusted public link. It triggered a SmartScreen “unrecognized app” warning in private beta. Public use must wait for a reviewed and trusted distribution channel. Future Store instructions will be added only after certification and publication.

## Browser and mobile

TA-DA includes an installable PWA shell. This project does not operate a public web service. To use Connected Workspace, a workspace owner must configure the Rust server, HTTPS origin, private database key, and access key. Do not expose the current single-workspace server to unrelated users.

## Developers

See [Development](DEVELOPMENT.md). Use a disposable synthetic workspace; never start a development build against the installed production workspace.

The candidate does not provide a public web host or shared server. A source build is for development and verification only. It is not a signed installer or a supported public download.
