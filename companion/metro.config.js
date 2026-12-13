const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

const config = getDefaultConfig(__dirname);
config.resolver.sourceExts = [...config.resolver.sourceExts, 'mjs', 'cjs'];

/* inlineRem is load-bearing: --radius in global.css is expressed in `rem`, which
 * has no meaning on native unless NativeWind is told what one rem is worth. Drop
 * it and every corner silently goes square-by-accident rather than by design. */
const finalConfig = withNativeWind(config, { input: './global.css', inlineRem: 16 });

/* The stubs are build-time aliases, not a runtime switch: without the env var
 * this branch is not even evaluated, so no fixture or stub reaches an APK. */
module.exports =
  process.env.EXPO_PUBLIC_SCREENSHOT_MODE === '1'
    ? require('./tools/screens/metro')(finalConfig)
    : finalConfig;
