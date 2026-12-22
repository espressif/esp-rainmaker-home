# Release automation — RC uploads to TestFlight and Play Console

How the release-candidate pipeline turns a merge into a **draft** build on TestFlight and Play Console internal. Promotion to production is still a human step in each console — CI never submits for review.

This doc is the "what fires when, what secrets it needs". Platform-specific lane detail lives in [`ios/fastlane/README.md`](../ios/fastlane/README.md) and [`android/fastlane/README.md`](../android/fastlane/README.md).

---

## Branch flow

```
feature/*  ─ MR ─▶  pre-release/vX.Y.Z  ─ MR merge ─▶  release/vX.Y.Z
                        │                                    │
                        ▼                                    ▼
             fingerprint_stamp                   either store upload OR OTA
             (every push)                        (never both — split by fingerprint diff)
```

- **`pre-release/vX.Y.Z`** — collects the RC. Each push runs `fingerprint_stamp` to keep the committed `EXUpdatesRuntimeVersion` / `EXPO_RUNTIME_VERSION` in sync with `@expo/fingerprint`; it amends the push and force-pushes with `-o ci.skip` if drift is found.
- **`release/vX.Y.Z`** — only the MR merge commit from a matching `pre-release/vX.Y.Z` triggers release work. Hand-pushed commits and mismatched-version merges are rejected by `.version_match_guard` before any build starts.

---

## What fires on a release merge

The MR merge commit on `release/vX.Y.Z` runs **exactly one** of the following paths, keyed on whether the fingerprint stamp changed:

| Fingerprint stamp changed? | What runs | Why |
|---|---|---|
| **No** | `ota_publish_*` jobs | JS-only change; shipped binaries can apply the OTA. |
| **Yes** (either platform's stamp) | `release_ios_appstore` + `release_android_playstore` | Native surface moved; a JS-only OTA at the new fingerprint has no in-wild binary to apply to, so we ship new store builds instead. |

"Fingerprint stamp changed" is detected via `changes:` on `ios/APP/Supporting/Expo.plist` and `android/app/src/main/AndroidManifest.xml` — the two files `sync-runtime-version.js` writes. Both release jobs fire together whenever **either** stamp moves, so the fingerprint-stable platform still gets a store build instead of being left with nothing.

---

## CI/CD Variables

Set in **Settings → CI/CD → Variables**.

### Masked + protected (secrets)

| Variable | Used by | Notes |
|---|---|---|
| `IOS_P12_PASSWORD` | iOS lanes | Apple Distribution `.p12` export password. |
| `IOS_KEYCHAIN_PASSWORD` | iOS lanes | Fixed password for the ephemeral CI keychain. |
| `XCODE_ORG_ID` | iOS lanes | Apple Developer Team ID. |
| `PRIVATE_TOKEN` | iOS lanes | GitLab token with `read_api` for Secure Files download. |
| `ASC_KEY_ID` | `release_ios_appstore` | App Store Connect API Key ID. |
| `ASC_ISSUER_ID` | `release_ios_appstore` | App Store Connect API Issuer ID (not sensitive, but kept together). |
| `OTA_SIGNING_KEY_PEM` | `ota_publish_*` | Base64-encoded PEM — see `deployment/ota/README.md`. |
| `GITLAB_FINGERPRINT_PUSH_TOKEN` | `fingerprint_stamp` | Write-scoped PAT so the job can amend and force-push to `pre-release/*`. Restrict to `write_repository` on this project only. |

### Non-masked (names of Secure Files)

| Variable | Used by | Notes |
|---|---|---|
| `PLAY_SERVICE_ACCOUNT_JSON_FILE` | `release_android_playstore` | **Name** of the Secure File holding the Play Console service-account JSON (e.g. `play-service-account.json`). The JSON itself is stored as a Secure File, not inline. |
| `FS_KEYSTORE_GLOBAL_FILE` | `release_android_playstore`, `android_apk` | Base64-encoded release keystore for the Global flavor (existing). |

### Mac runner file (`~/.esp-rainmaker-ios-fastlane.env`, non-secrets)

The `release_ios_appstore` job sources this file from `mac-mini-runner`. Variables **new to this release flow** (see `ios/fastlane/README.md` for the full list):

| Variable | Example |
|---|---|
| `IOS_APPSTORE_PROFILE_FILES` | `my_app_appstore.mobileprovision,my_extension_appstore.mobileprovision` |
| `ASC_API_KEY_FILE` | `AppStoreConnect_AUTH_KEY.p8` |
| `IOS_APPSTORE_OUTPUT_IPA_NAME` | *optional*; defaults to `<IOS_SCHEME>-appstore.ipa` |

---

## GitLab Secure Files

Upload in **Settings → CI/CD → Secure Files**. The basenames must match the env values referenced above.

| Secure File | Required by | Notes |
|---|---|---|
| iOS App Store `.mobileprovision` (one per target listed in `IOS_APPSTORE_PROFILE_FILES`) | `release_ios_appstore` | App Store profiles; distinct from the ad-hoc ones used by `ios_ipa`. |
| App Store Connect `.p8` private key (filename in `ASC_API_KEY_FILE`) | `release_ios_appstore` | Downloaded once from App Store Connect → Users and Access → Integrations → App Store Connect API. |
| Play Console service-account JSON (filename in `PLAY_SERVICE_ACCOUNT_JSON_FILE`) | `release_android_playstore` | From GCP console, with Play Console → Users and Permissions → "Release manager" (or finer) grant on the app. |
| `GoogleService-Info-Global.plist` | iOS lanes, `fingerprint_stamp` | Firebase config; non-default filename on purpose. Existing. |
| `google-services.json` | Android lanes, `fingerprint_stamp` | Firebase config, Global flavor. Existing. |

---

## Promotion (manual, per platform)

After the CI build lands as a draft, promotion to production is a human step. CI never submits for review.

### TestFlight → App Store

1. App Store Connect → **TestFlight** → confirm the build appears under your app (processing takes 5–15 min after upload completes).
2. Add it to the external testing group you want, or promote directly via **App Store** → **+ Version** → select the build.
3. Submit for review as usual.

Guardrails: the `upload_to_testflight` call uses `skip_submission: true` — a CI misfire can only populate TestFlight, never auto-submit.

### Play Console internal (draft) → production

1. Play Console → **Testing** → **Internal testing** → **Releases** → open the latest draft.
2. Review the release notes placeholder (CI doesn't upload changelog metadata — `skip_upload_changelogs: true`).
3. **Review release** → **Start rollout to Internal testing**, then promote through Closed / Open / Production tracks as needed.

Guardrails: `release_status: "draft"` means the AAB is uploaded but the release is not activated until you hit "Review release" in the console.

---

## Troubleshooting

| Symptom | Where to look |
|---|---|
| `release_*` job didn't fire on a release-branch merge | Check the merge commit title — must be `Merge branch 'pre-release/vX.Y.Z' into 'release/vX.Y.Z'`. Rebase/squash of a merge drops the title and the version guard rejects it. |
| `ERROR: Version mismatch` | The MR source branch was `pre-release/vA.B.C` but target was `release/vX.Y.Z` with different numbers — fix the branch names and re-merge. |
| `ERROR: HEAD is not a merge commit from pre-release/vX.Y.Z` | Someone pushed directly to `release/*`; revert and re-land via MR merge. |
| `fingerprint_stamp` loops / force-pushes repeatedly | Check that `-o ci.skip` is being honored by the runner's git version; verify `GITLAB_FINGERPRINT_PUSH_TOKEN` scope is `write_repository` (not `api`). |
| `Secure File <name> not found` | Basename in the env variable doesn't match the uploaded Secure File (case-sensitive). |
| Play upload fails with `app with package name <x> does not exist` | The `.env.<flavor>` `ANDROID_APP_APPLICATION_ID` must match a package that is already registered in Play Console — Play won't create it for you. |
| TestFlight upload stalls after IPA transmits | ASC-side build processing; `skip_waiting_for_build_processing: true` means the job already succeeded. Watch App Store Connect, not the CI log. |

---

## Files

| File | Purpose |
|---|---|
| `.gitlab-ci.yml` | Pipeline definition — `fingerprint_stamp`, `release_ios_appstore`, `release_android_playstore` jobs and the `.version_match_guard` / `.play_service_account_key` anchors. |
| `ios/fastlane/Fastfile` | `appstore` lane (reused `.p12`, App Store profiles, ASC API key auth). |
| `android/fastlane/Fastfile` | `playstore` lane (AAB → Play internal track, draft). |
| `deployment/ota/scripts/sync-runtime-version.js` | Writes the runtime-version hash into `Expo.plist` and `AndroidManifest.xml`. |
| `fingerprint.config.js` | Strips self-referential fields before hashing (runtime-version, versionCode, applicationId). |
