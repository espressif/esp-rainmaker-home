# Android Fastlane — Play Console RC uploads

Two lanes:

| Lane | Output | Upload |
|---|---|---|
| `apk` | Signed APK in `artifacts/android/` | none (local / artifact only) |
| `playstore` | Signed AAB in `artifacts/android/` | Play Console internal track, **draft** |

For the end-to-end release-automation picture (what triggers these lanes in CI, the fingerprint-stamp flow, how to promote a draft to production) see [`docs/RELEASE_AUTOMATION.md`](../../docs/RELEASE_AUTOMATION.md).

---

## The `playstore` lane

Builds `./gradlew bundle<Flavor>Release`, copies the AAB to `artifacts/android/app-<flavor>-release.aab`, and calls `upload_to_play_store` with `release_status: "draft"`. The release is uploaded but **not activated** until a human clicks "Review release" in the Play Console.

### Required options

```
bundle exec fastlane android playstore flavor:global package_name:com.example.myapp
```

| Option | Required | Default | Notes |
|---|---|---|---|
| `flavor` | no | `global` | Gradle flavor name. Only `global` is wired into CI today — CN ships via Chinese app stores, not Play. |
| `package_name` | **yes** | — | Play Console `applicationId`. Must match an app that already exists on Play Console (Play won't create it). In CI, it's read from `ANDROID_APP_APPLICATION_ID` in the flavor's `.env`. |
| `track` | no | `internal` | Any valid Play track name. Keep as `internal` for RC flow. |

### Required env

| Variable | Set by | Notes |
|---|---|---|
| `PLAY_SERVICE_ACCOUNT_JSON` | `.play_service_account_key` anchor in `.gitlab-ci.yml` | Absolute path to the decoded Play service-account JSON. The anchor downloads the Secure File named by `PLAY_SERVICE_ACCOUNT_JSON_FILE` and writes it to `deployment/play/service-account.json`. |

### What the lane skips on upload

To keep CI focused on binary distribution (never on store metadata), these are all `true`:

- `skip_upload_apk` — we upload the AAB, not an APK fallback
- `skip_upload_metadata`, `skip_upload_changelogs`, `skip_upload_images`, `skip_upload_screenshots` — all store-listing changes stay with the release manager

If you ever need to automate changelog upload, remove `skip_upload_changelogs` and add a `metadata/<locale>/changelogs/<versionCode>.txt` file alongside this `Fastfile`.

---

## CI integration

In `.gitlab-ci.yml`:

- `release_android_playstore` is the job that calls this lane.
- Fires on merges into `release/vX.Y.Z` **only** when the fingerprint stamp changed (see `docs/RELEASE_AUTOMATION.md`), and only when `FS_KEYSTORE_GLOBAL_FILE` + `PLAY_SERVICE_ACCOUNT_JSON_FILE` are both set.
- Runs on the `mac-mobile-runner` tag (shared with `android_apk`).

### Secrets reference

| Variable | Type | Notes |
|---|---|---|
| `PLAY_SERVICE_ACCOUNT_JSON_FILE` | CI/CD variable (not masked — it's a filename) | Basename of the Secure File holding the service-account JSON. |
| `FS_KEYSTORE_GLOBAL_FILE` | CI/CD variable (masked) | Base64 of the release keystore. Existing — shared with the `android_apk` job. |

### Secure Files

| Secure File | Purpose |
|---|---|
| Filename listed in `PLAY_SERVICE_ACCOUNT_JSON_FILE` | GCP service-account JSON granted "Release manager" (or finer) on the app in Play Console. |
| `google-services.json` | Firebase config, Global flavor. Existing. |

---

## Manual fastlane run

```bash
# Decode a service account JSON locally (NEVER commit it)
export PLAY_SERVICE_ACCOUNT_JSON="$PWD/deployment/play/service-account.json"

nvm use 22 && npm ci
cp .env.global.example .env  # or your own filled-in .env.global
npm run prebuild:android:global

cd android/fastlane
bundle install
bundle exec fastlane android playstore flavor:global package_name:com.example.myapp
```

The keystore (`android/app/release.global.keystore`) must already be present — CI writes it from `FS_KEYSTORE_GLOBAL_FILE`; for a manual run, drop it in by hand.

---

## Troubleshooting

| Symptom | Check |
|---|---|
| `playstore lane requires package_name: option` | Pass `package_name:com.your.app` on the command line, or set `ANDROID_APP_APPLICATION_ID` and have CI read it. |
| `PLAY_SERVICE_ACCOUNT_JSON env var must point to …` | File at the given path doesn't exist. CI path is `deployment/play/service-account.json`. |
| `app with package name <x> does not exist` | The app hasn't been created in Play Console yet, or the service account doesn't have access to it. |
| AAB upload succeeds but nothing shows in Internal testing | Open the release — `release_status: "draft"` means you still need to click **Review release** and start the rollout. |
