# Native startup and poor-reception recovery — 2.0.10 / build 16

## Scope and backend availability

Only the Capacitor repository was changed. The shared web source at `09c17bc` (web release 2.1.21) was inspected read-only: startup reads run concurrently and upstream session/bootstrap work has a 12-second deadline. Response formats and bearer authorization remain unchanged. No backend code, migrations, deployment or schema changes were made here.

Before testing, unauthenticated GET requests to deployed `/api/mobile/session` and `/api/mobile/bootstrap` both returned HTTP 401 with `Cache-Control: private, no-store`. This verifies route availability and the unauthenticated boundary; it does not prove the deployed commit, force a hosted timeout or prove a successful authenticated startup. Temporary upstream failures were simulated locally rather than induced in production.

## Resulting native behavior

- The native splash hides on the first rendered frame, with a 500 ms automatic fallback using the official Capacitor 8 splash plugin. The local startup UI uses the existing main app icon, UpCatch wordmark and “Never go alone”. A 4,230-byte bundled WebP supplies the startup icon; Android/iOS splash images were regenerated from the same original `appIcon.png`.
- Mandatory identity, bearer-verified bootstrap, terms, onboarding and account-identity checks still gate private UI. Independent startup requests run concurrently and share only in-flight work. The complete member-load attempt has an 18-second deadline, runtime initialization has a 10-second deadline, and a 20-second UI watchdog prevents indefinite startup branding. Retry works without restarting the app. A cold offline launch remains closed to private content until server verification succeeds.
- An already verified app remains visible during temporary foreground network/503 failures. Transient auth refresh failures remain temporary rather than being reclassified as logout. Reconnect-screen reads retry with backoff, and foreground/online events prompt another check. Connectivity hints never authorize a member or substitute for a real server response.
- Native Supabase requests have bounded transport and JSON-body download time. Mobile API calls bound auth waits and response-body reading too. Profile uploads retain their existing longer 45-second allowance. The API bridge returns a valid temporary HTTP error for transport failures instead of attempting an invalid HTTP status 0.
- Live status applies independently of scheduled-plan reads. The global refresh no longer fetches every scheduled conversation. Scheduled messages load only while their conversation is open and keep persisted timestamps and previous successful content.
- Essential `my_live_state` polling retains the existing three-second active / eight-second idle cadence and remains uncached; its matching retry side effects are preserved. Nonessential polling uses one request at a time, failure backoff and coalesced foreground/connectivity refreshes. Obsolete screen reads are aborted and late responses cannot replace newer conversation state.
- Confirmed meetup actions release their busy state before follow-up reads. Duplicate clicks and repeated commands against the same not-yet-refreshed snapshot are guarded. A failed acknowledgement is reconciled by reading; mutations are not automatically resent. Message drafts remain on failure, including while changing conversations. Event invitation acknowledgement loss is checked against saved recipients before another explicit send is offered. Client safeguards do not add server idempotency keys.
- Discover publishes catalogue cards and each available page of member plans progressively. Previously loaded cards stay visible when a refresh fails. City-switch reads are cancelled. No matching/profile city changes were introduced.
- Map code renders only for the map or venue picker. Signed-in screens load separately from the startup entry. Private photo requests are deduplicated, limited to three concurrent downloads, prioritized around visible images and cached only in the current authenticated bridge (up to 24 blobs, five-minute reuse). Logout/account cleanup discards this cache and rejects late results. Cached content is never an eligibility decision. Collapsed venue suggestions do not fetch their catalogue until opened.
- Confirmed nudge saves and scheduled-request responses no longer hold controls busy for optional dispatch/refresh reads. Existing notification dispatch, native auth, links, QR/settings recovery, permissions, safe areas, keyboard behavior, fonts and theme are retained.

The previous startup entry was **836,505 bytes**; the final entry is **512,316 bytes**, about **39% smaller** before compression. The deferred app chunk still ships in the binary. This is a local bundle-size measurement, not a measured 39% improvement in device launch time.

## Local verification

- `pnpm typecheck` passed.
- `pnpm test:native`: 129 tests passed. Added simulations cover stalled startup, offline launch/retry, warm foreground 503, recovery on reconnect, background/foreground polling, mandatory auth/onboarding gates, shared startup reads, account changes during bootstrap, non-overlapping reads, matching cadence, stale-response cancellation, independent live state, open-chat-only loading, message draft preservation, lost message/invitation acknowledgements, action guards and account-scoped photo caching. Existing offer-expiry/profile-close, QR, permissions, appearance, timestamps and notification-navigation tests also passed.
- `pnpm test:db`: **298 isolated in-memory database checks** passed. This command uses PGlite and does not connect to the hosted database. Includes multi-member matching, mutual acceptance, eligibility, expiry, notification and access-control contracts from the native migration set.
- Image regression checks and all **13 push tests** passed.
- Next production compilation passed. The first sandboxed attempt could not fetch the existing Google fonts; the retry with permitted network access passed without changing the root layout or font definitions.
- Vite production native bundle, Capacitor sync, metadata checks and native release checks passed. Known module-directive/source-map and large-chunk warnings remain; they did not fail compilation.
- Fixture-only Chrome checks passed at **390×844** and **320×568**: catalogue cards appeared before a deliberately stalled member-plan request, cached cards survived simulated read failures, and recovery, filtering, pagination, invitations, reachable actions and system dark appearance worked. All hosted browser requests were blocked. Development-server cold optimization/watch scans initially timed out; the test harness now limits dependency discovery and excludes generated folders, and the isolated rerun passed. This is UI simulation evidence, not installed-device networking evidence.

## Hosted test performed before the later restriction

The user requested checks using the already-created test IDs. Before acting, the three recorded accounts were verified by their exact stored IDs, confirmed status, test-run metadata and isolated test-city ownership, and were verified offline/unreserved. Only their normal authenticated member RPCs were used for test actions; privileged database queries were read-only.

The check verified oldest-member-first pairing, exactly two reservations, first-member-only initial offer, second offer after first acceptance, mutual confirmation, read reconciliation after a deliberately discarded successful acceptance reply, and the third member staying unpaired. No acceptance mutation was automatically repeated. Cleanup cancelled the test meetup and verified **all three offline, zero queue entries and zero reserved participants**. The cancelled test-meetup record was not deleted.

The user subsequently instructed **“dont touch existing user or prod data”**. No further hosted writes or hosted-account testing was performed after that instruction. The opt-in script `scripts/test-native-pairing.mjs` now refuses `--run` without a separate explicit hosted-write flag, and must not be rerun under the current restriction. Existing customer accounts were not used or modified. Do not describe this task as having made no hosted test-data writes: the earlier authorized test created and cancelled a test meetup.

## Unverified / release boundary

- `adb devices` showed no connected Android device. No actual Android/iPhone installation, real radio-loss test, background OS suspension test, camera/settings test or physical-device push/tap test was performed.
- iOS native archive/Swift compilation requires Codemagic/macOS and remains unverified here. Xcode and signing capabilities retain the existing configuration.
- The code update ended without a new binary; the follow-up Android AAB build below replaces the older release in the build directory. No APK/IPA, app-store upload or hosted deployment was performed. The iOS binary still needs rebuilding to distribute these fixes.
- Milestone acceptance remains **25% (3/12)** pending the plan's physical-device and hosted acceptance evidence.

## Signed Android AAB — 2026-12-05

Built native code/assets from `44e0712` using `scripts/build-android-aab.ps1 -Offline -RequireExistingKey`. Reused the existing upload key without displaying or committing credentials.

- Version **2.0.10**, Android versionCode **16**.
- Exact artifact: `C:\Users\dipti\upcatch-capacitor\android\app\build\outputs\bundle\release\app-release.aab`.
- Size: **21,929,165 bytes**.
- SHA-256: `BB52840D3248EC18EE95ADB7750208F76C9FCD6103510292CD62A80536F1C0D3`.
- Jarsigner verified the signature. Bundletool 1.18.3 validation passed and confirmed version 2.0.10/code 16. SHA-256 comparisons verified the packaged index, startup JavaScript, deferred app JavaScript and native app icon match the final synced assets. The packaged native plugin registry includes SplashScreenPlugin.
- Native metadata/release checks passed before building. The SDK XML version warning did not fail the build. No device installation, store upload, production-data access or backend change was performed for this follow-up packaging task.
