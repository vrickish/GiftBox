import { NextResponse } from 'next/server';
import {
  ADMIN_SESSION_COOKIE,
  assertAdminAuthConfigured,
  checkLoginRateLimit,
  clearLoginFailures,
  createAdminSessionToken,
  getAdminCookieOptions,
  recordLoginFailure,
  verifyAdminPassword,
} from '@/lib/admin-auth';

const MAX_PASSWORD_LENGTH = 256;

function getClientKey(request: Request): string {
  const forwardedFor = request.headers.get('x-forwarded-for');
  if (forwardedFor) {
    const firstIp = forwardedFor.split(',')[0]?.trim();
    if (firstIp) {
      return firstIp;
    }
  }
  return request.headers.get('x-real-ip')?.trim() || 'global';
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400 }
    );
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json(
      { error: 'Request body must be a JSON object.' },
      { status: 400 }
    );
  }

  const password = (body as { password?: unknown }).password;
  if (typeof password !== 'string' || password.length === 0) {
    return NextResponse.json(
      { error: 'Password is required.' },
      { status: 400 }
    );
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return NextResponse.json(
      { error: 'Password is too long.' },
      { status: 400 }
    );
  }

  const clientKey = getClientKey(request);
  const rateLimit = checkLoginRateLimit(clientKey);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: 'Too many failed login attempts. Please try again later.' },
      {
        status: 429,
        headers: { 'Retry-After': String(rateLimit.retryAfterSeconds) },
      }
    );
  }

  try {
    assertAdminAuthConfigured();

    if (!verifyAdminPassword(password)) {
      recordLoginFailure(clientKey);
      return NextResponse.json(
        { error: 'Invalid admin password.' },
        { status: 401 }
      );
    }

    clearLoginFailures(clientKey);
    const token = createAdminSessionToken();
    const response = NextResponse.json({ ok: true });
    response.cookies.set(ADMIN_SESSION_COOKIE, token, getAdminCookieOptions());
    return response;
  } catch (err) {
    console.error('Admin login error:', err);
    return NextResponse.json(
      { error: 'Admin authentication is not configured.' },
      { status: 500 }
    );
  }
}
