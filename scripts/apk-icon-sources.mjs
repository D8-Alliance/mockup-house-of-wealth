// Makes the source images for the Android app icon and splash screen from public/wealth-pooling-logo.svg.
// Run before `npx capacitor-assets generate --android` (npm run apk:icons does both). Output: assets/*.png.
import sharp from 'sharp';
import { mkdirSync, readFileSync } from 'node:fs';

const svg = readFileSync('public/wealth-pooling-logo.svg', 'utf8')
  // The crescent reaches past the file's 500 x 285 frame: draw on a larger frame, then trim to the emblem.
  .replace(/viewBox="[^"]*"/, 'viewBox="-100 -100 800 600" width="1600" height="1200"');
const WHITE = '#ffffff';

/** The emblem `width` px wide, centred on a `size` px square of `background` (transparent when null). */
async function emblemOn(size, width, background) {
  const trimmed = await sharp(Buffer.from(svg), { density: 300 }).trim().png().toBuffer();
  const emblem = await sharp(trimmed).resize({ width }).png().toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background: background ?? { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: emblem, gravity: 'centre' }])
    .png()
    .toBuffer();
}

mkdirSync('assets', { recursive: true });
const write = async (file, buffer) => sharp(buffer).toFile(`assets/${file}`);
// Legacy icon: the emblem fills most of the square.
await write('icon-only.png', await emblemOn(1024, 820, WHITE));
// Adaptive icon: Android crops to a circle or squircle, so the emblem stays inside the centre safe zone.
await write('icon-foreground.png', await emblemOn(1024, 600, null));
await write('icon-background.png', await sharp({ create: { width: 1024, height: 1024, channels: 4, background: WHITE } }).png().toBuffer());
// Splash: the emblem small in the centre of a white screen, in light and dark mode.
await write('splash.png', await emblemOn(2732, 900, WHITE));
await write('splash-dark.png', await emblemOn(2732, 900, WHITE));
console.log('assets/: icon-only, icon-foreground, icon-background, splash, splash-dark');
