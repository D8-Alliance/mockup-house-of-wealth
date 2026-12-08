import type { CapacitorConfig } from '@capacitor/cli';

/**
 * The Android app (scripts/apk.mjs) and the iOS app (scripts/ios.mjs) come in two kinds, chosen by APK_TARGET:
 * - demo (default): the mini-app bundled in the APK with the recorded demo data; works offline, saves nothing.
 * - staging: the APK opens the staging mini-app online (real Keycloak sign-in, real database). Keycloak's
 *   redirect URIs already cover https://how-staging.alhidayahgroup.com.my/*, so sign-in returns to the app.
 */
const staging = process.env.APK_TARGET === 'staging';

const config: CapacitorConfig = {
  appId: 'my.com.alhidayahgroup.houseofwealth',
  appName: 'House of Wealth',
  webDir: 'dist-apk',
  android: { allowMixedContent: false },
  // Keeps the mini-app clear of the iPhone notch and home indicator (the web pages do not set viewport-fit=cover).
  ios: { contentInset: 'always' },
  ...(staging && {
    server: {
      url: 'https://how-staging.alhidayahgroup.com.my/m/',
      // Keep the sign-in pages inside the app instead of opening the phone's browser.
      allowNavigation: ['how-staging.alhidayahgroup.com.my', 'how-staging-auth.alhidayahgroup.com.my'],
    },
  }),
};

export default config;
