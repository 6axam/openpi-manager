import fs from 'node:fs';
import path from 'node:path';
import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Build flavors
 *
 *   foss (default)  — F-Droid & source builds. No Google/Firebase code at all.
 *                     Alerts use ntfy / Telegram / webhooks.
 *   official        — Play Store & App Store builds by the maintainer.
 *                     Adds Expo push notifications and opt-in Firebase
 *                     Analytics + Crashlytics.
 *
 * Select with PIM_FLAVOR=official (see BUILDING.md). Proprietary native modules
 * are excluded from autolinking in foss builds by react-native.config.js and
 * scripts/flavor.mjs, and stubbed out in JS by metro.config.js.
 */
export const FLAVOR = process.env.PIM_FLAVOR === 'official' ? 'official' : 'foss';

function existing(...candidates: (string | undefined)[]): string | undefined {
  for (const c of candidates) if (c && fs.existsSync(path.resolve(__dirname, c))) return c;
  return undefined;
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const official = FLAVOR === 'official';
  const plugins = [...(config.plugins ?? []), './plugins/withAndroidRelease.js'];
  const base = config as ExpoConfig;

  const android = { ...base.android };
  // CI sets the version from the git tag (v1.2.3) and a monotonically increasing code.
  if (process.env.PIM_VERSION_CODE) android.versionCode = Number(process.env.PIM_VERSION_CODE);
  const version = process.env.PIM_VERSION_NAME || base.version;
  const ios = { ...base.ios };

  if (official) {
    const googleServicesJson = existing(process.env.GOOGLE_SERVICES_JSON, './google-services.json');
    const googleServicesPlist = existing(process.env.GOOGLE_SERVICES_PLIST, './GoogleService-Info.plist');
    if (!googleServicesJson || !googleServicesPlist) {
      console.warn(
        '[pi-manager] PIM_FLAVOR=official but google-services.json / GoogleService-Info.plist were not found. ' +
          'Push and Firebase will not work. See BUILDING.md.'
      );
    }
    if (googleServicesJson) android.googleServicesFile = googleServicesJson;
    if (googleServicesPlist) ios.googleServicesFile = googleServicesPlist;

    plugins.push(
      ['expo-notifications', { icon: './assets/notification-icon.png', color: '#D71920', defaultChannel: 'alerts' }],
      '@react-native-firebase/app',
      '@react-native-firebase/crashlytics'
    );
    // React Native Firebase on iOS needs static frameworks.
    for (let i = 0; i < plugins.length; i++) {
      const p = plugins[i];
      if (Array.isArray(p) && p[0] === 'expo-build-properties') {
        const opts = (p[1] ?? {}) as { ios?: Record<string, unknown> };
        plugins[i] = ['expo-build-properties', { ...opts, ios: { ...opts.ios, useFrameworks: 'static' } }];
      }
    }
    android.permissions = [...(android.permissions ?? []), 'android.permission.POST_NOTIFICATIONS'];
  }

  return {
    ...base,
    name: base.name,
    slug: base.slug,
    version,
    android,
    ios,
    plugins,
    extra: {
      ...base.extra,
      flavor: FLAVOR,
      ...(process.env.EAS_PROJECT_ID ? { eas: { projectId: process.env.EAS_PROJECT_ID } } : {}),
    },
  };
};
