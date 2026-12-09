# Ripple v1.5.8 — direct in-app APK updater (hotfix)

Settings → Check for updates now downloads a matching APK directly and launches Android's package installer. Startup offers the update; manual checks start the download if newer. Progress, cancel/retry and install-source permission flow are visible. Only official complete releases with SHA-256 digests are accepted. HTTPS redirects are restricted to GitHub release hosts, file size is bounded, and the downloaded package name, signer, version and Android versionCode must match before installing. Flutter split ABI versionCode families are preserved. Android still requires user confirmation; no silent or root install. Cache only, no broad storage permission. A Play Store build will need a separate Play-compliant update mechanism and omit REQUEST_INSTALL_PACKAGES. First updater-capable version must be installed manually from the previous release flow. No backend changes.

# Ripple v1.5.8 — Smart Notifications

Appwrite native Push (existing Flutter SDK, no FCM or external credentials). Four individually opt-in account preferences, default off. Hourly scheduler batches eligible unseen incoming availability (once/day), unread country discoveries, achievements including Daily Quest milestones, and incomplete quest reminders after 17 UTC (once/day). No automatic claiming, no photo or private IDs in previews. Durable bounded outbox and deterministic message IDs prevent duplicate enqueue; failed requests can retry for two hours. Android background delivery is best-effort; no forced foreground service, exact alarm, or battery exemption. Account deletion closes subscriptions. Requires enabled Appwrite Push provider and messages.read/write function scopes. Real handset and live messaging verification required before public release.

# Ripple v1.5.6 — Daily Quests

100 deterministic, globally synchronized daily themes across seven categories. Personal UTC-day completion, current/best streak and milestones at 7/30/50/100 completed days. Completion is credited once when an accepted quest photo first becomes active (including later moderator approval); no credit for pending/rejected uploads. Compact per-user day intervals survive photo cleanup and are removed with the account. The separate per-photo Quest Explorer badge and existing upload limits remain. Progress begins after the new backend is deployed; historical quests are not retroactively counted. Theme matching is honor-based. Direct releases remain in tdavor/Ripple.

# Ripple v1.5.5 — maintenance and direct releases

The single source repository tdavor/Ripple serves APK releases directly; no Ripple-Releases mirroring or mirror token is required. Existing beta installations using the old mirror need one manual upgrade. The source remains private until its owner makes it public; review all Git history, release archives, credentials, Actions settings and runner access before visibility changes. Public builds upload only the four verified APKs. Do not execute untrusted fork PR code on the self-hosted runner. Backend layout 3 is required and migration must be verified before release. Configure ripple-api scheduled interval 60 minutes only after deploying this backend; no paid cron required. Each execution ages up to 10 records, deletes up to 8 queued files, scans one page and queues up to 20 old orphan candidates after a transactional recheck. Confirmed violation history is retained. Non-violation terminal records and associated notices are removed after Storage deletion or 404 and a one-hour safety quarantine against overlapping deletes; capacity is freed by subsequent maintenance passes. Existing 100-user/1000-photo/3-per-day/180KB guards remain. Storage listing rotation is bounded and eventual, not a guarantee of immediate orphan removal. Full-snapshot writes and the 80-operation transaction guard remain; test real capacity before expanding the beta.

# Ripple v1.5.4 — separate private tables

Seven tables in the existing Free project: users, photos (indexed creatorId), journeys, reactions, reports, cleanup_queue and notifications. One row per photo for each nonempty event/report group; reaction ordering is restored via event indexes. Control remains in ripple_records/meta. Legacy and v2 readers remain supported; first successful mutation migrates to layout 3 atomically, removing old entity rows and old backup. The migration refuses more than 80 row changes rather than losing data. Do not deploy older code after migration commits. Common reads target owner/user/photo records; writes and global views still load a bounded snapshot and use the revision lock. Existing limits unchanged. Requires live migration verification and full test build before release.

# Ripple v1.5.3 — reactions and Storage cleanup

Reactions are optional and idempotent per recipient/photo. The same incoming photo stays claimed until explicit Forward, Skip, Report, Block or lease expiry. The server restores the recipient's selected reaction on reopen. Deploy the matching Appwrite backend before distributing APKs. Committed garbage IDs are physically deleted in bounded batches on selected authenticated requests; failed deletes are retried, 404 counts as success. Terminal records remain as history and count toward the existing metadata limit. No bulk deletion of active/hidden photos. Scheduled idle cleanup, separate normalized tables and live end-to-end verification remain outstanding.

# Ripple v1.5.2 — public APK distribution

The Android update checker now reads the public tdavor/Ripple-Releases API directly without an Appwrite call or GitHub token. Only complete published releases with the four APKs are accepted. Users on v1.5.1 or earlier must install v1.5.2 manually once. The existing private repository, Windows runner and backend archives remain private. Public mirroring runs on a GitHub-hosted runner after a successful private build and requires a fine-grained PAT restricted to Ripple-Releases, Contents read/write, saved as RIPPLE_RELEASE_TOKEN in tdavor/Ripple Actions secrets. For initial backfill or retry, manually dispatch the Publish Ripple APKs to public Releases workflow with an existing private release tag. Only four APK files are copied; no backend, source or keys. Public download does not mean production readiness: the application remains a limited beta, with a debug-signed APK and unverified client AI scores. No Appwrite deployment is needed for this client-only update.

# Ripple v1.5.1 — larger closed beta

100 registered Ripple accounts, 1000 photo records (including deleted/blocked history), 3 reserved uploads per user per UTC day, 30 seconds between uploads, 180000-byte stored photo maximum. Idempotent retries of a reservation do not consume additional quota; upload failures may consume a reservation. The partition store supports 1201 records and paginates across them; aggregate 2 MiB and per-record 256 KiB safety guards remain. Resource stats paginate storage. Synthetic capacity and limit tests do not establish live throughput at full capacity. Large multi-record moderation/account-deletion operations remain subject to the 85-row transaction guard; do not broaden public testing until live capacity and deletion behavior are validated. Local AI unchanged.

# Ripple v1.5.0 — partitioned metadata and smaller APK

The existing private beta_state row remains the transaction revision lock. New private ripple_records table stores one record per user, photo (with its event/report history), user inbox and control metadata. First mutation migrates the actual legacy snapshot and changes it atomically; an immutable backup-v1 row is retained until adminFinalizeMigration or a privacy-sensitive account/key change. Do not activate older deployments once migration has committed; their code cannot read layout 2. Read-only calls check revision; common session, AI policy, inbox and image access calls fetch only required records. Other operations still load bounded paginated snapshots and write only changed rows, with a global lock. 2 MiB aggregate and 256 KiB per record budgets; v1.5.0 used 20 users, 100 photo records and 5/day; superseded by v1.5.1. No AI on Appwrite. APK native library compression reduces download size at possible cost of installed space; original AI model, licenses, signing and all ABIs preserved. No schema or code activation until migration tests and release build pass. Backups must be purged after validation; physical file garbage cleanup is still outstanding.

# Ripple v1.4.0 — Admin and device-only moderation

Moderator-only dashboard, user list and suspension control with reasons, photo metadata and report review, on-device rescan of pending images (recommendation only), policy sliders (review 10–70%, block 50–95%, minimum gap 10 points), own User ID and permission refresh. Local blocked-upload statistics are unverified, rate limited and never count as confirmed violations. No blocked photo is uploaded by the official APK. Resource panel measures beta metadata and first 100 actual Storage files; provider-wide execution/bandwidth/billing metrics remain in Appwrite Console. No server AI inference, no additional scopes or schema. Older v1.3.3 clients retain their original local block threshold; update all testers for synchronized policy. No automatic release of old pending photos. Trusted closed beta only. Deploy matching backend and APK.

# Ripple v1.3.3 — device-only AI (closed beta)

All AI inference runs on Android. Appwrite contains no AI model, ONNX dependency or inference. Client-reported scores below 40% activate; 40–<80% queue; >=80% and missing/invalid model results prevent upload. The server validates the score format but cannot authenticate classification; modified clients can bypass this protection. Only distribute to trusted closed-beta users. Existing pending images require individual review. Reports, moderator review and five confirmed violations suspension stay intact. Deploy the new backend archive with entrypoint src/index.js and build command npm install --omit=dev, then install v1.3.3 over the previous APK. Earlier APKs cannot upload after this upgrade. No database changes.

# Ripple v1.3.1 — offline image safety

Replaces NudeNet with the original Image Safety Classifier XS ONNX model by Owen Elliott, revision 2b33625727f94d117e9896bec2521d8fa030caa2. Fine-tuned weights MIT, SwiftFormer base Apache-2.0. Both upstream license notices and attribution are bundled and verified in each APK; old model removed from current source and APK. Offline RGB 224x224 classification of NSFW, NSFL and SFW; sum of NSFW and NSFL scores >=0.80 blocks upload, errors block upload, and (historical description superseded by v1.3.3 above). Experimental threshold; model does not guarantee detection of all nudity or abuse. No new API keys or cloud costs. Test on a real Android device before distribution; still a bounded private beta. Earlier NudeNet APKs are not covered by the replacement license.

### Private v1.3.0 release and backend upgrade

The main-branch release workflow publishes signed private beta APKs and creates the version tag after a successful build. Previous v1.3.0 NudeNet APKs must not be redistributed; use v1.3.1 or later instead. To update the existing Appwrite backend, pull main and run `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Setup-Appwrite.ps1` with a temporary local setup key (same scopes as original setup). The script adds `users.write` to the dynamic function key for custom token recovery and disables function logging to reduce exposure of recovery secrets. It preserves the existing state row, existing users and photos. Add a secret, repository-restricted Contents: Read token as `RIPPLE_GITHUB_READ_TOKEN` under the Appwrite function's variables for private release checking. Redeploy after setting the variable. Real recovery/upgrade remains to be tested before relying on it.

## Ripple 1.3.0 private beta

Recovery key: Settings > Recovery key generates a random 256-bit secret displayed once; store it outside Ripple. Server stores only a domain-separated SHA-256 digest; replacement revokes the previous key, disable/delete revokes recovery. A fresh anonymous user can redeem the key with a bounded attempt rate, receiving a short-lived Appwrite custom token for the original account. Original user ID, moderator label, photos, statistics and journeys are unchanged. Restore is available from onboarding. Update checks use the server function (nonblocking on startup; manual in Settings). For the private repository, set a secret Appwrite function variable `RIPPLE_GITHUB_READ_TOKEN` to a fine-grained GitHub token restricted to tdavor/Ripple with Contents: Read only. No token in the APK. Update checks otherwise report feed unavailable if private. Download opens GitHub in the browser, requiring authorized login; installation is manual. About and donation link added. Redeploy backend using the existing setup script. Use v1.3.1 or later with the replacement model. Actual cloud recovery and update checks require integration testing.

## Automated setup for the Ripple Frankfurt project

Project ID 6b185d1c003b46f1fb17. Public configuration is embedded in the Android build; no secret is embedded. In the console register Android package se.kutija.ripple and enable anonymous authentication. Create a temporary project API key with databases.read/write, tables.read/write, columns.read/write, rows.read/write, buckets.read/write, functions.read/write. Keep the key on your PC. From this branch run `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Setup-Appwrite.ps1`. The masked prompt passes the key to the setup subprocess only; no key is written to the repo, command history, or APK. It creates private resources and uploads the Appwrite function, checks existing resource settings rather than overwriting existing state, and polls deployment status. Revoke the temporary key after setup. Run only on the owner's Free project. No billing operations. Cloud deployment and actual end-to-end testing are not yet verified.

# Ripple Appwrite migration (closed beta)

This branch uses Appwrite Cloud exclusively in the Android client. No Firebase SDK, server, tunnel or IP entry required. Old Firebase source and exports are preserved, not deployed.

## Setup (Free project only)
1. Create a Free organization and Ripple project in Frankfurt at https://cloud.appwrite.io. Register Android platform package se.kutija.ripple. Enable anonymous authentication.
2. TablesDB: create database ID ripple, table ID beta_state; permissions empty, row security disabled. Create required mediumtext column payload and integer revision. Create row ID state, revision 0, payload {"users":{},"drifts":{},"notices":{},"garbage":[],"deletedAccounts":[]}. No client read/write.
3. Storage: bucket ID ripple_photos, private, max file size 180000 bytes, jpg allowed. No client permissions.
4. Functions: create ripple-api, Node.js 22, root appwrite-backend, entry src/index.js, install npm install, execute role Users (authenticated including anonymous), scopes rows.read, rows.write, files.read, files.write, sessions.write as available. Configure no public execution. Deploy code from this branch only. Do not send API keys to phones or chat.
5. Set GitHub repository variables APPWRITE_PROJECT_ID and APPWRITE_ENDPOINT (e.g. https://fra.cloud.appwrite.io/v1), then rerun the Appwrite branch build. Without these the APK is compile-only.
6. Moderator: add user label ripplemoderator via Appwrite Console, not client. Test two distinct accounts and validate every endpoint against actual cloud.

This is a bounded implementation for a private beta, not production: 20 accounts, 100 photo records, 256 KiB serialized metadata, 5 uploads/day/account, 180 KB photo limit. A transaction revision guards shared state. Appwrite transaction API and file response sizes must be verified in live integration. Manual moderation only. Push and analytics disabled. Physical deletion of flagged/deleted files and Appwrite user records, scheduled ageing, full discovery/rescue edge cases and normalized tables are still outstanding; do not distribute to public before completion. Free quotas are provider limits, not guarantees of availability. Existing Firebase data is not migrated. Use non-sensitive test photos.

CI local APK: C:\RippleBuilds\Ripple-appwrite-debug.apk. GitHub artifacts may still be quota-blocked.

## Remote private testing without manually entered codes

Run the local Firebase server first, then double-click scripts/start-remote.bat. This opens registration and launches a loopback-only gateway plus Cloudflare Quick Tunnel. Copy the actual HTTPS trycloudflare.com address shown in the cloudflared window. Testers enter only this URL; the app generates a random 256-bit bearer credential and stores it in Android app-private preferences per exact tunnel hostname. No Firebase token reaches the phone. New registrations are capped at 20 active remote accounts (90-day test credential lifetime). Anyone with the URL can use an available slot while registration is open; this is not an identity verification or production security system.

Close new registrations after all friends have connected: `node functions/src/remote-gateway.js close`. Reopen with `node functions/src/remote-gateway.js open`. List/revoke accounts with `node functions/src/remote-gateway.js list` and `node functions/src/remote-gateway.js revoke ID`. Revocation prevents reuse of the same credential, but an open registration permits a new credential. Existing registered testers can reconnect when registration is closed. Use trusted adults and non-sensitive photos. Moderate from your local Wi-Fi admin phone. Never expose raw emulators.

A Quick Tunnel hostname changes when restarted. Credentials are scoped to that hostname to avoid sending credentials to a different server: entering a new URL creates a new test account and consumes another slot. Revoke unused accounts if necessary. Stop the tunnel and gateway when testing ends. Existing LAN mode is unchanged. No cloud billing is required.

# LOCAL DEVELOPMENT (default, no billing)

Do not deploy to a real Firebase project during development. Use only `demo-ripple`. The current CI APK is a debug build with explicit demo Firebase options, no google-services.json, no AWS calls, no analytics or cloud messaging. Photos remain pending until a local moderator approves them. The real production flow below is retained for later; opt into it explicitly with `--dart-define=RIPPLE_LOCAL=false` and configure native Firebase resources.

On Windows from the repository root, run `npm.cmd --prefix functions install`, then `powershell -ExecutionPolicy Bypass -File scripts/start-local.ps1`. Auth and Functions listen on the LAN; Firestore, Storage and the Emulator UI remain on loopback. Only use a trusted private network. Shut down normally with Ctrl+C to export state into C:\RippleLocalData; unexpected termination can lose changes since the last export. Open http://127.0.0.1:4000 to inspect the local emulator. Connect the phone to the same trusted Wi-Fi as the PC. Enter the PC's private IPv4 address printed by the startup script in Ripple's connection screen. If Windows Firewall blocks access, open inbound TCP 9099 and 5001 only for Private profile and LocalSubnet; never allow Public networks. No USB or ADB required. Install the CI APK from C:\RippleBuilds\Ripple-local-debug.apk. Use two devices or distinct Android emulator instances with different anonymous accounts and countries. Local mode uses the original package name; uninstall any previous cloud test APK first (clears its local data).

For moderation: onboard a separate test account, find its UID in Emulator UI Authentication, then run `node functions/src/local-moderator.js UID grant` from repository root and restart its app. No AWS credentials required; do not approve unsafe photos. Cloud Scheduler does not automatically run in local testing; manually POST to the local maintenance and journeyMaintenance URLs printed by the CLI as needed. Never expose emulator ports to the internet, guest Wi-Fi or untrusted users. Emulator authentication is not production security. This is not a production hosting solution.

# Ripple
**Send a moment. Watch the ripple.** Android-first Flutter / Firebase source project, v1.1.0.

Ripple has no followers, profiles, comments, DMs, usernames, popularity rankings, or influencer mechanics. The app uses anonymous Firebase Auth; a separate random UUID is generated server-side. Photos travel one recipient at a time through a random available pool. A recipient must react, forward, report, or block before another photo is assigned. Both reactions and forwards release the photo back to circulation; only an explicit forward increases the forward counter. The next eligible user receives it when opening Incoming (not a push notification). A 24-hour lease prevents an inactive recipient holding a photo forever. A creator never receives their own photo, and the same anonymous account does not see a photo twice.

## Run on Android

Prerequisites: Flutter stable (Dart 3.6+), Android SDK / JDK as required by your Flutter version, Python 3, Node 22, Firebase CLI, FlutterFire CLI, Firebase project on a billing-enabled plan, AWS Rekognition account. No cloud resources have been created by this package.

```sh
python3 scripts/bootstrap_android.py  # Windows: python scripts/bootstrap_android.py
flutter pub get
npm install -g firebase-tools
dart pub global activate flutterfire_cli
firebase login
flutterfire configure --project=YOUR_FIREBASE_PROJECT --platforms=android --android-package-name=se.kutija.ripple
```

The bootstrap creates a standard Android Gradle project and wrapper using your Flutter installation (not included as generated files in this archive). Default package name `se.kutija.ripple`; change before publishing if desired. FlutterFire creates native Firebase resources; Android initialization uses these resources. The app displays a setup error instead of pretending it is connected when these are absent.

In Firebase console:
1. Enable Authentication → Anonymous sign-in. Create Firestore and Storage (choose suitable EU regions; `europe-west1` functions). Enable Analytics if desired; app analytics disabled by default until user opts in.
2. Register Android in App Check with Play Integrity; register your debug token from logcat for local development. For release builds configure signing certificate SHA-256, Play Integrity settings and production distribution. Callable functions enforce App Check outside emulator.
3. Set Firebase CLI project explicitly. AWS IAM credentials should have only `rekognition:DetectModerationLabels` permission; use the EU Ireland region. Use dedicated credentials, rotate them, never put them in the Flutter app or git.

```sh
firebase use --add
firebase functions:secrets:set AWS_ACCESS_KEY_ID
firebase functions:secrets:set AWS_SECRET_ACCESS_KEY
cd functions
npm install
npm run check
npm test
cd ..
firebase deploy --only firestore,storage,functions --project YOUR_FIREBASE_PROJECT
flutter run
flutter build apk --debug
```

Debug APK: `build/app/outputs/flutter-apk/app-debug.apk`. For Google Play use your own signing configuration and `flutter build appbundle --release`. Do not distribute unsigned or debug builds as production. The GitHub Actions workflow checks code and builds a debug APK if repository secret `GOOGLE_SERVICES_JSON_BASE64` is supplied (base64 contents of your Android Firebase config). Firebase project config identifiers are not privileged AWS keys. Register the debug App Check token to use the generated debug APK.

## Screens
- Three onboarding pages, adult/community consent, country selection, anonymous authentication.
- Home, camera capture, preview and single emoji, sending state and animated photo flight, review/blocked confirmation.
- Incoming single photo, four reactions, forward, report reasons and anonymous block.
- My journeys (pagination), individual journey statistics, map and ordered country chain, delete photo.
- Settings, analytics consent, account deletion, moderator-only queue, image review and report confirmation.

## Moderation
Firebase callable receives a private compressed image, re-encodes and strips metadata, validates pixel and byte limits, invokes AWS Rekognition moderation before storing or circulating it. Highest returned label confidence >80 blocks; 40–80 inclusive enters pending review; below 40 permits circulation. The provider returns only labels meeting the requested 40% threshold; empty successful response is accepted. Errors/invalid results stay pending. Provider confidence is not a calibrated probability of safety. We apply the thresholds to all objectionable categories returned, which includes the five requested categories. Validate the classifier in your market and establish human review staffing, especially for child safety and false negatives. Private pending images are stored only after screening attempt and never delivered. The application adds a safe reporting/blocking path, independent reports per account, one-time penalty -10 at five confirmed reports, and anonymous moderation permissions via custom claims.

Grant moderator access locally with ADC (`gcloud auth application-default login` or dedicated service credentials with suitable IAM), identify the Firebase Auth UID from console, then:

```sh
cd functions
node src/grant-moderator.js YOUR_PROJECT FIREBASE_AUTH_UID grant
```
Restart the app on the moderator device. The queue also shows photos with fewer than three open reports for early human review. Reviewers approve/reject pending uploads and confirm/dismiss individual reports. After three reports hide a photo, independent authorized reviewers may add reports without exposing the hidden photo to the public; another moderator must confirm each. This enables five confirmed reports in a sequential delivery model. For production, use a dedicated, strongly authenticated moderator console with audited identity, MFA and restricted IAM; anonymous moderator devices are for controlled MVP testing only.

## Security and operations
All Firestore and Storage client access is denied. Callable functions authorize requests with Firebase Auth and App Check. Photos are delivered by authenticated function as bounded bytes rather than persistent public URLs; a previously downloaded copy cannot be revoked remotely. Server transactions own counts, claims, trust and report decisions. No actor UID is exposed to other users. Country is self-declared; map routes are country-level illustrations, not GPS tracking. Analytics uses event names only (no photo or country payloads); the underlying SDK may collect standard usage/device data when enabled. Account deletion disables access immediately and schedules cleanup; historical country-only aggregate journey data may remain. For testing, use a separate Firebase project.

## Release checklist / remaining validation
- Flutter SDK and dependency network were unavailable in the authoring environment: the Android scaffold, Flutter compilation, emulator integration and device camera were not run. Backend syntax and isolated policy tests were executed. Run CI and end-to-end testing before release.
- Configure Firebase, App Check, AWS secrets, billing/budget alerts, logging/monitoring, database/storage retention, backups and production signing; pin resolved dependency lockfiles after successful installation.
- Confirm real-device tests with at least three independent anonymous accounts; verify all moderation states, 3/5 reports, blocked sender, concurrent claim, lease expiry and account deletion.
- Publish actual terms/privacy policy and account deletion web request route; add URLs in Play Console, determine data retention and cross-border transfer obligations, conduct Google Play UGC/child safety and data safety review, and staff human moderation. Age self-declaration is not robust age verification. No guarantee of store approval.
- MVP random candidate pool uses bounded random-key scanning; it is not globally uniform and may return empty in a sparse or heavily blocked pool. For high scale, replace it with sharded eligibility queues, distributed counters, and batched deletion/maintenance jobs with retries and monitoring. Optional Firebase Cloud Messaging notifications are now available for discovery events.

See `docs/ARCHITECTURE.md` for schema and transaction semantics. World map geometry: Natural Earth public domain; country names ISO 3166 (pycountry), approximate coordinates from countryinfo. No map SDK or key needed.


## Journey Edition — 1.1.0

- Each owner's Ripple Passport includes origin, visited countries, counts, creation and activity dates, country stamps, chronological story, and replayable map.
- Nine per-Ripple achievements (including the quest badge); no user rankings, public profiles, points, coins or popularity rewards. The original private trust score remains exclusively an internal safety/moderation signal.
- Country collection: a stamp is earned when a recipient actually receives an owned Ripple. Passport country counts include the origin; Border Crossing requires a foreign recipient. Quest badge requires three distinct recipient countries.
- UTC daily quest rotates through seven prompts. Participation is self-attested; moderation remains mandatory, with no bypass for quest or rescue photos.
- A Ripple becomes stranded after seven days without a view, reaction or forward. Rescue claims use normal recipient safety/lease checks and count one successful resume, not a skip. The active-time badges count cumulative time in circulation, excluding time stranded; 14-day discovery and 30-day badge require an active Ripple.
- Discovery notifications are private, deduplicated and stored in the user's inbox. Android push notifications are optional and permission-gated, with a generic lock-screen message. No recipient identity or exact location is exposed.
- Personal analytics are private and use paginated owned-Ripple records and server event counts.

Deploy the updated Firestore indexes and functions before installing the updated Android app. The scheduled `journeyMaintenance` job marks stranded Ripples, updates time-based milestones and incrementally migrates v1.0 records (50 per invocation). Wait for index creation and migration to finish before validating legacy records. Existing historical achievements are backfilled without a notification flood. Configure Firebase Cloud Messaging for the same Firebase project; notification delivery requires Play Services and the user's consent. Schedule and Firestore triggers require a billing-enabled Firebase project.

Test plan: use a staging project, independent anonymous test accounts, a variety of countries, and server-side seeded timestamps in the emulator or staging database. Verify same-country/foreign-country awards, deduplication, 25 forwards, 100 reactions, 1000 views, 7-day rescue, 14/30 active-day thresholds, skipped and concurrent claims, moderation, blocking, expired quest, notification permission and account deletion. Maps and ocean crossings are approximate country-level interpretations rather than observed physical routes.
