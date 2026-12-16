import crypto from 'crypto';

const KNOWN_INSECURE_DEFAULT = '404E635266556A586E3272357538782F413F4428472B4B6250645367566B5970';
let ephemeralDevSecret: string | null = null;

/**
 * Returns the JWT signing secret from environment configuration.
 * In production, refuses to boot without a strong explicit JWT_SECRET.
 * In development/test, generates a per-process ephemeral secret instead of a hardcoded fallback.
 */
export function getJwtSecret(): string {
  const envSecret = (process.env.JWT_SECRET || '').trim();
  if (envSecret && envSecret !== KNOWN_INSECURE_DEFAULT && envSecret.length >= 32) {
    return envSecret;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'FATAL SECURITY ERROR: JWT_SECRET must be configured in production with at least 32 characters and must not use the example default.'
    );
  }

  if (envSecret && envSecret !== KNOWN_INSECURE_DEFAULT) {
    return envSecret;
  }

  if (!ephemeralDevSecret) {
    ephemeralDevSecret = crypto.randomBytes(48).toString('hex');
    console.warn(
      '⚠️ Security notice: JWT_SECRET not set (or using insecure default). Using an ephemeral per-process secret for this dev session.'
    );
  }
  return ephemeralDevSecret;
}
