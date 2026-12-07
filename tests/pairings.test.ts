import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createSupabasePairingRepo,
  generateAndStorePairings,
  generateSattoloPairings,
  type PairingLink,
  type PairingRepo,
} from '@/lib/pairings';
import type { ExchangeStatus, ParticipantRecord } from '@/lib/registration';
import {
  ADMIN_SESSION_COOKIE,
  createAdminSessionToken,
} from '@/lib/admin-auth';

const mockCookieStore = new Map<string, string>();

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get(name: string) {
      const value = mockCookieStore.get(name);
      return value !== undefined ? { name, value } : undefined;
    },
  }),
}));

const mockState = {
  status: 'registration_open' as ExchangeStatus,
  participants: [
    {
      id: 'u1',
      full_name: 'Zara Mensah',
      contact: 'zara@example.com',
      wishlist: 'Journal',
      access_code: 'CODE01',
      created_at: '2026-12-07T15:00:00Z',
    },
    {
      id: 'u2',
      full_name: 'Aaron Osei',
      contact: 'aaron@example.com',
      wishlist: null,
      access_code: 'CODE02',
      created_at: '2026-12-07T15:01:00Z',
    },
    {
      id: 'u3',
      full_name: 'Miriam Boateng',
      contact: 'miriam@example.com',
      wishlist: 'Devotional',
      access_code: 'CODE03',
      created_at: '2026-12-07T15:02:00Z',
    },
  ],
  pairingsRows: [] as Array<{
    id: string;
    giver_id: string;
    receiver_id: string;
    created_at: string;
    giver: { full_name: string; contact: string };
    receiver: { full_name: string; wishlist: string | null };
  }>,
  rpcErrorMessage: null as string | null,
};

const mockResetPairings = vi.fn<() => Promise<void>>();

vi.mock('@/lib/supabase', () => ({
  getSupabaseAdmin: () => ({
    from: (table: string) => {
      if (table === 'exchange_config') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { status: mockState.status },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'participants') {
        return {
          select: () => ({
            order: async () => ({
              data: mockState.participants,
              error: null,
            }),
          }),
        };
      }
      return {
        select: () => ({
          order: async () => ({
            data: mockState.pairingsRows,
            error: null,
          }),
        }),
      };
    },
    rpc: async (fn: string) => {
      if (mockState.rpcErrorMessage) {
        return { error: { message: mockState.rpcErrorMessage } };
      }
      if (fn === 'reset_gift_pairings') {
        await mockResetPairings();
        mockState.status = 'registration_open';
        mockState.pairingsRows = [];
      }
      if (fn === 'generate_gift_pairings') {
        mockState.status = 'paired';
      }
      return { error: null };
    },
  }),
}));

import {
  DELETE as pairingsDelete,
  GET as pairingsGet,
  POST as pairingsPost,
} from '@/app/api/admin/pairings/route';

function makeParticipants(count: number): ParticipantRecord[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `user-${i + 1}`,
    fullName: `Member ${i + 1}`,
    contact: `member${i + 1}@example.com`,
    wishlist: null,
    accessCode: `CODE${String(i + 1).padStart(2, '0')}`,
    createdAt: '2026-12-07T15:00:00Z',
  }));
}

function createInMemoryPairingRepo(
  count: number,
  initialStatus: ExchangeStatus = 'registration_open'
): { repo: PairingRepo; savedPairs: PairingLink[] } {
  let status: ExchangeStatus = initialStatus;
  const participants = makeParticipants(count);
  const savedPairs: PairingLink[] = [];

  const repo: PairingRepo = {
    async getExchangeStatus() {
      return status;
    },
    async listParticipants() {
      return participants;
    },
    async savePairingsAndLock(pairs) {
      if (status !== 'registration_open') {
        return { ok: false, reason: 'already_paired' };
      }
      savedPairs.splice(0, savedPairs.length, ...pairs);
      status = 'paired';
      return { ok: true };
    },
    async resetPairings() {
      savedPairs.length = 0;
      status = 'registration_open';
    },
    async listPairings() {
      return [];
    },
  };

  return { repo, savedPairs };
}

describe('generateSattoloPairings', () => {
  it('throws when fewer than 2 participants or duplicate IDs are provided', () => {
    expect(() => generateSattoloPairings([])).toThrow();
    expect(() => generateSattoloPairings(['only-one'])).toThrow();
    expect(() => generateSattoloPairings(['a', 'a'])).toThrow();
  });

  it.each([2, 3, 15, 50])(
    'produces a single closed derangement cycle for N=%i (odd and even)',
    (n) => {
      const ids = Array.from({ length: n }, (_, i) => `p-${i}`);
      const pairs = generateSattoloPairings(ids);

      expect(pairs).toHaveLength(n);

      const givers = new Set<string>();
      const receivers = new Set<string>();
      const nextByGiver = new Map<string, string>();

      for (const pair of pairs) {
        expect(pair.giverId).not.toBe(pair.receiverId);
        givers.add(pair.giverId);
        receivers.add(pair.receiverId);
        nextByGiver.set(pair.giverId, pair.receiverId);
      }

      expect(givers.size).toBe(n);
      expect(receivers.size).toBe(n);

      // Verify single closed cycle visiting all N nodes
      const visited = new Set<string>();
      let cursor = ids[0];
      for (let step = 0; step < n; step++) {
        expect(visited.has(cursor)).toBe(false);
        visited.add(cursor);
        cursor = nextByGiver.get(cursor)!;
      }
      expect(visited.size).toBe(n);
      expect(cursor).toBe(ids[0]);
    }
  );
});

describe('generateAndStorePairings', () => {
  it('blocks pairing generation with fewer than 2 participants', async () => {
    const { repo } = createInMemoryPairingRepo(1);
    const result = await generateAndStorePairings(repo);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(400);
    }
  });

  it('warns when exactly 2 participants are paired', async () => {
    const { repo, savedPairs } = createInMemoryPairingRepo(2);
    const result = await generateAndStorePairings(repo);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.pairingsCount).toBe(2);
      expect(result.warning).toBeTruthy();
    }
    expect(savedPairs).toHaveLength(2);
  });

  it('rejects generation when already paired (409)', async () => {
    const { repo } = createInMemoryPairingRepo(5, 'paired');
    const result = await generateAndStorePairings(repo);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(409);
    }
  });
});

describe('createSupabasePairingRepo', () => {
  beforeEach(() => {
    mockState.status = 'registration_open';
    mockState.rpcErrorMessage = null;
    mockState.pairingsRows = [];
  });

  it('maps RPC error codes cleanly in savePairingsAndLock', async () => {
    const repo = createSupabasePairingRepo();

    mockState.rpcErrorMessage = 'ALREADY_PAIRED';
    expect(await repo.savePairingsAndLock([])).toEqual({
      ok: false,
      reason: 'already_paired',
    });

    mockState.rpcErrorMessage = 'NOT_ENOUGH_PARTICIPANTS';
    expect(await repo.savePairingsAndLock([])).toEqual({
      ok: false,
      reason: 'not_enough_participants',
    });

    mockState.rpcErrorMessage = 'PARTICIPANT_COUNT_MISMATCH';
    expect(await repo.savePairingsAndLock([])).toEqual({
      ok: false,
      reason: 'participant_mismatch',
    });
  });

  it('joins embedded giver/receiver relations and sorts alphabetically by giverName', async () => {
    mockState.pairingsRows = [
      {
        id: 'pair-1',
        giver_id: 'u1',
        receiver_id: 'u2',
        created_at: '2026-12-07T15:05:00Z',
        giver: { full_name: 'Zara Mensah', contact: 'zara@example.com' },
        receiver: { full_name: 'Aaron Osei', wishlist: null },
      },
      {
        id: 'pair-2',
        giver_id: 'u2',
        receiver_id: 'u3',
        created_at: '2026-12-07T15:05:00Z',
        giver: { full_name: 'Aaron Osei', contact: 'aaron@example.com' },
        receiver: { full_name: 'Miriam Boateng', wishlist: 'Devotional' },
      },
    ];

    const repo = createSupabasePairingRepo();
    const list = await repo.listPairings();
    expect(list).toHaveLength(2);
    expect(list[0].giverName).toBe('Aaron Osei');
    expect(list[0].receiverName).toBe('Miriam Boateng');
    expect(list[0].receiverWishlist).toBe('Devotional');
    expect(list[1].giverName).toBe('Zara Mensah');
  });
});

describe('/api/admin/pairings route handlers', () => {
  const originalPassword = process.env.ADMIN_PASSWORD;
  const originalSecret = process.env.SESSION_SECRET;

  beforeEach(() => {
    process.env.ADMIN_PASSWORD = 'super-secret-password';
    process.env.SESSION_SECRET = '0123456789abcdef0123456789abcdef';
    mockCookieStore.clear();
    mockResetPairings.mockReset();
    mockState.status = 'registration_open';
    mockState.rpcErrorMessage = null;
    mockState.pairingsRows = [];
  });

  afterEach(() => {
    process.env.ADMIN_PASSWORD = originalPassword;
    process.env.SESSION_SECRET = originalSecret;
  });

  it('enforces 401 on GET, POST, and DELETE when unauthenticated', async () => {
    expect((await pairingsGet()).status).toBe(401);
    expect((await pairingsPost()).status).toBe(401);
    expect(
      (
        await pairingsDelete(
          new Request('http://localhost/api/admin/pairings', {
            method: 'DELETE',
            body: JSON.stringify({ confirm: true }),
          })
        )
      ).status
    ).toBe(401);
  });

  it('allows authenticated POST to generate pairings, requires confirm on DELETE, and sets no-store on GET', async () => {
    mockCookieStore.set(ADMIN_SESSION_COOKIE, createAdminSessionToken());

    const created = await pairingsPost();
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as { pairingsCount: number };
    expect(createdBody.pairingsCount).toBe(3);

    const noConfirm = await pairingsDelete(
      new Request('http://localhost/api/admin/pairings', {
        method: 'DELETE',
        body: JSON.stringify({ confirm: false }),
      })
    );
    expect(noConfirm.status).toBe(400);

    const confirmed = await pairingsDelete(
      new Request('http://localhost/api/admin/pairings', {
        method: 'DELETE',
        body: JSON.stringify({ confirm: true }),
      })
    );
    expect(confirmed.status).toBe(200);
    expect(mockResetPairings).toHaveBeenCalledTimes(1);

    const authedGet = await pairingsGet();
    expect(authedGet.status).toBe(200);
    expect(authedGet.headers.get('cache-control')).toBe('private, no-store');
  });
});
