// Expo config plugin: release signing from environment variables and ABI splits.
//
// Signing (all four must be set, otherwise release builds stay debug-signed):
//   PIM_KEYSTORE_FILE      absolute path to the .jks keystore
//   PIM_KEYSTORE_PASSWORD  keystore password
//   PIM_KEY_ALIAS          key alias
//   PIM_KEY_PASSWORD       key password
//
// ABI splits (PIM_ABI_SPLITS=1): one APK per CPU architecture plus a universal APK,
// so GitHub release downloads stay small.
//
// Unsigned release (PIM_UNSIGNED=1): for F-Droid, which signs APKs itself.
//
// Always: no "Dependency metadata" signing block. AGP otherwise embeds an encrypted
// dependency list readable only by Google; F-Droid rejects APKs that contain it.
const { withAppBuildGradle } = require('expo/config-plugins');

const MARK = '// pim:android-release';

function addSigning(gradle) {
  if (gradle.includes(`${MARK}:signing`)) return gradle;
  const signingBlock = `
        release { ${MARK}:signing
            if (System.getenv('PIM_KEYSTORE_FILE')) {
                storeFile file(System.getenv('PIM_KEYSTORE_FILE'))
                storePassword System.getenv('PIM_KEYSTORE_PASSWORD')
                keyAlias System.getenv('PIM_KEY_ALIAS')
                keyPassword System.getenv('PIM_KEY_PASSWORD')
            }
        }`;
  // Add a release signing config next to the template's debug one.
  gradle = gradle.replace(/signingConfigs\s*\{/, (m) => `${m}${signingBlock}`);
  // Use it for release builds when the keystore is provided.
  gradle = gradle.replace(
    /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig\s+signingConfigs\.debug/,
    `$1signingConfig System.getenv('PIM_KEYSTORE_FILE') ? signingConfigs.release : (System.getenv('PIM_UNSIGNED') == '1' ? null : signingConfigs.debug)`
  );
  return gradle;
}

function addSplits(gradle) {
  if (gradle.includes(`${MARK}:splits`)) return gradle;
  const splits = `
    ${MARK}:splits
    dependenciesInfo {
        includeInApk = false
        includeInBundle = false
    }
    splits {
        abi {
            enable System.getenv('PIM_ABI_SPLITS') == '1'
            reset()
            include 'arm64-v8a', 'armeabi-v7a', 'x86_64'
            universalApk true
        }
    }
`;
  return gradle.replace(/android\s*\{/, (m) => `${m}${splits}`);
}

module.exports = function withAndroidRelease(config) {
  return withAppBuildGradle(config, (cfg) => {
    if (cfg.modResults.language !== 'groovy') return cfg;
    cfg.modResults.contents = addSplits(addSigning(cfg.modResults.contents));
    return cfg;
  });
};
