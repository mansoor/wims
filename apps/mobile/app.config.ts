import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ExpoConfig } from 'expo/config';

const core = readFileSync(join(__dirname, '../../packages/core/src/config.ts'), 'utf8');
const read = (name: string) => new RegExp(`${name} = '([^']+)'`).exec(core)![1]!;
const name = read('APP_NAME');
const version = read('VERSION');
const [major, minor, patch] = version.split('.').map(Number) as [number, number, number];
/** Permanent. It never contains the display name, because that may change. */
const ID = 'app.homeitems.mobile';

const config: ExpoConfig = {
  name,
  slug: 'home-items',
  scheme: 'homeitems',
  version,
  orientation: 'portrait',
  userInterfaceStyle: 'light',
  icon: './assets/icon.png',
  backgroundColor: '#F3F6F4',
  ios: {
    bundleIdentifier: ID,
    buildNumber: process.env.WIMS_BUILD_NUMBER ?? '1',
    supportsTablet: false,
    config: { usesNonExemptEncryption: false },
    infoPlist: {
      NSLocalNetworkUsageDescription: `${name} uses your home Wi-Fi to reach your family’s own server. Without this, it only works through the public address.`,
      NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
    },
    privacyManifests: {
      NSPrivacyTracking: false,
      NSPrivacyCollectedDataTypes: [],
      NSPrivacyAccessedAPITypes: [
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults', NSPrivacyAccessedAPITypeReasons: ['CA92.1'] },
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryFileTimestamp', NSPrivacyAccessedAPITypeReasons: ['C617.1'] },
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryDiskSpace', NSPrivacyAccessedAPITypeReasons: ['E174.1'] },
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategorySystemBootTime', NSPrivacyAccessedAPITypeReasons: ['35F9.1'] },
      ],
    },
  },
  android: {
    package: ID,
    versionCode: Number(process.env.WIMS_BUILD_NUMBER ?? major * 10_000 + minor * 100 + patch),
    adaptiveIcon: { foregroundImage: './assets/icon-front.png', backgroundColor: '#0E5A48' },
    blockedPermissions: [
      'android.permission.ACCESS_FINE_LOCATION',
      'android.permission.ACCESS_COARSE_LOCATION',
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
    ],
    allowBackup: false,
  },
  web: { bundler: 'metro', output: 'single' },
  plugins: [
    'expo-router',
    'expo-secure-store',
    'expo-sqlite',
    'expo-font',
    ['expo-splash-screen', { image: './assets/splash.png', imageWidth: 160, backgroundColor: '#F3F6F4' }],
    [
      'expo-camera',
      {
        cameraPermission: `${name} uses the camera to photograph rooms, shelves and items, and to scan labels.`,
        microphonePermission: false,
        recordAudioAndroid: false,
      },
    ],
    [
      'expo-image-picker',
      {
        photosPermission: `${name} adds the photos you choose to your items and places.`,
        cameraPermission: `${name} uses the camera to photograph rooms, shelves and items, and to scan labels.`,
        microphonePermission: false,
      },
    ],
    ['expo-contacts', { contactsPermission: `${name} reads a contact only when you pick one as a borrower or lender.` }],
    ['expo-local-authentication', { faceIDPermission: `${name} can use Face ID to lock the app.` }],
    ['expo-notifications', { color: '#0E5A48' }],
    ['expo-build-properties', { android: { minSdkVersion: 30 } }],
    './plugins/local-network.js',
  ],
  experiments: { typedRoutes: false },
};
export default config;
