const isDevelopment = import.meta.env.DEV;

const resolveNetworkUrl = (
  raw: string | undefined,
  fallback: string
): string => {
  const value = raw?.trim() || fallback;

  // Preserve same-origin relative paths (e.g. "/api") directly
  if (value.startsWith('/')) {
    return value.replace(/\/+$/, '') || '/';
  }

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

  if (!isDevelopment && url.protocol !== 'https:') {
    throw new Error('Production requires HTTPS');
  }

  return url.toString().replace(/\/+$/, '');
};

const defaultOrigin =
  typeof window !== 'undefined' && window.location?.origin
    ? window.location.origin
    : 'http://127.0.0.1:5174';

export const API_BASE_URL = resolveNetworkUrl(
  import.meta.env.VITE_API_URL || (isDevelopment ? undefined : import.meta.env.VITE_API_BASE_URL),
  '/api'
);

export const SOCKET_BASE_URL = resolveNetworkUrl(
  isDevelopment ? undefined : (import.meta.env.VITE_SOCKET_URL || import.meta.env.VITE_API_BASE_URL),
  defaultOrigin
);

export const NETWORK_CONFIG = Object.freeze({
  apiUrl: API_BASE_URL,
  socketUrl: SOCKET_BASE_URL,
  timeout: 15000,
});
