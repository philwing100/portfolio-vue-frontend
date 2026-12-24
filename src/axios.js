// axios.js
import axios from 'axios';
import store from './store.js';
import { resolveApiUrl } from './apiBase.js';
import { isNative } from './native.js';

const API_URL = resolveApiUrl({
  hostname: window.location.hostname,
  isNative: isNative(),
  isDev: process.env.NODE_ENV === 'development',
  override: process.env.VUE_APP_API_URL,
});

const baseURL = API_URL + '/api'; // Define the base URL here

// Sessions last 4 days (see backend routes/auth.js). Refresh once the token is
// a day old, so anyone who opens the app at least once a day stays logged in.
const REFRESH_AFTER_MS = 24 * 60 * 60 * 1000;
const REFRESH_CHECK_INTERVAL_MS = 60 * 60 * 1000;

let instance = axios.create({
  baseURL, // Use the base URL here
  withCredentials: true, // Include credentials with requests
  credentials: 'include',
});

let refreshPromise = null;

function getToken() {
  return store?.state?.token || localStorage.getItem('token');
}

/** Decode a JWT payload without verifying it (the server verifies). */
function decodeToken(token) {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload));
  } catch (e) {
    return null;
  }
}

/**
 * Ask the backend for a fresh 4-day token. Concurrent callers share one request.
 * Resolves to the new token, or null if the session is gone (401/403).
 * Rejects on network/server errors, so callers can tell "offline" from "logged out".
 */
function refreshToken() {
  if (refreshPromise) return refreshPromise;

  const current = getToken();
  refreshPromise = axios
    .post(`${baseURL}/auth/refresh`, {}, {
      withCredentials: true,
      headers: current ? { authorization: current } : {},
    })
    .then((response) => {
      const newToken = response?.data?.token || response?.data?.accessToken || null;
      if (newToken) store.commit('SET_TOKEN', newToken);
      return newToken;
    })
    .catch((error) => {
      const status = error?.response?.status;
      if (status === 401 || status === 403) return null;
      throw error;
    })
    .finally(() => {
      refreshPromise = null;
    });

  return refreshPromise;
}

/** Refresh if the stored token is at least a day old. Never throws. */
async function ensureFreshToken() {
  const token = getToken();
  if (!token) return null;
  const payload = decodeToken(token);
  if (!payload?.iat) return token;
  if (Date.now() - payload.iat * 1000 < REFRESH_AFTER_MS) return token;
  try {
    return (await refreshToken()) || token;
  } catch (e) {
    return token; // offline: keep the current token and try again later
  }
}

let refreshTimer = null;
/** Keep the session alive while the app is open: hourly check + when the tab becomes visible. */
function startTokenRefreshTimer() {
  if (refreshTimer) return;
  refreshTimer = setInterval(ensureFreshToken, REFRESH_CHECK_INTERVAL_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') ensureFreshToken();
  });
}

instance.interceptors.request.use((config) => {
  const token = getToken();
  if (token) {
    config.headers = config.headers || {};
    config.headers.authorization = `${token}`;
  }
  return config;
});

instance.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error?.config;
    const status = error?.response?.status;
    const isAuthCall = /\/auth\/(refresh|logout)$/.test(original?.url || '');

    // On an auth failure, refresh once and retry the original request.
    if (status === 401 && original && !original._retried && !original.skipAuthRefresh && !isAuthCall && getToken()) {
      original._retried = true;
      let newToken = null;
      try {
        newToken = await refreshToken();
      } catch (e) {
        return Promise.reject(error); // offline: don't log out
      }
      if (newToken) {
        original.headers = original.headers || {};
        original.headers.authorization = newToken;
        return instance(original);
      }
      store.commit('LOGOUT'); // session expired or revoked
    }
    return Promise.reject(error);
  }
);

export {
  instance,
  baseURL,
  refreshToken,
  ensureFreshToken,
  startTokenRefreshTimer,
  decodeToken,
};
