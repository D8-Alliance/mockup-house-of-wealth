// Builds the Android APK of the mini-app (/m): `node scripts/apk.mjs demo` or `node scripts/apk.mjs staging`.
// demo: recorded sample data inside the APK, offline. staging: opens the staging site online (real sign-in and data).
// Output: apk/HouseOfWealth-<target>.apk. Needs the Android SDK (Android Studio) and JDK 17 or 21.
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const target = process.argv[2] ?? 'demo';
if (!['demo', 'staging'].includes(target)) throw new Error('Use: node scripts/apk.mjs demo|staging');

const env = { ...process.env, APK_TARGET: target };
if (!env.ANDROID_HOME) {
  const sdk = path.join(process.env.LOCALAPPDATA ?? path.join(homedir(), 'AppData', 'Local'), 'Android', 'Sdk');
  if (existsSync(sdk)) env.ANDROID_HOME = sdk;
}
const run = (command, cwd = '.') => execSync(command, { stdio: 'inherit', env, cwd });

// The staging APK shows the site online, but Capacitor still needs a web folder to copy.
run('npx vite build --mode apk --outDir dist-apk --emptyOutDir');
run('npx cap sync android');
run(`"${path.resolve('android', process.platform === 'win32' ? 'gradlew.bat' : 'gradlew')}" assembleDebug`, 'android');

mkdirSync('apk', { recursive: true });
const out = path.join('apk', `HouseOfWealth-${target}.apk`);
copyFileSync('android/app/build/outputs/apk/debug/app-debug.apk', out);
console.log(`\nAPK: ${out}`);
