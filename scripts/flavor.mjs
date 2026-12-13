// Applies the build flavor to package.json before a native build.
//
//   PIM_FLAVOR=official node scripts/flavor.mjs   → link push + Firebase
//   node scripts/flavor.mjs                        → foss: exclude them (default)
//
// Expo autolinking reads its exclude list from package.json, so it can't be
// switched by an env var alone. Runs automatically on EAS (eas-build-post-install).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const file = join(root, 'package.json');
const pkg = JSON.parse(readFileSync(file, 'utf8'));
const official = process.env.PIM_FLAVOR === 'official';
const PROPRIETARY = ['expo-notifications', '@react-native-firebase/app', '@react-native-firebase/analytics', '@react-native-firebase/crashlytics'];

pkg.expo = pkg.expo ?? {};
pkg.expo.autolinking = pkg.expo.autolinking ?? {};
const others = (pkg.expo.autolinking.exclude ?? []).filter((x) => !PROPRIETARY.includes(x));
pkg.expo.autolinking.exclude = official ? others : [...others, ...PROPRIETARY];
if (pkg.expo.autolinking.exclude.length === 0) delete pkg.expo.autolinking.exclude;
if (Object.keys(pkg.expo.autolinking).length === 0) delete pkg.expo.autolinking;

writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n');
console.log(`[flavor] ${official ? 'official' : 'foss'}: ${official ? 'push + Firebase linked' : 'proprietary modules excluded'}`);
