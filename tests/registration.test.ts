import { describe, expect, it } from 'vitest';
import {
  normalizeContact,
  registerParticipant,
  validateRegistrationInput,
  type ExchangeConfig,
  type ExchangeStatus,
  type ParticipantRecord,
  type RegistrationRepo,
} from '@/lib/registration';
import { POST as registerPost } from '@/app/api/register/route';

function createInMemoryRepo(initialStatus: ExchangeStatus = 'registration_open'): {
  repo: RegistrationRepo;
  participants: ParticipantRecord[];
} {
  const participants: ParticipantRecord[] = [];
  const config: ExchangeConfig = {
    status: initialStatus,
    eventDate: '2026-12-17',
    budgetInfo: null,
    announcement: null,
  };

  const repo: RegistrationRepo = {
    async getExchangeConfig() {
      return config;
    },
    async findParticipantByContact(contact: string) {
      return participants.find((p) => p.contact === contact) ?? null;
    },
    async createParticipant(data) {
      if (participants.some((p) => p.contact === data.contact)) {
        return { ok: false, reason: 'duplicate_contact' };
      }
      if (participants.some((p) => p.accessCode === data.accessCode)) {
        return { ok: false, reason: 'duplicate_code' };
      }
      const record: ParticipantRecord = {
        id: `id-${participants.length + 1}`,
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

  return { repo, participants };
}

describe('normalizeContact', () => {
  it('lowercases and trims email addresses', () => {
    expect(normalizeContact('  Grace.Mensah@Example.COM ')).toBe(
      'grace.mensah@example.com'
    );
  });

  it('strips formatting characters from phone numbers while keeping leading +', () => {
    expect(normalizeContact(' +233 (24) 123-4567 ')).toBe('+233241234567');
    expect(normalizeContact('024 123 4567')).toBe('0241234567');
  });
});

describe('validateRegistrationInput', () => {
  it('rejects missing or short full names', () => {
    expect(validateRegistrationInput({ fullName: 'A', contact: '0241234567' }).ok).toBe(
      false
    );
    expect(validateRegistrationInput({ fullName: '   ', contact: '0241234567' }).ok).toBe(
      false
    );
  });

  it('rejects invalid email, non-phone characters, or short phone numbers', () => {
    expect(validateRegistrationInput({ fullName: 'Grace', contact: 'not-an-email@' }).ok).toBe(
      false
    );
    expect(validateRegistrationInput({ fullName: 'Grace', contact: 'not-a-phone-1234567' }).ok).toBe(
      false
    );
    expect(validateRegistrationInput({ fullName: 'Grace', contact: '++1234567' }).ok).toBe(
      false
    );
    expect(validateRegistrationInput({ fullName: 'Grace', contact: '12345' }).ok).toBe(
      false
    );
    expect(
      validateRegistrationInput({
        fullName: 'Grace',
        contact: `${'a'.repeat(250)}@b.com`,
      }).ok
    ).toBe(false);
  });

  it('rejects non-string wishlists and wishlists over 500 characters', () => {
    expect(
      validateRegistrationInput({
        fullName: 'Grace',
        contact: 'grace@example.com',
        wishlist: 12345,
      }).ok
    ).toBe(false);

    expect(
      validateRegistrationInput({
        fullName: 'Grace',
        contact: 'grace@example.com',
        wishlist: 'x'.repeat(501),
      }).ok
    ).toBe(false);
  });
});

describe('registerParticipant', () => {
  it('registers a valid participant and generates a 6-char access code', async () => {
    const { repo } = createInMemoryRepo('registration_open');
    const result = await registerParticipant(repo, {
      fullName: '  Grace Mensah ',
      contact: 'Grace@Example.com',
      wishlist: '  Devotional book  ',
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.status).toBe(201);
      expect(result.participant.fullName).toBe('Grace Mensah');
      expect(result.participant.contact).toBe('grace@example.com');
      expect(result.participant.wishlist).toBe('Devotional book');
      expect(result.participant.accessCode).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/);
    }
  });

  it('rejects duplicate contacts even with different formatting', async () => {
    const { repo } = createInMemoryRepo('registration_open');
    await registerParticipant(repo, {
      fullName: 'Daniel Osei',
      contact: '+233 24 123 4567',
    });

    const dup = await registerParticipant(repo, {
      fullName: 'Daniel Osei',
      contact: '+233-24-123-4567',
    });

    expect(dup.ok).toBe(false);
    if (!dup.ok) {
      expect(dup.status).toBe(409);
    }
  });

  it('blocks registration when pairings have already been generated or completed', async () => {
    for (const status of ['paired', 'completed'] as const) {
      const { repo } = createInMemoryRepo(status);
      const result = await registerParticipant(repo, {
        fullName: 'Samuel Boateng',
        contact: 'samuel@example.com',
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.status).toBe(403);
      }
    }
  });

  it('returns 403 if DB trigger reports registration closed concurrently', async () => {
    const repo: RegistrationRepo = {
      async getExchangeConfig() {
        return {
          status: 'registration_open',
          eventDate: '2026-12-17',
          budgetInfo: null,
          announcement: null,
        };
      },
      async findParticipantByContact() {
        return null;
      },
      async createParticipant() {
        return { ok: false, reason: 'registration_closed' };
      },
    };

    const result = await registerParticipant(repo, {
      fullName: 'Miriam Kwarteng',
      contact: 'miriam@example.com',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(403);
    }
  });

  it('retries when an access code collides and returns 500 if retries exhaust', async () => {
    let attempts = 0;
    const repo: RegistrationRepo = {
      async getExchangeConfig() {
        return {
          status: 'registration_open',
          eventDate: '2026-12-17',
          budgetInfo: null,
          announcement: null,
        };
      },
      async findParticipantByContact() {
        return null;
      },
      async createParticipant(data) {
        attempts += 1;
        if (attempts < 3) {
          return { ok: false, reason: 'duplicate_code' };
        }
        return {
          ok: true,
          participant: {
            id: 'id-retry',
            fullName: data.fullName,
            contact: data.contact,
            wishlist: data.wishlist,
            accessCode: data.accessCode,
            createdAt: new Date().toISOString(),
          },
        };
      },
    };

    const result = await registerParticipant(repo, {
      fullName: 'Abigail Addo',
      contact: '0249998888',
    });

    expect(attempts).toBe(3);
    expect(result.ok).toBe(true);

    const alwaysCollideRepo: RegistrationRepo = {
      ...repo,
      async createParticipant() {
        return { ok: false, reason: 'duplicate_code' };
      },
    };
    const failed = await registerParticipant(alwaysCollideRepo, {
      fullName: 'Abigail Addo',
      contact: '0249998888',
    });
    expect(failed.ok).toBe(false);
    if (!failed.ok) {
      expect(failed.status).toBe(500);
    }
  });
});

describe('POST /api/register route validation', () => {
  it('returns 400 for malformed JSON or non-object payloads', async () => {
    const badJson = await registerPost(
      new Request('http://localhost/api/register', {
        method: 'POST',
        body: '{bad json',
      })
    );
    expect(badJson.status).toBe(400);

    const arrayBody = await registerPost(
      new Request('http://localhost/api/register', {
        method: 'POST',
        body: JSON.stringify(['not', 'an', 'object']),
      })
    );
    expect(arrayBody.status).toBe(400);
  });
});
