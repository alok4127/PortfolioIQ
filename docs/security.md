# Security and recovery operations

PortfolioIQ is a research workspace using teaching data by default. The following controls are implemented for local and hosted use.

## Authentication and access

- New accounts use PBKDF2-HMAC-SHA256 with 600,000 iterations and random salts. Existing 310,000-iteration accounts upgrade on successful authentication. The V3 Flyway migration is additive.
- Authenticator MFA uses a 30-second TOTP, replay prevention, AES-GCM encrypted enrollment secrets, and eight random single-use recovery codes stored as hashes. The HTTPS Compose profile requires MFA enrollment before private access. A recovery-code sign-in can replace an authenticator.
- The session is regenerated on login and enrollment. A server-side session version revokes other sessions, including after authenticator replacement. A 15-minute inactivity limit and eight-hour absolute expiration are checked on the server; background polling does not renew activity.
- Recent identity verification is required for private CSV reports and snapshot downloads. Recovery-code users can replace the authenticator before further reauthentication. Wait for a fresh authenticator code when a previous code has already been used.
- Security activity records sign-ins, failures, identity confirmation, recovery use, enrollment, revocation and logout. Portfolio changes and exports continue to use the portfolio audit log. This is an operational history, not an independently tamper-proof audit system.

## Required hosted configuration

Set a stable 32-byte random key encoded as base64 using a secret manager. The local Windows launcher keeps its generated key in data/security.key. Restrict access to the data and key directories and keep a separately protected key backup. Losing the key makes private records and stored authenticator secrets unusable. The HTTPS overlay requires COOKIE_SECURE and MFA; use it only with an actual TLS hostname. Keep one application instance until session and throttling state are distributed.

### Private records and upgrades

Use a dedicated PostgreSQL database with encrypted storage, encrypted backups, and independently protected backup keys. Use separate production and test credentials and databases. The public historical demo is read-only and remains separate from private records.

V4 adds encrypted fields. Before the first run, stop writers and back up the previous database and its existing security key separately. The application migrates legacy private rows in a transaction after Flyway and checks a stored key proof on each restart. It protects names, position symbols, quantities, acquisition costs and dates, trade details, snapshot contents, and portfolio audit details with AES-256-GCM and random nonces. Context binds each record to its type and portfolio. Per-portfolio keyed symbol tags allow uniqueness checks. IDs, timestamps, account names, currency, benchmark, event types, counts and fingerprints remain queryable metadata. Historical backup files, database logs and old disk pages also need storage-level protection.

Verify sign-in, valuation, a snapshot and write readiness before reopening service. If migration fails, keep the database and logs protected. Check the original key. Roll back by restoring the pre-upgrade backup into a separate database with its matching app version. Never run a pre-V4 writer on migrated data. Do not replace the security key to rotate it without a tested re-encryption procedure.

### Passkeys and alerts

The passkey profile accepts only discoverable ES256 credentials with user verification and none attestation. It validates the exact origin, relying-party hash, challenge, credential binding, flags, P-256 key and signatures. Challenges expire after two minutes and are consumed once. The server accepts the launcher origin on localhost. Hosted installations set PORTFOLIO_ORIGIN to an exact HTTPS origin without a trailing slash, automatically populated by the HTTPS overlay. Passkeys are specific to the relying-party domain. Keep password and authenticator access for sensitive actions.

Set PORTFOLIO_ALERT_URL and PORTFOLIO_ALERT_TOKEN in the server secret store to enable the private webhook. An empty URL disables outbound delivery. A configured receiver must accept HTTPS POST with bearer authorization, deduplicate the Idempotency-Key header, and return a 2xx status. The JSON body contains eventId, accountId, event and occurredAt only. Failed verification, recovery use, authenticator enrollment and passkey changes are queued transactionally. Delivery retries after one minute with exponential backoff capped at an hour. Redirects are disabled. Monitor pending rows in alert_delivery and protect the receiver. Only events recorded while delivery is configured enter this queue.

Settings lists active sessions by browser family, operating system and last activity. These labels are inferred from the browser and do not prove device identity. A user can revoke one session or all other sessions. Failed verification and recovery-code use trigger an in-app warning. Device tracking is tied to the single application instance.

Keep production monitoring and key lifecycle management in place. Arrange an independent review of authentication, cryptography and deployment controls before processing real customer records. Audit history is operational and accessible in pages of 100. An administrator with database access can still alter or delete history. Forward events to independent storage if immutable retention is required.

## Database availability

The local default uses the H2 workspace scheme with immediate commit flushing. It opens the same MVStore files as the previous file scheme. In restricted Windows testing, Java reported an existing file as unwritable even though Windows allowed a write handle. For regular disk files in this situation the adapter tests a write-only open without creating, truncating or modifying the file. H2 still acquires its normal file lock. Explicit JDBC URLs using the file scheme retain H2's original behavior. PostgreSQL is unaffected.

/api/health returns UP only after a dedicated write succeeds and is rolled back. Inaccessible or read-only data stores return HTTP 503. Preserve any H2 file that fails after a crash, stop the processes using that file, and check the underlying file ownership and directory writability. Do not delete or manually overwrite the database to make health checks pass.

Run infra/test_recovery.py against its disposable H2 database to exercise a forced shutdown, verify persisted holdings and successful writes, and start a restored copy. Never copy an open H2 MVStore file as a backup. Stop the app before copying data/workspace.mv.db, and separately protect data/security.key. Restore to a separate test directory first.

## Local encrypted backups

When using the default desktop H2 workspace, the application saves the first daily snapshot to `data/backups/portfolioiq-YYYY-MM-DD.piq` on startup or at 02:30 local time. The app must run for a backup to occur. The first run after a missed day captures current data. It never recreates missed historical states. A snapshot contains the committed database as of the backup, including security and migration tables. The application streams H2's logical script into AES-GCM with an independent derived key and publishes a completed archive by atomic rename. Check the console for success or failure. In-memory tests and PostgreSQL do not use this scheduler.

Store a protected copy of the original security key separately, keep off-device copies of archives and monitor available space. Local archives are retained until explicitly removed. A local copy alone cannot protect against disk loss. The archive excludes the key and external environment settings.

For a trusted archive from this installation, run the following from the project root with Java 21 or newer. Supply the original key using PORTFOLIO_SECURITY_KEY or the launcher's data/security.key. Change the sample filename and choose a new destination under data. The restore needs enough heap to authenticate the entire logical export before executing it.

```powershell
java -jar backend/target/portfolioiq-1.0.0-exec.jar --restore-local data/backups/portfolioiq-YYYY-MM-DD.piq data/recovery-test
```

The restore refuses an existing directory. It creates a separate workspace.mv.db and verifies a write. To check the recovered copy, use a separate terminal with the original security key, a different PORT, and DATABASE_URL set to `jdbc:h2:workspace:./data/recovery-test/workspace;NON_KEYWORDS=DAY;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;WRITE_DELAY=0`. Disable outbound integrations during the drill. Verify sign-in, valuation and a new write before considering any production replacement. The automated recovery test uses disposable accounts and checks the same operations.

## Encrypted PostgreSQL backups

On the Compose host, install GPG and provision a backup encryption public key whose private key is retained separately. Set the full recipient fingerprint in your scheduler. Run:

    python infra/backup_postgres.py --recipient YOUR_GPG_FINGERPRINT --directory /secure/backup/location

The script pipes pg_dump directly into GPG and retains only successful encrypted dumps. Schedule it daily with the operating system scheduler, monitor failures, and define retention and off-host replication according to your requirements. Include recoverable copies of the database encryption key, MFA key and configuration in a separate protected secret recovery process.

Linux hosts using systemd can install the service and timer in infra/ under /etc/systemd/system/. Adjust the deployment path and service user to match the Compose host. Configure BACKUP_RECIPIENT and BACKUP_DIRECTORY in /etc/portfolioiq/backup.env. The service account needs access to the deployed Compose project, its Docker daemon, a trusted public encryption key and the destination directory. Run the service once and verify a separate restore before enabling the timer with `systemctl enable --now portfolioiq-backup.timer`. The timer runs at 02:30 host time and catches missed runs.

For a recovery drill, create an isolated, empty PostgreSQL database with no production connections. Decrypt a backup on the trusted restore host and stream it into pg_restore using that isolated database's credentials. Verify migration history, account sign-in, portfolio valuation, write readiness and a new write. Record the recovery time and result. Do not restore into the live database during a drill.

## Deployment verification

Run `python infra/test_webhook.py` with OpenSSL and a JDK after packaging. It uses disposable data and a temporary TLS receiver. Its certificate is trusted only by the test JVM.

On the deployed Compose host, run `python infra/verify_host.py https://your-host.example --backup-directory /secure/backups`. This checks write readiness, the freshness of all four IEX trades, recent webhook and passkey activity, the timer, and the presence of a recent backup file. An unverified item results in exit code 1. Run during active trading after completing a passkey login and an alert-producing account action. Quiet periods and closed markets can produce unverified checks. An archive timestamp cannot establish restorability. The sign-in event does not identify the physical authenticator. This check does not send a test notification or modify financial records.

## Market data

The historical fixture is labelled as sample data. Equity quotes display the IEX observation timestamp, and missing credentials or failed refreshes remain visible. Tests use sample IEX responses, including malformed, partial and future-dated quotes. To verify a live feed, configure server-only credentials and compare symbol, timestamp and price against an entitled observation. The quote panel keeps previous observations on refresh failure and labels them as cached.
