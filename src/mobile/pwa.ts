/**
 * The mini-app as an installable web app (PWA): the manifest and home-screen tags, the service worker (public/m-sw.js,
 * scope /m/), and the browser's install offer. Only for the mini-app in a browser: not in the Android or iOS app
 * (Capacitor), which is already installed, and not in development, where a service worker gets in the way.
 */
import { useEffect, useState } from 'react';

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const INSTALLABLE_EVENT = 'how:pwa-installable';
let installPrompt: InstallPromptEvent | null = null;

export function isNativeApp(): boolean {
  const capacitor = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return import.meta.env.VITE_APK === 'true' || Boolean(capacitor?.isNativePlatform?.());
}

/** Opened from the home-screen icon rather than a browser tab. */
export function isInstalledPwa(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
}

export function isIos(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function addHeadTag(tag: 'link' | 'meta', attributes: Record<string, string>): void {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  document.head.appendChild(element);
}

export function setUpMiniAppPwa(): void {
  if (isNativeApp()) return;
  addHeadTag('link', { rel: 'manifest', href: '/m.webmanifest' });
  addHeadTag('meta', { name: 'theme-color', content: '#047857' });
  // iPhone: home-screen icon and full-screen launch.
  addHeadTag('link', { rel: 'apple-touch-icon', href: '/pwa/apple-touch-icon.png' });
  addHeadTag('meta', { name: 'apple-mobile-web-app-capable', content: 'yes' });
  addHeadTag('meta', { name: 'mobile-web-app-capable', content: 'yes' });
  addHeadTag('meta', { name: 'apple-mobile-web-app-title', content: 'House of Wealth' });
  addHeadTag('meta', { name: 'apple-mobile-web-app-status-bar-style', content: 'default' });

  // Android Chrome offers installation through this event; keep it for the Install button.
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event as InstallPromptEvent;
    window.dispatchEvent(new CustomEvent(INSTALLABLE_EVENT));
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    window.dispatchEvent(new CustomEvent(INSTALLABLE_EVENT));
  });

  if (!import.meta.env.DEV && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/m-sw.js', { scope: '/m/' }).catch((error: unknown) => console.warn('Mini-app service worker not registered:', error));
    });
  }
}

/**
 * How this phone can install the mini-app: 'prompt' (Android Chrome's install dialog), 'ios' (Safari's Share ›
 * Add to Home Screen, shown as instructions), or null when it is installed already, is the native app, or the
 * browser offers no way.
 */
export function useInstallOption(): { option: 'prompt' | 'ios' | null; install: () => Promise<boolean> } {
  const [, setTick] = useState(0);
  useEffect(() => {
    const listener = () => setTick((tick) => tick + 1);
    window.addEventListener(INSTALLABLE_EVENT, listener);
    return () => window.removeEventListener(INSTALLABLE_EVENT, listener);
  }, []);
  const option = isNativeApp() || isInstalledPwa() ? null : installPrompt ? 'prompt' : isIos() ? 'ios' : null;
  const install = async () => {
    if (!installPrompt) return false;
    const prompt = installPrompt;
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    installPrompt = null;
    window.dispatchEvent(new CustomEvent(INSTALLABLE_EVENT));
    return outcome === 'accepted';
  };
  return { option, install };
}
