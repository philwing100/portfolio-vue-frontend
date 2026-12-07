// Which backend the app talks to (T-023). Shared by axios.js and SignUp.vue.
//
//  1. VUE_APP_API_URL, if set at build time (e.g. a preview backend).
//  2. Dev server opened over the LAN (phone live reload, another PC): the backend on the same host, :3000.
//  3. The Android app (Capacitor): production. Its page is https://localhost, so the old
//     "hostname === localhost" rule would send it to http://localhost:3000 on the phone itself.
//  4. Desktop development on localhost: the local backend.
//  5. Everything else (the deployed website): production.
export const PROD_API_URL = 'https://portfolio-backend-pi-liart.vercel.app';
export const LOCAL_API_URL = 'http://localhost:3000';

const PRIVATE_IPV4 = /^(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/;

export function resolveApiUrl({ hostname, isNative = false, isDev = false, override = '' } = {}) {
  if (override) return String(override).replace(/\/+$/, '');
  if (isDev && PRIVATE_IPV4.test(hostname || '')) return `http://${hostname}:3000`;
  if (isNative) return PROD_API_URL;
  if (hostname === 'localhost') return LOCAL_API_URL;
  return PROD_API_URL;
}
