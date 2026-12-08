# Architecture

Flutter presentation → Session (ChangeNotifier) / screen-local state → RippleApi → authenticated callable functions (EU) → Firestore and private Cloud Storage. Firebase Auth provides the internal device UID; Users.id is a server-generated UUID. No public user lookup. App Check guards callable entry points. Firebase Analytics opt-in only. AWS Rekognition is a server-side classifier, not an additional user-facing backend.

## Schema
| Collection | Fields |
|---|---|
| Users/{authUid} | id (UUID), trustScore (0 initial), country (ISO alpha-2), createdAt, acceptedAt, policyVersion, activeDrift, sendDay, sendCount, lastSend, deleting |
| Users/{authUid}/Blocked/{targetUid} | targetId, createdAt |
| Drifts/{driftId} | id, creatorId (internal Auth UID), creatorCountry, imageUrl (private gs URI), emoji, createdAt, status, available, randomKey, holder, leaseUntil, views, reactions, forwards, countries, openReports, confirmedReports, moderation, reviewedAt, cleanupDone |
| DriftEvents/{driftId_uid_action} | driftId, userId (internal Auth UID), action, timestamp, country, sequence (view only), emoji (reaction only) |
| Reports/{driftId_uid} | driftId, reporterId, reason, status (open/confirmed/dismissed), createdAt, reviewedAt |
| DeletionJobs/{authUid} | createdAt |

Photo status: processing → active / pending / blocked. Pending → active / blocked by moderator. Active → hidden after 3 independent unresolved/confirmed reports; hidden → active if dismissed below threshold. Five confirmed reports → deleted and -10 trust once. Owner deletion → deleted. All access checks are enforced at service boundary; deleted/blocked/hidden photos not delivered to other users. Existing downloaded bytes cannot be recalled. `viewed`, `reacted`, `forwarded`, `reported` are requested event types; `blocked` is additional safety event. Views count recipient assignment/open, not repeated image download. Origin counts in countries reached. Travel chain uses recipient sequence, not client time. +1 for reaction, +2 for forward to acting user, no score on views/reports. No score displayed.

## Navigation
Onboarding → country/consent → Home → Send(camera → preview → emoji → moderation → result) or Incoming(single → action → next) or My journeys → Journey; Settings → account deletion or authorized moderation queue → review. Session maintains anonymous auth; losing device auth loses access. No push, no profiles.

## Function contracts
`session`, `initializeUser({country,accepted})`, `sendDrift({requestId,image,emoji})`, `openIncoming`, `imageBytes({driftId})`, `interact({driftId,action,emoji?,reason?,block?})`, `myDrifts({after?})`, `journey({driftId,after?})`, `deleteMyDrift`, `deleteAccount`, moderator-only `moderationQueue`, `reviewUpload`, `listReports`, `reviewReport`, `moderatorReport`, scheduled `maintenance`. Image data is bounded JPEG with stripped metadata. `sendDrift` uses caller-generated idempotency key and per-account rate limits. Recipient allocation uses deterministic view ID and Firestore transaction to prevent duplicate awards or concurrent assignments; lease reclaim runs periodically. Report confirmation transaction maintains authoritative counts and exactly-once score penalty. Server timestamps for all events.

## Test plan (requires configured environment)
1. New anonymous install: country/terms required, restart preserves session. Upload safe photo, check photo metadata removed and private rules deny reads. No public links.
2. Four independent eligible accounts: open, react or forward, verify counters and route. Retry call and race two devices: no duplicate count or delivery. Creator excluded. Block sender and verify no future deliveries.
3. Use a provider stub in a separate test environment for 39.9, 40, 80, 80.1 and error scenarios; never seed harmful photos in live app. Verify pending invisibility and moderation approvals.
4. Five independent report accounts: confirm two, third hides; moderator dismissal may reopen. After hide, two separate authorized reviewers can file independent reports; a different moderator confirms each. Verify five confirmed reports removes the photo and applies the penalty once.
5. Delete account, verify owned content immediately inaccessible and subsequent maintenance cleanup, anonymous country-only aggregate chain remains. Test camera cancel, no network, back/reopen, device rotation, app restart, oversized image, revoked lease.

### Report-threshold clarification
Automatic hiding at three and strict sequential delivery otherwise make five independent reports unreachable. Authorized human reviewers may therefore independently report hidden content, once per account, and a different moderator must confirm each report. Hidden content is never redistributed merely to gather additional reports. This explicit MVP design choice preserves both thresholds and requires real independent review, not fabricated reports.

Branding note: Ripple uses the existing internal Firestore collection names and callable API identifiers to avoid unnecessary backend schema changes. The Android application ID is `se.kutija.ripple`.


## Journey Edition data additions

`Drifts`: `visitedCountries` (recipient-only unique country codes), `lastCountry`, numeric `lastActivityAt`, `activatedAt`, `stranded`, `activeAccumulatedMs`, `activeRunSince`, `nextAgeAt`, `quest` (server UTC quest), `achievements[{id,unlockedAt}]`, `discoveryKeys[]`. Existing `countries` still includes the origin. No public user data is created.

`Users`: `reachedCountries[]`, optional `discoveryPushToken`. `Users/{uid}/Discoveries/{noticeId}`: `driftId`, `notices[]`, `createdAt`, `read`. Server-only storage; user-specific callable authorization required. Deterministic discovery document IDs are tied to the committed event; FCM triggers may retry and delivery is best-effort.

`DriftEvents`: added `rescued` action. A successful rescue transaction creates both a view and rescue event and resumes the lease. Skip is session-local and has no event, reward or view. Timeline only returns country, timestamp, action and optional reaction emoji (no user ID, report or blocking data). All original Firestore/Storage deny-by-default rules remain intact.

New callable endpoints: dailyChallenge, rippleTimeline, journeyStats, findRescue, rescueRipple, discoveries, readDiscoveries, discoveryPush. Indexes support timeline, active-age and stranded queries. The scheduled migration uses a persisted cursor in `Internal/journeyV11`; fresh writes initialize the new fields immediately and set `journeySchemaVersion: 1`. Legacy records are selected by schema version, not last activity, so intervening new activity does not prevent migration. FCM token auto-initialization is disabled until opt-in. Collection, passport and analytics are owner-only. Age uses cumulative circulation time and pauses when stranded or hidden. Rescue candidates are bounded to 150 for MVP; no availability promise is made. At higher scale use sharded eligibility queues and incremental statistics projections. No client-side award decisions or user reward score.
