# Personal invitations and accepted event plans — native handoff

## Native implementation

- Adapted `lib/app-links.ts` and `lib/friend-invites.ts` from the local web checkout. The fetched web main at inspection time (`3ec75ad`) did not yet contain these invitation helpers. The web checkout was read only; it was not edited, committed or pushed.
- Handles canonical `https://www.upcatch.uk/invite/<uuid>` and `uk.co.upcatch.app://app/invite?token=<uuid>` links. Captures invitations before login routing, preserving existing auth, message, meetup, wall, nudge and notification destinations. No inviter identity is presented before authentication.
- Pending tokens persist in Capacitor Preferences under `upcatch:pending-friend-invite`, with account binding stored separately. Anonymous signup includes only the validated opaque token in `upcatch_invite_token`; owned tokens cannot leak into a different email signup. Four-step onboarding remains unchanged.
- Once confirmed onboarding completes, uses the member's normal public-key Supabase client to call `redeem_friend_invite`. Pending results open and focus the existing incoming friend-request list and refresh `friend_command('state')`. Only the recipient's Accept button calls the existing confirm action. No automatic friendship or automatic acceptance is implemented.
- Network/RPC errors and `needs_onboarding` retain the invitation for foreground retry. Terminal results clear local pending state and signup-invite metadata, including older metadata superseded by a newer link. A terminal cleanup marker prevents replay if metadata cleanup is interrupted. Signout and account changes clear pending state and invalidate old asynchronous results; identity is checked again after redemption.
- Invite Friends prepares `create_friend_invite` before browser sharing, shares the canonical personal URL with the existing native Share plugin, and provides retry feedback. It never substitutes the untracked public landing page.
- Event invitation and acceptance push destinations retain `chat=friend&peer=<uuid>`. Invalid or missing IDs cannot fall back into a different live chat. Event plans from `my_discovery_plans` appear in their friend chat, with explicit Accept/decline controls; accepted plans appear in My meetups with “It's on!” and a button to the same friend chat. These are separate from friendship invitation acceptance.
- Added Android verified HTTPS `/invite/` intent matching and iOS `applinks:www.upcatch.uk` entitlements. Added the Preferences UserDefaults privacy declaration (CA92.1) to the iOS resources. Existing custom-scheme auth/deep links and OneSignal routing are preserved.

## Web/backend work — perform only in the web workspace

Do not apply or deploy anything from this native workspace.

1. Commit/push the web invitation code if it is still local. Obtain explicit hosted approval before applying `202611270001_friend_invite_links.sql`. App-code deployment does not apply it. Do not apply unrelated pending migrations.
2. The event-chat/accepted-plan behavior uses the web event-discovery schema and `202611270002_discovery_invitation_delivery.sql` (`my_discovery_plans`, `respond_discovery_invite`). Confirm its prerequisites and obtain the required hosted approval separately. No migration was applied from the native project.
3. Publish `https://www.upcatch.uk/.well-known/apple-app-site-association` as JSON, HTTP 200 without redirects. Include a detail entry for the **actual application-identifier from the signed iOS app**, with paths `["/invite/*"]`. Do not guess the Apple App ID prefix from the bundle identifier.
4. Publish `https://www.upcatch.uk/.well-known/assetlinks.json`, HTTP 200 without redirects, with relation `["delegate_permission/common.handle_all_urls"]`, target namespace `android_app`, package `uk.co.upcatch.app`, and the actual **Play App Signing certificate SHA-256 fingerprint**. The upload-key fingerprint is not a substitute for the Play distribution certificate. Include other signing fingerprints only for builds that must genuinely verify these links.
5. Preserve the existing `/invite/[token]` website fallback, HttpOnly cookie claim flow, opaque email-signup metadata and terminal-token cleanup. Devices without the app should reach the existing web flow, not a forced store redirect. Do not change web confirmation or OAuth redirects merely to handle invitations.
6. Event invite/acceptance pushes must keep `data.route="messages"`, `data.chat="friend"`, and recipient-specific `data.peer_id` pointing to the other participant. Send matching `app_url` custom-scheme and `web_url` HTTPS friend-chat links. Keep the shared `url` field absent. Send only after a successful eligible invitation/acceptance; preserve server blocking/consent checks.

## Apple signing and release checks

Prepared native version **2.0.8**, Android versionCode/iOS build **14**. Local typecheck, Next production compilation, Vite production bundle, 106 native tests and 13 push tests passed. Android/iOS configuration XML parsed successfully. These tests use mocked invite RPCs and account transitions; they do not prove hosted RLS, emails, live pushes or an installed invite flow. No database migration was run.

The final app code and assets are pushed to `jaguarbost/upcatch-apps` main at `39bdf71` (including the newer-link/older-metadata cleanup regression). No web repository was pushed. Final sync, native metadata and native release checks passed.

Signed Android release built with `scripts/build-android-aab.ps1 -Offline -RequireExistingKey`, using the existing upload key:

- Exact path: `C:\Users\dipti\upcatch-capacitor\android\app\build\outputs\bundle\release\app-release.aab`
- Size: **21,283,194 bytes**
- SHA-256: `48EEB1859012BCEE5F199971F158CBBD3DA170305DDFE75B013AFCB00BE1E8DF`
- `jarsigner` verified the signature. Bundletool 1.18.3 validated the AAB and confirmed code **14** / version **2.0.8**. Archive inspection confirmed the final client index matches the synced native output and the Preferences plugin is included. The earlier pre-correction AAB was replaced.
- An SDK XML version warning was emitted; the build completed successfully. No APK, iOS IPA, store upload or store publication was performed for this release.

Enable Associated Domains on the Apple App ID and refresh the Codemagic provisioning profile to cover that entitlement before making a new iOS archive. The entitlement alone cannot verify a link: both platform association files and a signed installed build are required.

No associated-domain deployment, live invite redemption, email confirmation, physical-device push, Swift archive or store upload is claimed verified by local tests. Use dedicated test accounts after approved hosted migrations. Exercise install/absent-app fallback, cold and warm links, signup/confirmation on another device, all onboarding stages, explicit friendship Accept, self/blocked/expired/consumed/already-friend links, offline retry, account switching and event invitation/acceptance push-to-chat navigation. Confirm accepted event plans show “It's on!” in My meetups for both participants.
