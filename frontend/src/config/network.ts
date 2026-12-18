const APPROVED_NATIVE_PROD_ORIGIN = 'https://project-system-zjwq.vercel.app';
const isNativeCapacitor =
  typeof window !== 'undefined' &&
  Boolean((window as any).Capacitor?.isNativePlatform?.());

const currentOrigin =
  typeof window !== 'undefined' && window.location?.origin
    ? window.location.origin
    : 'https://localhost';

const rawApiUrl = (
  import.meta.env.VITE_API_URL ||
  (!import.meta.env.DEV ? import.meta.env.VITE_API_BASE_URL : '') ||
  (isNativeCapacitor && import.meta.env.PROD ? `${APPROVED_NATIVE_PROD_ORIGIN}/api` : '/api')
).trim();

const resolvedBaseInput =
  isNativeCapacitor && import.meta.env.PROD && rawApiUrl.startsWith('/')
    ? `${APPROVED_NATIVE_PROD_ORIGIN}${rawApiUrl}`
    : rawApiUrl;

const rawSocketUrl = (
  import.meta.env.DEV
    ? ''
    : import.meta.env.VITE_SOCKET_URL || import.meta.env.VITE_API_BASE_URL || ''
).trim();

let apiBaseUrl = '/api';
let socketBaseUrl = currentOrigin;
let configError: string | null = null;

try {
  const resolvedApiUrl = new URL(resolvedBaseInput, currentOrigin);

  if (resolvedApiUrl.protocol !== 'http:' && resolvedApiUrl.protocol !== 'https:') {
    throw new Error('Unsupported network protocol');
  }

  if (resolvedApiUrl.username || resolvedApiUrl.password || resolvedApiUrl.search || resolvedApiUrl.hash) {
    throw new Error('Invalid network configuration');
  }

  if (import.meta.env.PROD && resolvedApiUrl.protocol !== 'https:') {
    throw new Error('Production requires HTTPS');
  }

  if (import.meta.env.PROD) {
    const allowedOrigin = isNativeCapacitor ? APPROVED_NATIVE_PROD_ORIGIN : currentOrigin;
    if (resolvedApiUrl.origin !== allowedOrigin) {
      throw new Error('Unapproved production API origin');
    }
  }

  apiBaseUrl = resolvedApiUrl.href.replace(/\/$/, '');

  if (rawSocketUrl) {
    const resolvedSocketUrl = new URL(rawSocketUrl, currentOrigin);
    if (resolvedSocketUrl.protocol !== 'http:' && resolvedSocketUrl.protocol !== 'https:') {
      throw new Error('Unsupported network protocol');
    }
    if (resolvedSocketUrl.username || resolvedSocketUrl.password || resolvedSocketUrl.search || resolvedSocketUrl.hash) {
      throw new Error('Invalid network configuration');
    }
    if (import.meta.env.PROD && resolvedSocketUrl.protocol !== 'https:') {
      throw new Error('Production requires HTTPS');
    }
    socketBaseUrl = resolvedSocketUrl.href.replace(/\/$/, '');
  }
} catch (err) {
  configError = err instanceof Error ? err.message : 'Invalid network configuration';
}

export const NETWORK_CONFIG_ERROR: string | null = configError;
export const API_BASE_URL = apiBaseUrl;
export const SOCKET_BASE_URL = socketBaseUrl;

export const NETWORK_CONFIG = Object.freeze({
  apiUrl: API_BASE_URL,
  socketUrl: SOCKET_BASE_URL,
  timeout: 15000,
});
