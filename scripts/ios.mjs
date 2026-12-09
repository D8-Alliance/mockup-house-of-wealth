// Prepares the iOS app of the mini-app (/m): `node scripts/ios.mjs demo` or `node scripts/ios.mjs staging`.
// demo: recorded sample data inside the app, offline. staging: opens the staging site online (real sign-in and data).
// The web part can be built on any computer; the app itself is built in Xcode on a Mac (see PANDUAN_IOS.md).
// Add --open on a Mac to open the project in Xcode afterwards.
import { execSync } from 'node:child_process';

const target = process.argv[2] ?? 'demo';
if (!['demo', 'staging'].includes(target)) throw new Error('Use: node scripts/ios.mjs demo|staging [--open]');

// APK_TARGET is the name capacitor.config.ts reads for both apps.
const env = { ...process.env, APK_TARGET: target };
const run = (command) => execSync(command, { stdio: 'inherit', env });

// The staging app shows the site online, but Capacitor still needs a web folder to copy.
run('npx vite build --mode apk --outDir dist-apk --emptyOutDir');
run('npx cap sync ios');

if (process.argv.includes('--open')) {
  if (process.platform !== 'darwin') console.log('\nXcode only runs on a Mac: copy the project there and run `npx cap open ios`.');
  else run('npx cap open ios');
}
console.log(`\niOS project ready (${target}): ios/App/App.xcodeproj. Build and run it in Xcode on a Mac.`);
