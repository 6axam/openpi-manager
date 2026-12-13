// Metro config: in FOSS builds (default) proprietary JS modules resolve to an
// empty stub so no Google/Firebase code ends up in the bundle either.
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const official = process.env.PIM_FLAVOR === 'official';
const STUBBED = /^(expo-notifications|@react-native-firebase\/(app|analytics|crashlytics))(\/.*)?$/;
const stub = path.join(__dirname, 'src/lib/flavor/proprietary-stub.js');

if (!official) {
  const upstream = config.resolver.resolveRequest;
  config.resolver.resolveRequest = (context, moduleName, platform) => {
    if (STUBBED.test(moduleName)) return { type: 'sourceFile', filePath: stub };
    return upstream ? upstream(context, moduleName, platform) : context.resolveRequest(context, moduleName, platform);
  };
}

module.exports = config;
