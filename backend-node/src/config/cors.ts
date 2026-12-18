/**
 * Centralized CORS origin validation for Express and Socket.IO.
 * Restricts browser origins to configured production domains and local dev hosts.
 */
export function getAllowedOrigins(): string[] {
  const raw = [
    process.env.ALLOWED_ORIGINS || '',
    process.env.CORS_ALLOWED_ORIGINS || '',
    process.env.FRONTEND_URL || '',
    process.env.APP_URL || '',
  ]
    .join(',')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  return Array.from(new Set(raw));
}

export function isOriginAllowed(origin?: string): boolean {
  // Non-browser clients (curl, native Capacitor HTTP, server-to-server) may omit Origin
  if (!origin) return true;

  const normalized = origin.trim().replace(/\/+$/, '');
  const configured = getAllowedOrigins();
  if (configured.includes(normalized)) return true;

  // Capacitor / Ionic native WebView origins
  if (
    normalized === 'capacitor://localhost' ||
    normalized === 'ionic://localhost' ||
    normalized === 'https://localhost' ||
    normalized === 'http://localhost'
  ) {
    return true;
  }

  // Localhost / 127.0.0.1 dev ports
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalized)) {
    return true;
  }

  // Explicit production Vercel origin (never allow arbitrary *.vercel.app tenants)
  const approvedProdOrigins = new Set<string>([
    'https://project-system-zjwq.vercel.app',
  ]);
  if (process.env.VERCEL_URL) {
    approvedProdOrigins.add(`https://${process.env.VERCEL_URL.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '')}`);
  }
  if (approvedProdOrigins.has(normalized)) {
    return true;
  }

  // In non-production dev mode, also allow private LAN dev hosts (e.g. 192.168.x.x)
  if (
    process.env.NODE_ENV !== 'production' &&
    /^https?:\/\/(192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/i.test(normalized)
  ) {
    return true;
  }

  return false;
}
