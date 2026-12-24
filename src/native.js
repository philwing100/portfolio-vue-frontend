// Android app (Capacitor) integration, T-023. Everything here is a no-op on the website.
//
//  - Login: Google refuses OAuth inside the app's WebView, so login opens in the system browser
//    (Custom Tab) and comes back through the deep link com.phillipring.portfolio://auth?code=...
//    The app proves it started the login with a PKCE verifier: only its SHA-256 (the challenge)
//    goes to the browser, and POST /auth/app/exchange needs the verifier itself.
//  - Over-the-air updates: @capgo/capacitor-updater (self-hosted, see capacitor.config.json)
//    rolls a new web bundle back unless notifyAppReady() is called after the app has mounted.
import { Capacitor } from '@capacitor/core';
import { sha256 } from './sha256.js';

export const APP_SCHEME = 'com.phillipring.portfolio';
const VERIFIER_KEY = 'nativeLoginVerifier';

export const isNative = () => Capacitor.isNativePlatform();

const base64url = (bytes) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Open `url` in the system browser; resolves when the user closes it (or it is closed for them). */
export async function openInSystemBrowser(url) {
  const { Browser } = await import('@capacitor/browser');
  let handle;
  const finished = new Promise((resolve) => {
    handle = Browser.addListener('browserFinished', () => resolve());
  });
  await Browser.open({ url });
  await finished;
  (await handle)?.remove?.();
}

/** Start the Google login in the system browser (does not wait for it). */
export async function startNativeLogin(baseURL) {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64url(sha256(new TextEncoder().encode(verifier)));
  localStorage.setItem(VERIFIER_KEY, verifier);
  const { Browser } = await import('@capacitor/browser');
  await Browser.open({ url: `${baseURL}/auth/google?client=app&challenge=${challenge}` });
}

/**
 * Handle a deep link. Returns true if it was the login callback (whether or not it succeeded).
 * `exchange(code, verifier)` posts to the backend and resolves to the access token.
 */
export async function handleAuthUrl(url, { exchange, onToken }) {
  if (!String(url || '').startsWith(`${APP_SCHEME}://auth`)) return false;
  const code = new URL(url).searchParams.get('code');
  const verifier = localStorage.getItem(VERIFIER_KEY);
  try {
    const { Browser } = await import('@capacitor/browser');
    await Browser.close();
  } catch (e) {
    // Already closed.
  }
  if (!code || !verifier) return true;
  try {
    const token = await exchange(code, verifier);
    localStorage.removeItem(VERIFIER_KEY);
    if (token) await onToken(token);
  } catch (e) {
    console.warn('App login failed', e?.message || e);
  }
  return true;
}

/** Wire deep links (login) on the Android app. Call once at startup. */
export async function initNativeApp({ exchange, onToken }) {
  if (!isNative()) return;
  const { App } = await import('@capacitor/app');
  await App.addListener('appUrlOpen', ({ url }) => handleAuthUrl(url, { exchange, onToken }));
  const launch = await App.getLaunchUrl();
  if (launch?.url) await handleAuthUrl(launch.url, { exchange, onToken });
}

/** Tell the OTA updater this bundle started fine (otherwise it rolls back to the previous one). */
export async function notifyAppReady() {
  if (!isNative()) return;
  try {
    const { CapacitorUpdater } = await import('@capgo/capacitor-updater');
    await CapacitorUpdater.notifyAppReady();
  } catch (e) {
    console.warn('notifyAppReady failed', e?.message || e);
  }
}
