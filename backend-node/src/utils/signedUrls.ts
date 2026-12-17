import crypto from 'crypto';
import { getJwtSecret } from '../config/secrets';

export const signUploadPath = (filename: string, organizationId: string, ttlSeconds = 3600): string => {
  const cleanName = filename.replace(/^\/+uploads\//, '');
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const org = organizationId || 'org_default';
  const sig = crypto
    .createHmac('sha256', getJwtSecret())
    .update(`${cleanName}:${org}:${exp}`)
    .digest('hex');
  return `/uploads/${encodeURIComponent(cleanName)}?org=${encodeURIComponent(org)}&exp=${exp}&sig=${sig}`;
};

export const verifyUploadSignature = (
  filename: string,
  organizationId: string,
  expStr: string,
  sigStr: string
): boolean => {
  if (!filename || !expStr || !sigStr) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const org = organizationId || 'org_default';
  const expected = crypto
    .createHmac('sha256', getJwtSecret())
    .update(`${filename}:${org}:${exp}`)
    .digest('hex');
  try {
    const a = Buffer.from(sigStr, 'hex');
    const b = Buffer.from(expected, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
};
