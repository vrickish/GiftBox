import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ADMIN_SESSION_COOKIE,
  createAdminSessionToken,
  resetAllLoginRateLimits,
  verifyAdminPassword,
  verifyAdminSessionToken,
} from '@/lib/admin-auth';
import { getAdminRoster, type AdminRosterRepo } from '@/lib/admin-roster';

const mockCookieStore = new Map<string, string>();

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get(name: string) {
      const value = mockCookieStore.get(name);
      return value !== undefined ? { name, value } : undefined;
    },
  }),
}));

vi.mock('@/lib/supabase', () => ({
  getSupabaseAdmin: () => ({
    from: (table: string) => {
      if (table === 'exchange_config') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  status: 'registration_open',
                  event_date: '2026-12-17',
                  budget_info: '$20',
                  announcement: null,
                },
                error: null,
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          order: async () => ({
            data: [
              {
                id: 'p1',
                full_name: 'Grace Mensah',
                contact: 'grace@example.com',
                wishlist: 'Books',
                access_code: 'AYF72K',
                created_at: '2026-12-07T14:00:00Z',
              },
            ],
            error: null,
          }),
        }),
      };
    },
  }),
}));

import { POST as loginPost } from '@/app/api/admin/login/route';
import { POST as logoutPost } from '@/app/api/admin/logout/route';
import { GET as participantsGet } from '@/app/api/admin/participants/route';

describe('admin-auth', () => {
  const originalPassword = process.env.ADMIN_PASSWORD;
  const originalSecret = process.env.SESSION_SECRET;

  beforeEach(() => {
    process.env.ADMIN_PASSWORD = 'super-secret-password';
    process.env.SESSION_SECRET = '0123456789abcdef0123456789abcdef';
    mockCookieStore.clear();
    resetAllLoginRateLimits();
  });

  afterEach(() => {
    process.env.ADMIN_PASSWORD = originalPassword;
    process.env.SESSION_SECRET = originalSecret;
  });

  it('verifies matching and non-matching admin passwords', () => {
    expect(verifyAdminPassword('super-secret-password')).toBe(true);
    expect(verifyAdminPassword('wrong-password')).toBe(false);
    expect(verifyAdminPassword('')).toBe(false);
  });

  it('throws if ADMIN_PASSWORD is missing or SESSION_SECRET is too short', () => {
    delete process.env.ADMIN_PASSWORD;
    expect(() => verifyAdminPassword('anything')).toThrow();

    process.env.ADMIN_PASSWORD = 'super-secret-password';
    process.env.SESSION_SECRET = 'too-short';
    expect(() => createAdminSessionToken()).toThrow();
  });

  it('creates and verifies signed session tokens with expiration and password binding', () => {
    const now = 1_700_000_000_000;
    const token = createAdminSessionToken(now);

    expect(verifyAdminSessionToken(token, now + 1000)).toBe(true);
    expect(verifyAdminSessionToken(token, now + 25 * 60 * 60 * 1000)).toBe(
      false
    );
    expect(verifyAdminSessionToken(token, Number.NaN)).toBe(false);

    const [expiresAt, fp, sig] = token.split('.');
    const tamperedSig = `${sig.slice(0, -1)}${sig.endsWith('0') ? '1' : '0'}`;
    expect(
      verifyAdminSessionToken(`${expiresAt}.${fp}.${tamperedSig}`, now + 1000)
    ).toBe(false);
    expect(verifyAdminSessionToken('malformed', now)).toBe(false);
    expect(verifyAdminSessionToken(undefined, now)).toBe(false);

    // Rotating ADMIN_PASSWORD invalidates existing sessions
    process.env.ADMIN_PASSWORD = 'rotated-password';
    expect(verifyAdminSessionToken(token, now + 1000)).toBe(false);
  });
});

describe('admin API routes', () => {
  const originalPassword = process.env.ADMIN_PASSWORD;
  const originalSecret = process.env.SESSION_SECRET;

  beforeEach(() => {
    process.env.ADMIN_PASSWORD = 'super-secret-password';
    process.env.SESSION_SECRET = '0123456789abcdef0123456789abcdef';
    mockCookieStore.clear();
    resetAllLoginRateLimits();
  });

  afterEach(() => {
    process.env.ADMIN_PASSWORD = originalPassword;
    process.env.SESSION_SECRET = originalSecret;
  });

  it('POST /api/admin/login validates input, enforces rate limits, and sets cookie on success', async () => {
    const badJson = await loginPost(
      new Request('http://localhost/api/admin/login', {
        method: 'POST',
        body: '{bad',
      })
    );
    expect(badJson.status).toBe(400);

    const emptyPass = await loginPost(
      new Request('http://localhost/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ password: '' }),
      })
    );
    expect(emptyPass.status).toBe(400);

    const longPass = await loginPost(
      new Request('http://localhost/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ password: 'x'.repeat(257) }),
      })
    );
    expect(longPass.status).toBe(400);

    const validPass = await loginPost(
      new Request('http://localhost/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ password: 'super-secret-password' }),
      })
    );
    expect(validPass.status).toBe(200);
    const setCookie = validPass.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${ADMIN_SESSION_COOKIE}=`);
    expect(setCookie.toLowerCase()).toContain('httponly');

    // Rate limit after 5 failed attempts from same IP
    for (let i = 0; i < 5; i++) {
      const wrong = await loginPost(
        new Request('http://localhost/api/admin/login', {
          method: 'POST',
          headers: { 'x-forwarded-for': '203.0.113.10' },
          body: JSON.stringify({ password: 'wrong' }),
        })
      );
      expect(wrong.status).toBe(401);
    }

    const throttled = await loginPost(
      new Request('http://localhost/api/admin/login', {
        method: 'POST',
        headers: { 'x-forwarded-for': '203.0.113.10' },
        body: JSON.stringify({ password: 'super-secret-password' }),
      })
    );
    expect(throttled.status).toBe(429);
    expect(throttled.headers.get('retry-after')).toBeTruthy();
  });

  it('POST /api/admin/logout clears session cookie', async () => {
    const res = await logoutPost();
    expect(res.status).toBe(200);
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${ADMIN_SESSION_COOKIE}=`);
    expect(setCookie.toLowerCase()).toContain('max-age=0');
  });

  it('GET /api/admin/participants enforces auth and returns roster with no-store when authenticated', async () => {
    const unauth = await participantsGet();
    expect(unauth.status).toBe(401);

    const validToken = createAdminSessionToken();
    const [exp, fp, sig] = validToken.split('.');
    const tamperedSig = `${sig.slice(0, -1)}${sig.endsWith('0') ? '1' : '0'}`;
    mockCookieStore.set(ADMIN_SESSION_COOKIE, `${exp}.${fp}.${tamperedSig}`);
    const tampered = await participantsGet();
    expect(tampered.status).toBe(401);

    const expiredToken = createAdminSessionToken(Date.now() - 25 * 60 * 60 * 1000);
    mockCookieStore.set(ADMIN_SESSION_COOKIE, expiredToken);
    const expired = await participantsGet();
    expect(expired.status).toBe(401);

    mockCookieStore.set(ADMIN_SESSION_COOKIE, validToken);
    const authed = await participantsGet();
    expect(authed.status).toBe(200);
    expect(authed.headers.get('cache-control')).toBe('private, no-store');
    const data = (await authed.json()) as { participants: { fullName: string }[] };
    expect(data.participants).toHaveLength(1);
    expect(data.participants[0].fullName).toBe('Grace Mensah');
  });
});

describe('getAdminRoster', () => {
  it('returns exchange config and participant list from repository', async () => {
    const repo: AdminRosterRepo = {
      async getExchangeConfig() {
        return {
          status: 'registration_open',
          eventDate: '2026-12-17',
          budgetInfo: '$15',
          announcement: null,
        };
      },
      async listParticipants() {
        return [
          {
            id: 'p1',
            fullName: 'Grace Mensah',
            contact: 'grace@example.com',
            wishlist: 'Books',
            accessCode: 'AYF72K',
            createdAt: '2026-12-07T14:00:00Z',
          },
        ];
      },
    };

    const roster = await getAdminRoster(repo);
    expect(roster.config.budgetInfo).toBe('$15');
    expect(roster.participants).toHaveLength(1);
    expect(roster.participants[0].accessCode).toBe('AYF72K');
  });
});
