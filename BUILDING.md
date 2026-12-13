# Building OpenPi Manager

OpenPi Manager has two build **flavors**, selected with the `PIM_FLAVOR` environment variable.

| | `foss` (default) | `official` |
|---|---|---|
| Used for | F-Droid, building from source | Google Play, App Store |
| Alert channels | ntfy, Telegram, webhooks | **native push to OpenPi Manager** + the same channels |
| Analytics / crash reports | none (no code included) | Firebase, **opt-in** |
| Google / Firebase code | none | expo-notifications (FCM/APNs), React Native Firebase |

How the FOSS build stays clean:

- `scripts/flavor.mjs` adds the proprietary modules to `expo.autolinking.exclude` in `package.json`. It runs on `postinstall` and on EAS via `eas-build-post-install`.
- `react-native.config.js` disables their React Native autolinking.
- `metro.config.js` replaces their JS with an empty stub.
- `app.config.ts` only adds their config plugins in official builds.

Switch locally with `npm run flavor:official` or `npm run flavor:foss`, then prebuild again (`npx expo prebuild --clean`) and restart Metro with `--clear`.

## FOSS / source build

```bash
npm install
npx expo run:android          # or: npx expo run:ios
# release APK on EAS:
npx eas-cli@latest build --profile foss-apk --platform android
```

## Official build (maintainer)

One-time setup:

1. **Expo project**: run `npx eas-cli@latest init` and set `EAS_PROJECT_ID` in your EAS environment variables. It's read by `app.config.ts` and used for Expo push tokens.
2. **Firebase**: create a project with Android (`me.gd03.openpimanager`) and iOS (same bundle id) apps. Enable Analytics and Crashlytics. Download `google-services.json` and `GoogleService-Info.plist`.
   - On EAS, upload them as **file** environment variables named `GOOGLE_SERVICES_JSON` and `GOOGLE_SERVICES_PLIST`.
   - Locally, put them in the repo root. They're git-ignored.
3. **Push credentials**:
   - Android: upload an FCM v1 service-account key in Expo dashboard → Credentials.
   - iOS: let EAS generate an APNs key (`eas credentials`).
4. Privacy: publish [PRIVACY.md](PRIVACY.md) at https://gd03.me/openpi-manager/privacy (the app's Settings links there) and use that URL as the store privacy policy. Declare analytics and crash data as optional, user-consented data in the Play Data safety form and App Store privacy labels.

Build:

```bash
npx eas-cli@latest build --profile production --platform all
npx eas-cli@latest submit --profile production
```

How alerts reach the official app: the phone gets an Expo push token, which is saved on the Pi with the alert rules. The Pi's alert script posts to `https://exp.host/--/api/v2/push/send`, and Expo delivers it through FCM/APNs. Keep **Enhanced push security** turned off in the Expo project. If it's on, every Pi would need your Expo access token.

## GitHub releases (APK downloads)

`.github/workflows/release.yml` builds signed FOSS APKs on GitHub's servers when you push a version tag. The APKs are split by CPU (arm64-v8a, armeabi-v7a, x86_64) plus a universal APK, with `SHA256SUMS.txt`. They're attached to a GitHub Release with auto-generated notes.

One-time setup, on the machine where you'll keep the signing key:

```bash
./scripts/release-key.sh gd03champ/open-pi-manager   # creates ~/.openpi-manager/release.jks + uploads 4 secrets
```

Back up `~/.openpi-manager/`. If the key is lost, people can't update without reinstalling. You can also add the secrets by hand in GitHub → Settings → Secrets and variables → Actions: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.

Release:

```bash
git tag v0.1.0 && git push origin v0.1.0        # v0.2.0-beta.1 → marked as pre-release
```

The version name comes from the tag. The versionCode is `major*10000 + minor*100 + patch`. Without the secrets (e.g. in forks), the workflow still runs but the APKs are debug-signed.

Local signed build: `set -a; . ~/.openpi-manager/release.env; set +a; PIM_ABI_SPLITS=1 ./gradlew assembleRelease` (in `android/`).

## F-Droid

F-Droid builds the `foss` flavor from source. Store metadata is in `fastlane/metadata/android/`. A starting point for the recipe in `fdroiddata` (`metadata/me.gd03.openpimanager.yml`):

```yaml
Builds:
  - versionName: 0.1.0
    versionCode: 1
    commit: v0.1.0
    subdir: android/app
    sudo:
      - apt-get update
      - apt-get install -y npm
    init: cd ../.. && npm ci && npx expo prebuild --platform android --no-install
    gradle:
      - yes
    scandelete:
      - node_modules/@react-native-firebase
      - node_modules/expo-notifications
```

`scandelete` removes the proprietary packages from the source tree before F-Droid's scanner runs. The FOSS build never links them anyway.

## Checks

```bash
npm test             # unit + end-to-end script tests
npm run typecheck
```

## Native patches

`patches/@speedshield+react-native-ssh-sftp+*.patch` (applied by patch-package) changes the Android side of the SSH library:

- streams terminal output in chunks
- sets the PTY size
- writes UTF-8 input correctly
- adds SSH host key pinning

If you upgrade the library, re-check the patch, compile it, then run `npx patch-package @speedshield/react-native-ssh-sftp`.
