# Publishing on F-Droid

F-Droid builds apps **from source on its own servers** and signs them with its own key. We provide:

| What | Where |
|---|---|
| Build recipe (submitted to fdroiddata) | [`me.gd03.openpimanager.yml`](me.gd03.openpimanager.yml) |
| Store listing: title, descriptions, icon, feature graphic, screenshots, changelogs | [`fastlane/metadata/android/en-US/`](../../fastlane/metadata/android/en-US) (F-Droid reads it straight from the repo) |
| Version for the update checker | `expo.version` + `expo.android.versionCode` in `app.json` |

## How the recipe produces a clean FOSS build

The steps run in this order:

1. **`sudo`** installs JDK 21 and a checksum-pinned Node.js 22 LTS. F-Droid's policy allows Node.js and prebuilt Hermes.
2. **`init`**: `npm ci`. The `postinstall` hook applies `patches/` and generates the offline terminal.
3. **`rm`** removes, before scanning:
   - proprietary packages that FOSS builds never link: `@react-native-firebase/*`, `expo-notifications`, `expo-application` (Google Install Referrer)
   - iOS-only binaries and stray build outputs shipped inside npm packages
   - non-Linux Hermes compilers
4. **`prebuild`**:
   - deletes every prebuilt Expo `.aar` (`node_modules/*/local-maven-repo`)
   - deletes iOS xcframework tarballs and the unused oxc native plugin
   - runs `PIM_BUILD_FROM_SOURCE=1 node scripts/flavor.mjs`, which compiles **all Expo modules from source**
   - runs `expo prebuild`
5. **`scanignore`** whitelists only two things:
   - the Linux Hermes compiler, explicitly allowed by policy
   - Gradle files that reference *local* Maven folders inside `node_modules`
6. **`build`**: `gradle assembleRelease` with `PIM_UNSIGNED=1`, using F-Droid's trusted Gradle. The recipe's `scanignore`/`rm` steps already remove `gradlew`, as F-Droid does.

The build plugin (`plugins/withAndroidRelease.js`) also disables AGP's encrypted **Dependency metadata** block, which F-Droid rejects.

## Verified locally (fdroidserver 2.4.6)

- `fdroid scanner` on the source tree with this recipe: **0 problems**. The only remaining warning is a font file false positive (`Fontisto.ttf`).
- The tree was built exactly as scanned: no `gradlew`, no prebuilt Expo AARs, every module compiled from source. Result: `app-release-unsigned.apk` at the recipe's `output:` path, versionCode 101 / 0.1.1.
- `fdroid scanner` on that APK: **0 problems** (no non-free classes, no extra signing blocks).
- Installed on an emulator: the app runs; Settings shows *"foss build · native SSH · host keys verified"*.

Not verified locally: the `sudo` step and the exact Linux Hermes binary. F-Droid's build server runs on Linux; the local test ran on macOS with the macOS Hermes compiler restored.

## Submitting

1. Push `main` and tag the release: `git tag v0.1.1 && git push origin v0.1.1`. F-Droid builds from the tag.
2. Create a GitLab account and fork <https://gitlab.com/fdroid/fdroiddata>.
3. Copy `docs/fdroid/me.gd03.openpimanager.yml` to `metadata/me.gd03.openpimanager.yml` in your fork.
4. Locally (optional but recommended): `fdroid lint me.gd03.openpimanager`, `fdroid rewritemeta me.gd03.openpimanager`, `fdroid build -v -l me.gd03.openpimanager`.
5. Open a merge request with the "App inclusion" template. The fdroiddata CI builds the app; reviewers may ask questions (see below).
6. After the merge, the app usually appears in the F-Droid client within a few days.

New versions are picked up automatically (`AutoUpdateMode: Version`, `UpdateCheckMode: Tags`): bump `version` and `versionCode` in `app.json`, then tag `vX.Y.Z`.

## Likely reviewer questions (and answers)

- **"Why scanignore these build.gradle files?"** They only declare Maven repositories pointing to local folders inside `node_modules` (React Native's bundled artifacts); no remote binaries.
- **"Prebuilt Hermes?"** Allowed by the inclusion policy.
- **"Firebase in package.json?"** Only the official Play/App Store flavor uses it. The FOSS build removes those packages in `rm:`, excludes them from autolinking (`scripts/flavor.mjs`, `react-native.config.js`) and stubs them in the JS bundle (`metro.config.js`).
- **Anti-features:** probably none. Network services are only contacted if the user configures them; ntfy is FOSS. Reviewers may still add *NonFreeNet* for the optional Telegram/Discord alert channels.

## Signing and updates

F-Droid signs with **its own key**, so the F-Droid APK and the GitHub APK can't update each other. Users must pick one source, or uninstall to switch.

Later, this can be unified with [reproducible builds](https://f-droid.org/docs/Reproducible_Builds/): add `Binaries:` (the GitHub release APK URL) and `AllowedAPKSigningKeys:` to the recipe. F-Droid then publishes our signed APK whenever its own build is bit-for-bit identical. That needs deterministic builds (same Node, JDK, NDK and paths), so it's a later step.
