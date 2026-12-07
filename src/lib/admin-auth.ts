import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';

export const ADMIN_SESSION_COOKIE = 'ayf_admin_session';
const SESSION_DURATION_MS = 24 * 60 * 60 * 1000;
const MIN_SESSION_SECRET_LENGTH = 32;
const MAX_LOGIN_FAILURES = 5;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;

const failedLoginAttempts = new Map<string, { count: number; resetAt: number }>();

function getRequiredEnv(name: 'ADMIN_PASSWORD' | 'SESSION_SECRET'): string {
  const value = process.env[name];
  if (!value || value.trim().length === 0) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  if (name === 'SESSION_SECRET' && value.length < MIN_SESSION_SECRET_LENGTH) {
    throw new Error(
      `SESSION_SECRET must be at least ${MIN_SESSION_SECRET_LENGTH} characters long.`
    );
  }
  return value;
}

/**
 * Ensures both ADMIN_PASSWORD and SESSION_SECRET are valid before auth operations.
 */
export function assertAdminAuthConfigured(): void {
  getRequiredEnv('ADMIN_PASSWORD');
  getRequiredEnv('SESSION_SECRET');
}

function sha256Digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

/**
 * Verifies a candidate admin password in constant time.
 */
export function verifyAdminPassword(candidate: string): boolean {
  const expected = getRequiredEnv('ADMIN_PASSWORD');
  return timingSafeEqual(sha256Digest(candidate), sha256Digest(expected));
}

function signPayload(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
}

function getPasswordFingerprint(password: string, secret: string): string {
  return createHmac('sha256', secret)
    .update(`ayf-admin-pw-v1:${password}`, 'utf8')
    .digest('hex')
    .slice(0, 16);
}

/**
 * Creates a signed, expiring admin session token bound to the current ADMIN_PASSWORD.
 */
export function createAdminSessionToken(nowMs = Date.now()): string {
  if (!Number.isFinite(nowMs)) {
    throw new Error('Invalid timestamp for session token');
  }
  const secret = getRequiredEnv('SESSION_SECRET');
  const password = getRequiredEnv('ADMIN_PASSWORD');
  const expiresAt = String(Math.floor(nowMs) + SESSION_DURATION_MS);
  const fingerprint = getPasswordFingerprint(password, secret);
  const payload = `${expiresAt}.${fingerprint}`;
  const signature = signPayload(`ayf-admin-session-v1:${payload}`, secret);
  return `${payload}.${signature}`;
}

/**
 * Verifies an admin session token's HMAC signature, password binding, and expiration.
 */
export function verifyAdminSessionToken(
  token: string | undefined,
  nowMs = Date.now()
): boolean {
  if (!token || !Number.isFinite(nowMs)) {
    return false;
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    return false;
  }

  const [expiresAtStr, providedFingerprint, providedSig] = parts;
  if (
    !/^\d+$/.test(expiresAtStr) ||
    !/^[0-9a-f]{16}$/i.test(providedFingerprint) ||
    !/^[0-9a-f]{64}$/i.test(providedSig)
  ) {
    return false;
  }

  const expiresAt = Number(expiresAtStr);
  if (!Number.isFinite(expiresAt) || nowMs >= expiresAt) {
    return false;
  }

  const secret = getRequiredEnv('SESSION_SECRET');
  const password = getRequiredEnv('ADMIN_PASSWORD');
  const expectedFingerprint = getPasswordFingerprint(password, secret);

  const payload = `${expiresAtStr}.${providedFingerprint}`;
  const expectedSig = signPayload(`ayf-admin-session-v1:${payload}`, secret);

  const providedSigBuf = Buffer.from(providedSig, 'hex');
  const expectedSigBuf = Buffer.from(expectedSig, 'hex');
  if (providedSigBuf.length !== expectedSigBuf.length) {
    return false;
  }

  const sigMatches = timingSafeEqual(providedSigBuf, expectedSigBuf);
  const fpMatches = timingSafeEqual(
    Buffer.from(providedFingerprint, 'hex'),
    Buffer.from(expectedFingerprint, 'hex')
  );

  return sigMatches && fpMatches;
}

/**
 * Checks whether the current request has a valid admin session cookie.
 */
export async function isAdminAuthenticated(): Promise<boolean> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(ADMIN_SESSION_COOKIE)?.value;
    return verifyAdminSessionToken(token);
  } catch (err) {
    console.error('Admin session verification error:', err);
    return false;
  }
}

export function getAdminCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: Math.floor(SESSION_DURATION_MS / 1000),
  };
}

export function checkLoginRateLimit(
  key: string,
  nowMs = Date.now()
): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  const entry = failedLoginAttempts.get(key);
  if (!entry) {
    return { allowed: true };
  }
  if (nowMs >= entry.resetAt) {
    failedLoginAttempts.delete(key);
    return { allowed: true };
  }
  if (entry.count >= MAX_LOGIN_FAILURES) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - nowMs) / 1000)),
    };
  }
  return { allowed: true };
}

export function recordLoginFailure(key: string, nowMs = Date.now()): void {
  const existing = failedLoginAttempts.get(key);
  if (!existing || nowMs >= existing.resetAt) {
    failedLoginAttempts.set(key, { count: 1, resetAt: nowMs + LOGIN_LOCKOUT_MS });
    return;
  }
  existing.count += 1;
}

export function clearLoginFailures(key: string): void {
  failedLoginAttempts.delete(key);
}

export function resetAllLoginRateLimits(): void {
  failedLoginAttempts.clear();
}
