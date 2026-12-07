import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  lookupMatch,
  resetAllLookupRateLimits,
  validateLookupInput,
  type LookupRepo,
} from '@/lib/lookup';
import type { ExchangeStatus } from '@/lib/registration';

const mockLookupState = {
  status: 'paired' as ExchangeStatus,
  participant: {
    id: 'u-grace',
    full_name: 'Grace Mensah',
    contact: 'grace@example.com',
    access_code: 'AYF72K',
  },
  receiver: {
    full_name: 'Daniel Osei',
    wishlist: 'Study Bible',
  },
  secretGiverForGrace: 'Miriam Boateng',
};

vi.mock('@/lib/supabase', () => ({
  getSupabaseAdmin: () => ({
    from: (table: string) => {
      if (table === 'exchange_config') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  status: mockLookupState.status,
                  event_date: '2026-12-17',
                  budget_info: '$20',
                  announcement: 'Bring wrapped gifts!',
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'participants') {
        return {
          select: () => ({
            eq: (_col1: string, contactVal: string) => ({
              eq: (_col2: string, codeVal: string) => ({
                maybeSingle: async () => {
                  if (
                    contactVal === mockLookupState.participant.contact &&
                    codeVal === mockLookupState.participant.access_code
                  ) {
                    return {
                      data: {
                        id: mockLookupState.participant.id,
                        full_name: mockLookupState.participant.full_name,
                      },
                      error: null,
                    };
                  }
                  return { data: null, error: null };
                },
              }),
            }),
          }),
        };
      }
      // pairings
      return {
        select: () => ({
          eq: (_col: string, giverId: string) => ({
            maybeSingle: async () => {
              if (giverId === mockLookupState.participant.id) {
                return {
                  data: { receiver: mockLookupState.receiver },
                  error: null,
                };
              }
              return { data: null, error: null };
            },
          }),
        }),
      };
    },
  }),
}));

import { POST as lookupPost } from '@/app/api/lookup/route';

function createInMemoryLookupRepo(
  status: ExchangeStatus = 'paired',
  hasPairing = true
): LookupRepo {
  return {
    async getExchangeConfig() {
      return {
        status,
        eventDate: '2026-12-17',
        budgetInfo: '$20',
        announcement: null,
      };
    },
    async findParticipantByCredentials(contact, accessCode) {
      if (contact === 'grace@example.com' && accessCode === 'AYF72K') {
        return { id: 'u1', fullName: 'Grace Mensah' };
      }
      return null;
    },
    async findAssignedReceiver(giverId) {
      if (!hasPairing || giverId !== 'u1') return null;
      return { fullName: 'Daniel Osei', wishlist: 'Study Bible' };
    },
  };
}

describe('validateLookupInput', () => {
  it('normalizes contact and uppercases access code', () => {
    const res = validateLookupInput({
      contact: '  Grace@Example.COM ',
      accessCode: ' ayf72k ',
    });
    expect(res).toEqual({
      ok: true,
      contact: 'grace@example.com',
      accessCode: 'AYF72K',
    });
  });

  it('rejects missing contact or malformed access code', () => {
    expect(
      validateLookupInput({ contact: '', accessCode: 'AYF72K' }).ok
    ).toBe(false);
    expect(
      validateLookupInput({ contact: 'grace@example.com', accessCode: 'AB' }).ok
    ).toBe(false);
    expect(
      validateLookupInput({
        contact: 'grace@example.com',
        accessCode: 'AYF-72K!',
      }).ok
    ).toBe(false);
  });
});

describe('lookupMatch', () => {
  it('returns identical 404 error for unknown contact or wrong code (no oracle)', async () => {
    const repo = createInMemoryLookupRepo('paired');
    const unknownContact = await lookupMatch(repo, {
      contact: 'unknown@example.com',
      accessCode: 'AYF72K',
    });
    const wrongCode = await lookupMatch(repo, {
      contact: 'grace@example.com',
      accessCode: 'WRONG9',
    });

    expect(unknownContact).toEqual(wrongCode);
    expect(unknownContact.ok).toBe(false);
    if (!unknownContact.ok) {
      expect(unknownContact.status).toBe(404);
    }
  });

  it('informs member when pairings have not been generated yet', async () => {
    const repo = createInMemoryLookupRepo('registration_open');
    const result = await lookupMatch(repo, {
      contact: 'grace@example.com',
      accessCode: 'AYF72K',
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.match.paired).toBe(false);
      expect(result.match.giverName).toBe('Grace Mensah');
    }
  });

  it('returns only assigned recipient and never leaks IDs, codes, or who gives to caller', async () => {
    const repo = createInMemoryLookupRepo('paired');
    const result = await lookupMatch(repo, {
      contact: 'grace@example.com',
      accessCode: 'ayf72k',
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.match.paired).toBe(true);
      if (result.match.paired) {
        expect(result.match.receiverName).toBe('Daniel Osei');
        expect(result.match.receiverWishlist).toBe('Study Bible');

        const keys = Object.keys(result.match);
        expect(keys).not.toContain('giverId');
        expect(keys).not.toContain('receiverId');
        expect(keys).not.toContain('accessCode');
        expect(keys).not.toContain('contact');
      }
    }
  });

  it('returns 409 if paired status has no pairing row yet', async () => {
    const repo = createInMemoryLookupRepo('paired', false);
    const result = await lookupMatch(repo, {
      contact: 'grace@example.com',
      accessCode: 'AYF72K',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(409);
    }
  });
});

describe('POST /api/lookup privacy & rate limiting', () => {
  beforeEach(() => {
    resetAllLookupRateLimits();
    mockLookupState.status = 'paired';
  });

  it('returns 400 for malformed JSON or non-object payload', async () => {
    const badJson = await lookupPost(
      new Request('http://localhost/api/lookup', {
        method: 'POST',
        body: '{bad',
      })
    );
    expect(badJson.status).toBe(400);

    const arrayBody = await lookupPost(
      new Request('http://localhost/api/lookup', {
        method: 'POST',
        body: JSON.stringify(['a']),
      })
    );
    expect(arrayBody.status).toBe(400);
  });

  it('returns 200 with Cache-Control: private, no-store and never leaks secret giver', async () => {
    const res = await lookupPost(
      new Request('http://localhost/api/lookup', {
        method: 'POST',
        body: JSON.stringify({
          contact: 'grace@example.com',
          accessCode: 'ayf72k',
        }),
      })
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');

    const text = await res.text();
    expect(text).toContain('Daniel Osei');
    expect(text).not.toContain(mockLookupState.secretGiverForGrace);
    expect(text).not.toContain('u-grace');
    expect(text).not.toContain('AYF72K');
  });

  it('enforces 429 rate limit per contact even with rotating IPs and prevents cross-account reset', async () => {
    for (let i = 0; i < 10; i++) {
      const wrong = await lookupPost(
        new Request('http://localhost/api/lookup', {
          method: 'POST',
          headers: { 'x-forwarded-for': `198.51.100.${i + 10}` },
          body: JSON.stringify({
            contact: 'victim@example.com',
            accessCode: 'WRONG1',
          }),
        })
      );
      expect(wrong.status).toBe(404);
    }

    // A valid lookup for another account must NOT reset victim@example.com's lockout
    const validOther = await lookupPost(
      new Request('http://localhost/api/lookup', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.99' },
        body: JSON.stringify({
          contact: 'grace@example.com',
          accessCode: 'AYF72K',
        }),
      })
    );
    expect(validOther.status).toBe(200);

    const throttled = await lookupPost(
      new Request('http://localhost/api/lookup', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.200' },
        body: JSON.stringify({
          contact: 'victim@example.com',
          accessCode: 'WRONG2',
        }),
      })
    );
    expect(throttled.status).toBe(429);
    expect(throttled.headers.get('retry-after')).toBeTruthy();
  });
});
