const { getDefaultConfig } = require('expo/metro-config');
const config = getDefaultConfig(__dirname);
// The browser build brings its own SQLite, so the driver's native package must not be bundled.
config.resolver.resolveRequest = (context, name, platform) =>
  platform === 'web' && name === 'better-sqlite3' ? { type: 'empty' } : context.resolveRequest(context, name, platform);
module.exports = config;
