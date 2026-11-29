# Native Discover and web screen parity — 2.0.9 / build 15

Adapted the signed-in web implementation inspected at `jaguarbost/upcatch-brandnew` main `4545962`. The web checkout was read only. No web repository, hosted service, database or app store was changed.

## Screens included

- Discover replaces the Events item in primary navigation. Uses the web swipe-up cards, previous/next controls, reduced-motion behavior, combined search/category/city filters, organiser artwork, pricing, dates and sources. City browsing is separate from profile and matching city. Existing member plans remain restricted to the home city.
- Header contains schedule, filter, Messages and Notifications. Existing scheduled creation/management, request-to-join and scheduled chat flows remain available. Scheduled creation uses supported interest chips (up to seven), refreshes location using the native permission flow and submits only supported interests. Native date input sizing and its accessible label remain intact.
- Ticket and organiser links open through the native Browser plugin. Only credential-free HTTPS destinations are accepted. Bundled category assets provide a lightweight fallback; Manchester dates are fixed and expired listings disappear rather than being rescheduled.
- Invite friends opens the real event friend picker, search, up-to-ten selection, already-invited state, explicit send, loading/error/retry feedback and notification dispatch. Uses the signed-in public-key client and existing RPCs; no cookie-based web claim transport or server actions enter the native bundle.
- Friend Messages retains the active event schedule, venue and invitation state for that friend. Explicit event acceptance shows “It's on!” and the accepted plan appears in My meetups. Cards share updated artwork with Discover and refresh after invitation responses and native foreground. Existing timestamps, private-chat targeting and venue suggestions remain intact. Accepted event plans suppress the contradictory “Nothing active” state.
- Updated profile ordering puts My code, Scan and tracked Invite Friends near the profile header, with bio/stats and friends further down as on web. Preserved native photo upload, name editing, QR permissions, legal links, package-sourced version and the existing `auto` / `off` / `on` device preferences.
- Notification inbox includes Mark all read. The header badge refreshes on foreground and shows a toast for newly arrived notifications without replaying the existing inbox. Adopted the compact meetup Messages/Safety header, removed demo nearby members from signed-in screens, and adapted nudge help focus/close behavior and anonymous-push explanation while retaining native refresh/dispatch recovery.

Preserved native onboarding and its recovery fixes, authentication/session storage, OneSignal, invite redemption, deep links, QR scanning/settings recovery, safe areas, keyboard handling, fonts and blue/yellow tokens. Marketing landing/archive/download banners and Next.js server providers were intentionally excluded from the native startup flow. No edits to global CSS, root layout, original mockup entry point or interest definitions were needed.

## Hosted prerequisites

Confirm these contracts exist in the shared backend from the **web project's workspace**. Do not apply migrations here:

- `discovery_events` with member RLS access; `list_discovery_cities`, `list_discovery_city_events`, `list_discovery_friends`, `invite_discovery_friends`, `my_discovery_invites`, `my_discovery_plans`, `respond_discovery_invite`.
- Existing `list_scheduled_posts`, `request_scheduled_post`, `respond_scheduled_request` and `create_scheduled_post` contracts, including location/interest validation.
- Web discovery migration sequence: `202611260001_discovery_events.sql`, `202611270001_manchester_discovery_catalogue.sql`, `202611270002_discovery_invitation_delivery.sql`, `202611270003_discovery_city_browsing.sql`, `202611270004_discovery_major_cities.sql`, `202611270005_discovery_event_artwork.sql`. Their hosted application was not verified or performed in this workspace. Missing backend contracts require a web handoff and explicit approval for hosted database changes.
- Personal-invite migrations, hosted association files and Apple Associated Domains provisioning remain as documented in [native-friend-invites-handoff.md](native-friend-invites-handoff.md).
- Codemagic is pinned to Xcode 27.2, replacing 26.3 following the store warning. Apple currently lists the iOS 27 SDK requirement from April 2027: https://developer.apple.com/news/?id=k1mtkt1k . Codemagic documents the selected image at https://docs.codemagic.io/specs-macos/xcode-27-2/ . The cloud archive has not been run here; use the refreshed Associated Domains provisioning profile.

## Verification

- Typecheck, Next production build, Vite native release build, Capacitor sync, native metadata and release checks.
- All 110 native regression tests passed, including mocked Discover catalogue/member-plan loading, external ticket routing, city/search filtering without matching-city mutation, friend recipient limits, failed invitation retry, event acceptance/chat/meetup state, supported-interest cap, deep-link validation and existing auth/onboarding/QR/photo/timestamp behavior.
- Four catalogue tests cover fixed dates, expiry, real member-plan conversion and unsafe external destinations. Image and push regression suites also pass.
- `tests/native-discovery-browser.mjs <installed-playwright-core-module-path>` runs a fixture-only local Chrome check with all hosted requests blocked. Checked 390×844 and 320×568, filters, pagination, invitation submission, reachable card actions and live system dark-mode changes. Screenshots are local ignored artifacts in `.native-browser-artifacts/`. These are mocked browser checks, not live-account or installed-device evidence.
- No Android device attached in `adb devices`. iPhone/notch safe areas, native Browser presentation, camera/QR permissions, notification delivery/tap, live RPC/RLS/invite lifecycle and iOS archive remain unverified on an installed build. No credentials were displayed or committed.

## Android artifact

Built with `scripts/build-android-aab.ps1 -Offline -RequireExistingKey` using the existing upload key. Code and final synced assets are pushed to native `main` at `993ce3d`; remote web main was checked read-only and remained `4545962`.

- Exact path: `C:\Users\dipti\upcatch-capacitor\android\app\build\outputs\bundle\release\app-release.aab`
- Size: **21,773,570 bytes**.
- SHA-256: `98AAE3A77CEBA7DBA48D2BB206B9BFD00228321B122CD7F81ACB49AFC703390B`.
- Existing-key signature verified with jarsigner. Bundletool 1.18.3 validation passed; manifest reports **2.0.9 / 15**. Packaged index and main JavaScript match the final synced native bundle byte for byte; Discover artwork is present.
- The earlier intermediate build was replaced. No APK or IPA was generated in this update. No app-store upload or publication was performed. The iOS Xcode 27.2 cloud archive remains to be run with the refreshed provisioning profile.
