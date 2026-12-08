# Ripple
**Send a moment. Watch the ripple.** Android-first Flutter / Firebase source project, v1.0.0.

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
- MVP random candidate pool uses bounded random-key scanning; it is not globally uniform and may return empty in a sparse or heavily blocked pool. For high scale, replace it with sharded eligibility queues, distributed counters, and batched deletion/maintenance jobs with retries and monitoring. No push notifications included.

See `docs/ARCHITECTURE.md` for schema and transaction semantics. World map geometry: Natural Earth public domain; country names ISO 3166 (pycountry), approximate coordinates from countryinfo. No map SDK or key needed.
