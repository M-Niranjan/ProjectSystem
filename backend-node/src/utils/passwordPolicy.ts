/**
 * Centralized password strength validation for new registrations, invitations, and password resets.
 */
export function validatePasswordStrength(password: string): string | null {
  const clean = String(password || '').trim();
  if (clean.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (clean.length > 128) {
    return 'Password must not exceed 128 characters.';
  }
  if (!/[A-Za-z]/.test(clean) || !/[0-9]/.test(clean)) {
    return 'Password must contain at least one letter and one number.';
  }
  return null;
}
