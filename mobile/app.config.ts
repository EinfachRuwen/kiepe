import type { ExpoConfig } from 'expo/config';
import pkg from './package.json';

const BUNDLE_ID = process.env.KIEPE_BUNDLE_ID || 'app.kiepe.mobile';
const GROUP = `group.${BUNDLE_ID}`;
/** Fortlaufend: SideStore und Android erkennen daran ein Update. Die CI setzt die Laufnummer. */
const BUILD = Number(process.env.KIEPE_BUILD || 1);

const MIC = 'Kiepe hört zu, wenn du deine Einkäufe ansagst oder den Kochmodus per Stimme steuerst.';
const NEAR = 'Kiepe erinnert dich an deinen Einkaufszettel, wenn du an deinem Laden ankommst. Der Standort bleibt auf dem Gerät.';

const config: ExpoConfig = {
  name: 'Kiepe',
  slug: 'kiepe',
  scheme: 'kiepe',
  version: pkg.version,
  orientation: 'default',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  backgroundColor: '#f3efe6',
  ios: {
    bundleIdentifier: BUNDLE_ID,
    buildNumber: String(BUILD),
    supportsTablet: true,
    icon: { light: './assets/icon.png', dark: './assets/icon-dark.png', tinted: './assets/icon-tinted.png' },
    config: { usesNonExemptEncryption: false },
    infoPlist: {
      CFBundleDevelopmentRegion: 'de',
      CFBundleAllowMixedLocalizations: true,
      UIBackgroundModes: ['audio', 'fetch', 'processing'],
      NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
      NSLocalNetworkUsageDescription: 'Kiepe verbindet sich mit deiner eigenen Kiepe, wenn sie im Heimnetz läuft.',
    },
  },
  android: {
    package: BUNDLE_ID,
    versionCode: BUILD,
    adaptiveIcon: { foregroundImage: './assets/adaptive-foreground.png', monochromeImage: './assets/adaptive-mono.png', backgroundColor: '#f3efe6' },
    predictiveBackGestureEnabled: false,
    // Mikrofon für die Spracheingabe; exakte Wecker, damit der Küchentimer auch im Ruhezustand pünktlich klingelt
    permissions: ['android.permission.RECORD_AUDIO', 'android.permission.USE_EXACT_ALARM', 'android.permission.SCHEDULE_EXACT_ALARM'],
    blockedPermissions: ['android.permission.SYSTEM_ALERT_WINDOW', 'android.permission.WRITE_SETTINGS', 'android.permission.READ_EXTERNAL_STORAGE', 'android.permission.WRITE_EXTERNAL_STORAGE', 'android.permission.READ_MEDIA_IMAGES', 'android.permission.READ_MEDIA_VIDEO'],
  },
  web: { bundler: 'metro', output: 'single', favicon: './assets/favicon.png' },
  experiments: { typedRoutes: false, reactCompiler: false },
  plugins: [
    './plugins/without-push.js', // muss zuerst stehen, dann läuft es zuletzt
    './plugins/release-extensions.js', // ebenso: nach expo-widgets
    'expo-router',
    './plugins/with-release-signing.js',
    'expo-image',
    'expo-secure-store',
    'expo-sqlite',
    'expo-web-browser',
    'expo-sharing',
    'expo-background-task',
    'expo-asset',
    ['expo-audio', { microphonePermission: MIC }],
    'expo-brightness',
    'expo-font',
    ['expo-localization', { supportedLocales: { ios: ['de', 'en'], android: ['de', 'en'] } }],
    ['expo-splash-screen', { image: './assets/splash.png', imageWidth: 132, backgroundColor: '#f3efe6', dark: { image: './assets/splash.png', backgroundColor: '#15120e' } }],
    ['expo-notifications', { icon: './assets/notification.png', color: '#2f6b4f', sounds: ['./assets/timer.wav'] }],
    ['expo-camera', { cameraPermission: 'Kiepe liest mit der Kamera Strichcodes, Kassenbons und Rezepte.', microphonePermission: MIC, barcodeScannerEnabled: true }],
    ['expo-image-picker', { photosPermission: 'Damit du Fotos von Rezepten und Kassenbons auswählen kannst.', cameraPermission: 'Kiepe liest mit der Kamera Strichcodes, Kassenbons und Rezepte.', microphonePermission: MIC }],
    ['expo-speech-recognition', { microphonePermission: MIC, speechRecognitionPermission: 'Kiepe wandelt deine Ansage in Einträge auf der Liste um.' }],
    ['expo-local-authentication', { faceIDPermission: 'Damit nur du Kiepe öffnen kannst, wenn du die Sperre einschaltest.' }],
    ['expo-location', { locationAlwaysAndWhenInUsePermission: NEAR, locationWhenInUsePermission: NEAR, locationAlwaysPermission: NEAR, locationFullAccuracyPermission: NEAR, motionUsagePermission: 'Kiepe wertet keine Bewegungsdaten aus.', isAndroidBackgroundLocationEnabled: true }],
    ['expo-build-properties', { android: { usesCleartextTraffic: true }, ios: { deploymentTarget: '17.0' } }],
    ['expo-widgets', {
      groupIdentifier: GROUP,
      bundleIdentifier: `${BUNDLE_ID}.widgets`,
      widgets: [
        { name: 'KiepeList', displayName: 'Einkaufszettel', description: 'Was noch fehlt, auf einen Blick.', ios: { supportedFamilies: ['systemSmall', 'systemMedium', 'systemLarge', 'accessoryCircular', 'accessoryRectangular', 'accessoryInline'] } },
        { name: 'KiepeToday', displayName: 'Heute', description: 'Das Gericht für heute Abend.', ios: { supportedFamilies: ['systemSmall', 'systemMedium', 'accessoryRectangular'] } },
      ],
    }],
    ['react-native-android-widget', {
      widgets: [
        { name: 'KiepeList', label: 'Einkaufszettel', description: 'Was noch fehlt, auf einen Blick.', minWidth: '180dp', minHeight: '110dp', targetCellWidth: 3, targetCellHeight: 3, resizeMode: 'horizontal|vertical', updatePeriodMillis: 1800000 },
        { name: 'KiepeToday', label: 'Heute', description: 'Das Gericht für heute Abend.', minWidth: '180dp', minHeight: '80dp', targetCellWidth: 3, targetCellHeight: 2, resizeMode: 'horizontal|vertical', updatePeriodMillis: 1800000 },
      ],
    }],
    ['expo-share-intent', {
      iosShareExtensionName: 'An Kiepe',
      iosAppGroupIdentifier: GROUP,
      iosActivationRules: { NSExtensionActivationSupportsWebURLWithMaxCount: 1, NSExtensionActivationSupportsWebPageWithMaxCount: 1, NSExtensionActivationSupportsText: true, NSExtensionActivationSupportsImageWithMaxCount: 5, NSExtensionActivationSupportsFileWithMaxCount: 5 },
      androidIntentFilters: ['text/*', 'image/*', '*/*'],
      androidMultiIntentFilters: ['image/*'],
    }],
    ['expo-quick-actions', { androidIcons: { shortcut: { foregroundImage: './assets/adaptive-foreground.png', backgroundColor: '#f3efe6' } } }],
  ],
};
export default config;
