const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

const config = getDefaultConfig(__dirname);
config.resolver.sourceExts = [...config.resolver.sourceExts, 'mjs', 'cjs'];

/* inlineRem is load-bearing: --radius in global.css is expressed in `rem`, which
 * has no meaning on native unless NativeWind is told what one rem is worth. Drop
 * it and every corner silently goes square-by-accident rather than by design. */
module.exports = withNativeWind(config, { input: './global.css', inlineRem: 16 });
