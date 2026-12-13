// FOSS builds (the default) must not link any proprietary Google/Firebase code.
// See app.config.ts and BUILDING.md.
const official = process.env.PIM_FLAVOR === 'official';
const PROPRIETARY = ['@react-native-firebase/app', '@react-native-firebase/analytics', '@react-native-firebase/crashlytics', 'expo-notifications'];

module.exports = {
  dependencies: official ? {} : Object.fromEntries(PROPRIETARY.map((name) => [name, { platforms: { android: null, ios: null } }])),
};
