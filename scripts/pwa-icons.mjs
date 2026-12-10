// Makes the mini-app's install (PWA) icons in public/pwa/ from the app icon sources in assets/
// (made by scripts/apk-icon-sources.mjs from public/wealth-pooling-logo.svg). Run: npm run pwa:icons.
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';

mkdirSync('public/pwa', { recursive: true });
const WHITE = { r: 255, g: 255, b: 255, alpha: 1 };
// "any": the emblem fills the square, as on the Android launcher's legacy icon.
for (const size of [192, 512]) await sharp('assets/icon-only.png').resize(size, size).png().toFile(`public/pwa/icon-${size}.png`);
// iPhone home screen (iOS rounds the corners itself, and ignores transparency).
await sharp('assets/icon-only.png').resize(180, 180).flatten({ background: WHITE }).png().toFile('public/pwa/apple-touch-icon.png');
// "maskable": the launcher may crop to a circle, so the emblem sits inside the centre safe zone on white.
await sharp('assets/icon-foreground.png').resize(512, 512).flatten({ background: WHITE }).png().toFile('public/pwa/icon-maskable-512.png');
console.log('public/pwa/: icon-192, icon-512, icon-maskable-512, apple-touch-icon');
