/* Screenshot-only Metro resolution. Loaded from metro.config.js only when
 * EXPO_PUBLIC_SCREENSHOT_MODE=1; shipping builds never see these aliases. */

const path = require('node:path');

const STUBS = path.resolve(__dirname, 'stubs');

const ALIASES = [
  [/^react-native-ble-plx$/, 'ble-plx.ts'],
  [/^expo-audio$/, 'expo-audio.ts'],
  [/^expo-secure-store$/, 'expo-secure-store.ts'],
  [/^expo-file-system$/, 'expo-file-system.ts'],
  [/^expo-file-system\/legacy$/, 'expo-file-system-legacy.ts'],
  [/^expo-clipboard$/, 'expo-clipboard.ts'],
  [/^expo-crypto$/, 'expo-crypto.ts'],
  [/^expo-auth-session$/, 'expo-auth-session.ts'],
  [/^expo-web-browser$/, 'expo-web-browser.ts'],
  [/^expo-splash-screen$/, 'expo-splash-screen.ts'],
  [/^@react-native-community\/datetimepicker$/, 'datetimepicker.tsx'],
  [/^whisper\.rn(?:\/index)?$/, 'whisper.ts'],
  [/(^|\/)src\/ble\/link-task(?:\.ts)?$/, 'link-task.ts'],
  [/(^|\/)modules\/ble-link$/, 'ble-link.ts'],
  [/(^|\/)components\/splash$/, 'splash.tsx'],
  [/(^|\/)modules\/display-metrics$/, 'display-metrics.ts'],
  [/(^|\/)calendar\/make-reader(?:\.ts)?$/, 'make-reader.ts'],
];

module.exports = function withScreenshotAliases(config) {
  const previous = config.resolver.resolveRequest;

  config.resolver.resolveRequest = (context, moduleName, platform) => {
    for (const [pattern, file] of ALIASES) {
      if (pattern.test(moduleName)) {
        return { type: 'sourceFile', filePath: path.join(STUBS, file) };
      }
    }
    return previous
      ? previous(context, moduleName, platform)
      : context.resolveRequest(context, moduleName, platform);
  };

  return config;
};
