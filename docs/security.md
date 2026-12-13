# Security and recovery operations

PortfolioIQ is a research workspace using teaching data by default. The following controls are implemented for local and hosted use.

## Authentication and access

- New accounts use PBKDF2-HMAC-SHA256 with 600,000 iterations and random salts. Existing 310,000-iteration accounts upgrade on successful authentication. The V3 Flyway migration is additive.
- Authenticator MFA uses a 30-second TOTP, replay prevention, AES-GCM encrypted enrollment secrets, and eight random single-use recovery codes stored as hashes. The HTTPS Compose profile requires MFA enrollment before private access. A recovery-code sign-in can replace an authenticator.
- The session is regenerated on login and enrollment. A server-side session version revokes other sessions, including after authenticator replacement. A 15-minute inactivity limit and eight-hour absolute expiration are checked on the server; background polling does not renew activity.
- Recent identity verification is required for private CSV reports. Recovery-code users can replace the authenticator before further reauthentication. Wait for a fresh authenticator code when a previous code has already been used.
- Security activity records sign-ins, failures, identity confirmation, recovery use, enrollment, revocation and logout. Portfolio changes and exports continue to use the portfolio audit log. This is an operational history, not an independently tamper-proof audit system.

## Required hosted configuration

Set a stable 32-byte random key encoded as base64 using a secret manager. The local Windows launcher keeps its generated key in data/security.key. Restrict access to the data and key directories and keep a separately protected key backup. Losing the key makes stored authenticator secrets unusable. The HTTPS overlay requires COOKIE_SECURE and MFA; use it only with an actual TLS hostname. Keep one application instance until session and throttling state are distributed.

Use a PostgreSQL deployment with encrypted storage and independently managed backup keys. Database field-level encryption for holdings, investment records and audit details is not implemented. Existing local H2 files remain in their original format. Do not enable H2 CIPHER=AES on an existing unencrypted file without a separately tested offline conversion and backup.

Settings lists active sessions by browser family, operating system and last activity. These labels are inferred from the browser and do not prove device identity. A user can revoke one session or all other sessions. Failed verification and recovery-code use trigger an in-app warning. Device tracking is tied to the single application instance.

Passkey registration and authentication, external suspicious-login notification delivery, managed key rotation, independent security review, and production monitoring are remaining deployment work. Do not use this deployment with private financial information before these controls and the deployment have been assessed.

## Database availability

The local default uses the H2 workspace scheme with immediate commit flushing. It opens the same MVStore files as the previous file scheme. In restricted Windows testing, Java reported an existing file as unwritable even though Windows allowed a write handle. For regular disk files in this situation the adapter tests a write-only open without creating, truncating or modifying the file. H2 still acquires its normal file lock. Explicit JDBC URLs using the file scheme retain H2's original behavior. PostgreSQL is unaffected.

/api/health returns UP only after a dedicated write succeeds and is rolled back. Inaccessible or read-only data stores return HTTP 503. Preserve any H2 file that fails after a crash, stop the processes using that file, and check the underlying file ownership and directory writability. Do not delete or manually overwrite the database to make health checks pass.

Run infra/test_recovery.py against its disposable H2 database to exercise a forced shutdown, verify persisted holdings and successful writes, and start a restored copy. Never copy an open H2 MVStore file as a backup. Stop the app before copying data/workspace.mv.db, and separately protect data/security.key. Restore to a separate test directory first.

## Encrypted PostgreSQL backups

On the Compose host, install GPG and provision a backup encryption public key whose private key is retained separately. Set the full recipient fingerprint in your scheduler. Run:

    python infra/backup_postgres.py --recipient YOUR_GPG_FINGERPRINT --directory /secure/backup/location

The script pipes pg_dump directly into GPG and retains only successful encrypted dumps. Schedule it daily with the operating system scheduler, monitor failures, and define retention and off-host replication according to your requirements. Include recoverable copies of the database encryption key, MFA key and configuration in a separate protected secret recovery process.

Linux hosts using systemd can install the service and timer in infra/ under /etc/systemd/system/. Adjust the deployment path and service user to match the Compose host. Configure BACKUP_RECIPIENT and BACKUP_DIRECTORY in /etc/portfolioiq/backup.env. The service account needs access to the deployed Compose project, its Docker daemon, a trusted public encryption key and the destination directory. Run the service once and verify a separate restore before enabling the timer with `systemctl enable --now portfolioiq-backup.timer`. The timer runs at 02:30 host time and catches missed runs.

For a recovery drill, create an isolated, empty PostgreSQL database with no production connections. Decrypt a backup on the trusted restore host and stream it into pg_restore using that isolated database's credentials. Verify migration history, account sign-in, portfolio valuation, write readiness and a new write. Record the recovery time and result. Do not restore into the live database during a drill.

## Market data

The historical fixture is labelled as sample data. Equity quotes display the IEX observation timestamp, and missing credentials or failed refreshes remain visible. The actual provider response must be verified using your own entitlement and server-side credentials; the API tests use fixtures and do not certify a live feed.
