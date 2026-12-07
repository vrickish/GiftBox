import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  registerParticipant,
  type ExchangeConfig,
  type ParticipantRecord,
  type RegistrationRepo,
} from '@/lib/registration';
import { getAdminRoster, type AdminRosterRepo } from '@/lib/admin-roster';
import {
  generateAndStorePairings,
  type PairingDisplayRow,
  type PairingLink,
  type PairingRepo,
} from '@/lib/pairings';
import { lookupMatch, type LookupRepo } from '@/lib/lookup';
import { updateEventSettings, type SettingsRepo } from '@/lib/settings';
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

const mockDbConfig: ExchangeConfig = {
  status: 'registration_open',
  eventDate: '2026-12-17',
  budgetInfo: null,
  announcement: null,
};

vi.mock('@/lib/supabase', () => ({
  getSupabaseAdmin: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: {
              status: mockDbConfig.status,
              event_date: mockDbConfig.eventDate,
              budget_info: mockDbConfig.budgetInfo,
              announcement: mockDbConfig.announcement,
            },
            error: null,
          }),
        }),
      }),
      update: (patch: {
        budget_info?: string | null;
        announcement?: string | null;
        event_date?: string;
        status?: ExchangeConfig['status'];
      }) => ({
        eq: () => ({
          select: () => ({
            maybeSingle: async () => {
              if (patch.budget_info !== undefined) {
                mockDbConfig.budgetInfo = patch.budget_info;
              }
              if (patch.announcement !== undefined) {
                mockDbConfig.announcement = patch.announcement;
              }
              if (patch.event_date !== undefined) {
                mockDbConfig.eventDate = patch.event_date;
              }
              if (patch.status !== undefined) {
                mockDbConfig.status = patch.status;
              }
              return {
                data: {
                  status: mockDbConfig.status,
                  event_date: mockDbConfig.eventDate,
                  budget_info: mockDbConfig.budgetInfo,
                  announcement: mockDbConfig.announcement,
                },
                error: null,
              };
            },
          }),
        }),
      }),
    }),
  }),
}));

import { PATCH as settingsPatch } from '@/app/api/admin/settings/route';

function createSharedExchangeStore() {
  let config: ExchangeConfig = {
    status: 'registration_open',
    eventDate: '2026-12-17',
    budgetInfo: null,
    announcement: null,
  };
  const participants: ParticipantRecord[] = [];
  let pairings: PairingLink[] = [];

  const registrationRepo: RegistrationRepo = {
    async getExchangeConfig() {
      return config;
    },
    async findParticipantByContact(contact) {
      return participants.find((p) => p.contact === contact) ?? null;
    },
    async createParticipant(data) {
      if (config.status !== 'registration_open') {
        return { ok: false, reason: 'registration_closed' };
      }
      if (participants.some((p) => p.contact === data.contact)) {
        return { ok: false, reason: 'duplicate_contact' };
      }
      if (participants.some((p) => p.accessCode === data.accessCode)) {
        return { ok: false, reason: 'duplicate_code' };
      }
      const record: ParticipantRecord = {
        id: `p-${participants.length + 1}`,
        fullName: data.fullName,
        contact: data.contact,
        wishlist: data.wishlist,
        accessCode: data.accessCode,
        createdAt: new Date().toISOString(),
      };
      participants.push(record);
      return { ok: true, participant: record };
    },
  };

  const adminRosterRepo: AdminRosterRepo = {
    async getExchangeConfig() {
      return config;
    },
    async listParticipants() {
      return [...participants];
    },
  };

  const pairingRepo: PairingRepo = {
    async getExchangeStatus() {
      return config.status;
    },
    async listParticipants() {
      return [...participants];
    },
    async savePairingsAndLock(pairs) {
      if (config.status !== 'registration_open') {
        return { ok: false, reason: 'already_paired' };
      }
      pairings = [...pairs];
      config = { ...config, status: 'paired' };
      return { ok: true };
    },
    async resetPairings() {
      pairings = [];
      config = { ...config, status: 'registration_open' };
    },
    async listPairings(): Promise<PairingDisplayRow[]> {
      const byId = new Map(participants.map((p) => [p.id, p]));
      return pairings
        .map((pair, idx) => {
          const giver = byId.get(pair.giverId)!;
          const receiver = byId.get(pair.receiverId)!;
          return {
            id: `pair-${idx + 1}`,
            giverId: giver.id,
            giverName: giver.fullName,
            giverContact: giver.contact,
            receiverId: receiver.id,
            receiverName: receiver.fullName,
            receiverWishlist: receiver.wishlist,
            createdAt: new Date().toISOString(),
          };
        })
        .sort((a, b) => a.giverName.localeCompare(b.giverName));
    },
  };

  const lookupRepo: LookupRepo = {
    async getExchangeConfig() {
      return config;
    },
    async findParticipantByCredentials(contact, accessCode) {
      const found = participants.find(
        (p) => p.contact === contact && p.accessCode === accessCode
      );
      return found ? { id: found.id, fullName: found.fullName } : null;
    },
    async findAssignedReceiver(giverId) {
      const pair = pairings.find((p) => p.giverId === giverId);
      if (!pair) return null;
      const receiver = participants.find((p) => p.id === pair.receiverId);
      return receiver
        ? { fullName: receiver.fullName, wishlist: receiver.wishlist }
        : null;
    },
  };

  const settingsRepo: SettingsRepo = {
    async getExchangeConfig() {
      return config;
    },
    async updateExchangeConfig(patch) {
      if (
        patch.expectedStatus !== undefined &&
        config.status !== patch.expectedStatus
      ) {
        return { ok: false, reason: 'status_conflict' };
      }
      config = {
        ...config,
        ...(patch.budgetInfo !== undefined
          ? { budgetInfo: patch.budgetInfo }
          : {}),
        ...(patch.announcement !== undefined
          ? { announcement: patch.announcement }
          : {}),
        ...(patch.eventDate !== undefined
          ? { eventDate: patch.eventDate }
          : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
      };
      return { ok: true, config };
    },
  };

  return {
    registrationRepo,
    adminRosterRepo,
    pairingRepo,
    lookupRepo,
    settingsRepo,
  };
}

describe('Event Settings validation, routes & concurrency', () => {
  const originalPassword = process.env.ADMIN_PASSWORD;
  const originalSecret = process.env.SESSION_SECRET;

  beforeEach(() => {
    process.env.ADMIN_PASSWORD = 'super-secret-password';
    process.env.SESSION_SECRET = '0123456789abcdef0123456789abcdef';
    mockCookieStore.clear();
    mockDbConfig.status = 'registration_open';
    mockDbConfig.eventDate = '2026-12-17';
    mockDbConfig.budgetInfo = null;
    mockDbConfig.announcement = null;
  });

  afterEach(() => {
    process.env.ADMIN_PASSWORD = originalPassword;
    process.env.SESSION_SECRET = originalSecret;
  });

  it('PATCH /api/admin/settings enforces 401, validates JSON, and updates settings when authenticated', async () => {
    const unauth = await settingsPatch(
      new Request('http://localhost/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({ budgetInfo: '$20' }),
      })
    );
    expect(unauth.status).toBe(401);

    mockCookieStore.set(ADMIN_SESSION_COOKIE, createAdminSessionToken());

    const badJson = await settingsPatch(
      new Request('http://localhost/api/admin/settings', {
        method: 'PATCH',
        body: '{bad',
      })
    );
    expect(badJson.status).toBe(400);

    const updated = await settingsPatch(
      new Request('http://localhost/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({ budgetInfo: 'GHS 150' }),
      })
    );
    expect(updated.status).toBe(200);
    expect(updated.headers.get('cache-control')).toBe('private, no-store');
    const body = (await updated.json()) as { config: ExchangeConfig };
    expect(body.config.budgetInfo).toBe('GHS 150');
  });

  it('rejects empty/invalid dates, premature completion, and concurrent status conflicts', async () => {
    const store = createSharedExchangeStore();

    const emptyDate = await updateEventSettings(store.settingsRepo, {
      eventDate: '   ',
    });
    expect(emptyDate.ok).toBe(false);
    if (!emptyDate.ok) {
      expect(emptyDate.status).toBe(400);
    }

    const badDate = await updateEventSettings(store.settingsRepo, {
      eventDate: '2026-02-31',
    });
    expect(badDate.ok).toBe(false);
    if (!badDate.ok) {
      expect(badDate.status).toBe(400);
    }

    const prematureComplete = await updateEventSettings(store.settingsRepo, {
      markCompleted: true,
    });
    expect(prematureComplete.ok).toBe(false);
    if (!prematureComplete.ok) {
      expect(prematureComplete.status).toBe(409);
    }

    const conflictRepo: SettingsRepo = {
      async getExchangeConfig() {
        return {
          status: 'paired',
          eventDate: '2026-12-17',
          budgetInfo: null,
          announcement: null,
        };
      },
      async updateExchangeConfig() {
        return { ok: false, reason: 'status_conflict' };
      },
    };
    const conflict = await updateEventSettings(conflictRepo, {
      markCompleted: true,
    });
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) {
      expect(conflict.status).toBe(409);
    }
  });
});

describe('End-to-End Gift Exchange Lifecycle (odd group size N=5)', () => {
  it('runs registration -> settings -> pairing -> private lookup -> master list -> archive', async () => {
    const store = createSharedExchangeStore();

    // 1. Register 5 participants (odd count)
    const inputs = [
      { fullName: 'Grace Mensah', contact: 'grace@ayf.org', wishlist: 'Journal' },
      { fullName: 'Daniel Osei', contact: '+233 24 111 2222', wishlist: 'Mug' },
      { fullName: 'Miriam Boateng', contact: 'miriam@ayf.org', wishlist: 'Books' },
      { fullName: 'Samuel Addo', contact: '0243334444', wishlist: 'Socks' },
      { fullName: 'Abigail Tetteh', contact: 'abigail@ayf.org', wishlist: null },
    ];

    const registered: ParticipantRecord[] = [];
    for (const input of inputs) {
      const res = await registerParticipant(store.registrationRepo, input);
      expect(res.ok).toBe(true);
      if (res.ok) {
        registered.push(res.participant);
      }
    }
    expect(registered).toHaveLength(5);

    // 2. Admin updates event settings
    const settingsRes = await updateEventSettings(store.settingsRepo, {
      eventDate: '2026-12-17',
      budgetInfo: 'GHS 150',
      announcement: 'Meet at AYF Hall at 5:00 PM!',
    });
    expect(settingsRes.ok).toBe(true);

    // 3. Before pairing, lookup reports paired: false with event details
    const earlyLookup = await lookupMatch(store.lookupRepo, {
      contact: registered[0].contact,
      accessCode: registered[0].accessCode,
    });
    expect(earlyLookup.ok).toBe(true);
    if (earlyLookup.ok) {
      expect(earlyLookup.match.paired).toBe(false);
      expect(earlyLookup.match.budgetInfo).toBe('GHS 150');
    }

    // 4. Admin generates pairings
    const pairRes = await generateAndStorePairings(store.pairingRepo);
    expect(pairRes.ok).toBe(true);
    if (pairRes.ok) {
      expect(pairRes.pairingsCount).toBe(5);
    }

    // 5. Late registration is rejected
    const lateReg = await registerParticipant(store.registrationRepo, {
      fullName: 'Latecomer',
      contact: 'late@ayf.org',
    });
    expect(lateReg.ok).toBe(false);
    if (!lateReg.ok) {
      expect(lateReg.status).toBe(403);
    }

    // 6. Every member privately checks their recipient (no self-match, full bijection)
    const seenReceivers = new Set<string>();
    for (const member of registered) {
      const lookup = await lookupMatch(store.lookupRepo, {
        contact: member.contact,
        accessCode: member.accessCode,
      });
      expect(lookup.ok).toBe(true);
      if (lookup.ok && lookup.match.paired) {
        expect(lookup.match.receiverName).not.toBe(member.fullName);
        expect(lookup.match.budgetInfo).toBe('GHS 150');
        expect(lookup.match.announcement).toBe('Meet at AYF Hall at 5:00 PM!');
        seenReceivers.add(lookup.match.receiverName);
      }
    }
    expect(seenReceivers.size).toBe(5);

    // 7. Admin views complete master list & marks exchange completed without wiping settings
    const roster = await getAdminRoster(store.adminRosterRepo);
    expect(roster.participants).toHaveLength(5);
    expect(roster.config.status).toBe('paired');

    const masterList = await store.pairingRepo.listPairings();
    expect(masterList).toHaveLength(5);

    const archived = await updateEventSettings(store.settingsRepo, {
      markCompleted: true,
    });
    expect(archived.ok).toBe(true);
    if (archived.ok) {
      expect(archived.config.status).toBe('completed');
      expect(archived.config.budgetInfo).toBe('GHS 150');
      expect(archived.config.announcement).toBe('Meet at AYF Hall at 5:00 PM!');
    }

    // 8. Admin can unarchive back to paired
    const unarchived = await updateEventSettings(store.settingsRepo, {
      markCompleted: false,
    });
    expect(unarchived.ok).toBe(true);
    if (unarchived.ok) {
      expect(unarchived.config.status).toBe('paired');
    }
  });
});
