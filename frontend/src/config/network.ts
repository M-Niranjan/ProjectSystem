const isDevelopment = import.meta.env.DEV;

const resolveNetworkUrl = (
  raw: string | undefined,
  fallback: string,
  allowHttpInProdSameOrigin = false
): string => {
  const value = raw?.trim() || fallback;
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://127.0.0.1:5174';

  const url = new URL(value, origin);

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Unsupported network protocol');
  }

  if (url.username || url.password || url.search || url.hash) {
    throw new Error('Invalid network configuration');
  }

  const isSameOrigin = typeof window !== 'undefined' && url.origin === window.location.origin;
  if (!isDevelopment && url.protocol !== 'https:' && !(allowHttpInProdSameOrigin && isSameOrigin)) {
    throw new Error('Production requires HTTPS');
  }

  return url.toString().replace(/\/+$/, '');
};

const defaultOrigin =
  typeof window !== 'undefined' && window.location?.origin
    ? window.location.origin
    : 'http://127.0.0.1:5174';

export const API_BASE_URL = resolveNetworkUrl(
  import.meta.env.VITE_API_URL || import.meta.env.VITE_API_BASE_URL,
  '/api',
  true
);

export const SOCKET_BASE_URL = resolveNetworkUrl(
  import.meta.env.VITE_SOCKET_URL || import.meta.env.VITE_API_BASE_URL,
  defaultOrigin,
  true
);

export const NETWORK_CONFIG = Object.freeze({
  apiUrl: API_BASE_URL,
  socketUrl: SOCKET_BASE_URL,
  timeout: 15000,
});
