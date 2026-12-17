import { Capacitor } from '@capacitor/core';

export type NetworkErrorCategory =
  | 'NO_INTERNET'
  | 'INVALID_CONFIG'
  | 'CLEARTEXT_BLOCKED'
  | 'TLS_ERROR'
  | 'TIMEOUT'
  | 'AUTH_ERROR'
  | 'PERMISSION_DENIED'
  | 'BACKEND_UNAVAILABLE'
  | 'UNKNOWN';

export interface ClassifiedNetworkError {
  category: NetworkErrorCategory;
  userMessage: string;
  retryable: boolean;
  statusCode?: number;
}

export function isNativeCapacitor(): boolean {
  try {
    return (
      Capacitor.isNativePlatform() ||
      Capacitor.getPlatform() === 'android' ||
      Capacitor.getPlatform() === 'ios'
    );
  } catch {
    return false;
  }
}

function isLocalhostHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1';
}

function isValidCustomOverride(raw: string): boolean {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return false;
  const isLoopback = /^https?:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2)(:\d+)?$/i.test(trimmed);
  if (trimmed.startsWith('https://')) return true;
  if ((import.meta as any).env?.DEV) return true;
  return isLoopback;
}

/**
 * Centralized, environment-aware REST API base URL resolver.
 * - Windows/Desktop Browser on localhost: uses '' so Vite proxy handles /api cleanly.
 * - Android / iOS Capacitor: uses custom_api_base_url (if valid) or VITE_API_BASE_URL / VITE_API_URL.
 *   Never uses localhost on physical Android devices in production.
 * - Production Web: uses VITE_API_BASE_URL / VITE_API_URL (or same-origin '' if served together).
 */
export function resolveApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const customUrl = localStorage.getItem('custom_api_base_url');
    if (customUrl && isValidCustomOverride(customUrl)) {
      return customUrl.trim().replace(/\/api\/?$/, '').replace(/\/+$/, '');
    }
  }

  const envUrl = String(
    (import.meta as any).env?.VITE_API_BASE_URL ||
      (import.meta as any).env?.VITE_API_URL ||
      ''
  )
    .trim()
    .replace(/\/api\/?$/, '')
    .replace(/\/+$/, '');

  if (isNativeCapacitor()) {
    if (envUrl) return envUrl;
    return (import.meta as any).env?.DEV ? 'http://10.0.2.2:8080' : '';
  }

  if (typeof window !== 'undefined' && isLocalhostHost(window.location.hostname)) {
    return '';
  }

  return envUrl;
}

/**
 * Centralized Socket.IO server URL resolver aligned with resolveApiBaseUrl().
 */
export function resolveSocketUrl(): string {
  const apiBase = resolveApiBaseUrl();
  if (apiBase) return apiBase;

  if (typeof window !== 'undefined') {
    return window.location.origin;
  }
  return 'http://localhost:8080';
}

/**
 * Validates whether the resolved backend URL is safe & usable in the current environment.
 */
export function validateApiConfiguration(): { valid: boolean; reason?: string; baseUrl: string } {
  const baseUrl = resolveApiBaseUrl();
  const native = isNativeCapacitor();

  if (native && !baseUrl) {
    return {
      valid: false,
      baseUrl,
      reason: 'Backend API URL is not configured for this Android build (VITE_API_BASE_URL is missing).',
    };
  }

  if (native && !(import.meta as any).env?.DEV && baseUrl.startsWith('http://')) {
    const isLoopback = /^http:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2)(:\d+)?$/i.test(baseUrl);
    if (!isLoopback) {
      return {
        valid: false,
        baseUrl,
        reason: 'Android production builds require HTTPS. Cleartext HTTP LAN URLs are blocked by Android Network Security Policy.',
      };
    }
  }

  return { valid: true, baseUrl };
}

/**
 * Classifies Axios / Fetch / Socket.IO errors into actionable, user-friendly categories.
 */
export function classifyNetworkError(error: any): ClassifiedNetworkError {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      category: 'NO_INTERNET',
      userMessage: 'No internet connection. Please check your Wi-Fi or mobile data and try again.',
      retryable: true,
    };
  }

  const configCheck = validateApiConfiguration();
  if (!configCheck.valid) {
    return {
      category: 'INVALID_CONFIG',
      userMessage: configCheck.reason || 'Invalid API configuration.',
      retryable: false,
    };
  }

  const status = error?.response?.status as number | undefined;
  const rawMsg = String(error?.message || '').toLowerCase();
  const code = String(error?.code || '').toUpperCase();

  if (status === 401) {
    return {
      category: 'AUTH_ERROR',
      statusCode: 401,
      userMessage: error?.response?.data?.message || 'Your session expired. Please sign in again.',
      retryable: false,
    };
  }

  if (status === 403) {
    return {
      category: 'PERMISSION_DENIED',
      statusCode: 403,
      userMessage: error?.response?.data?.message || 'Access denied for your account or organization.',
      retryable: false,
    };
  }

  if (code === 'ECONNABORTED' || rawMsg.includes('timeout')) {
    return {
      category: 'TIMEOUT',
      statusCode: status,
      userMessage: 'The server took too long to respond. Please retry.',
      retryable: true,
    };
  }

  if (rawMsg.includes('cleartext') || rawMsg.includes('err_cleartext_not_permitted')) {
    return {
      category: 'CLEARTEXT_BLOCKED',
      userMessage: 'Insecure HTTP connection blocked on Android. Use an HTTPS backend endpoint.',
      retryable: false,
    };
  }

  if (rawMsg.includes('certificate') || rawMsg.includes('ssl') || rawMsg.includes('tls')) {
    return {
      category: 'TLS_ERROR',
      userMessage: 'Secure TLS/HTTPS connection failed. Verify server certificate and device date/time.',
      retryable: true,
    };
  }

  if (!error?.response || status === 502 || status === 503 || status === 504 || code === 'ERR_NETWORK') {
    return {
      category: 'BACKEND_UNAVAILABLE',
      statusCode: status,
      userMessage: 'Unable to reach the PMS server right now. Please try again in a moment.',
      retryable: true,
    };
  }

  return {
    category: 'UNKNOWN',
    statusCode: status,
    userMessage: error?.response?.data?.message || error?.message || 'An unexpected network error occurred.',
    retryable: true,
  };
}
