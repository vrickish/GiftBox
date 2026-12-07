import { randomInt } from 'node:crypto';
import { getSupabaseAdmin } from './supabase';

export type ExchangeStatus = 'registration_open' | 'paired' | 'completed';

export interface ExchangeConfig {
  status: ExchangeStatus;
  eventDate: string;
  budgetInfo: string | null;
  announcement: string | null;
}

export interface ParticipantRecord {
  id: string;
  fullName: string;
  contact: string;
  wishlist: string | null;
  accessCode: string;
  createdAt: string;
}

export interface RegistrationInput {
  fullName?: unknown;
  contact?: unknown;
  wishlist?: unknown;
}

export interface ValidatedRegistration {
  fullName: string;
  contact: string;
  wishlist: string | null;
}

export type ValidationResult =
  | { ok: true; data: ValidatedRegistration }
  | { ok: false; error: string };

export type RegistrationResult =
  | { ok: true; status: 201; participant: ParticipantRecord }
  | { ok: false; status: 400 | 403 | 409 | 500; error: string };

export type CreateParticipantResult =
  | { ok: true; participant: ParticipantRecord }
  | {
      ok: false;
      reason: 'duplicate_contact' | 'duplicate_code' | 'registration_closed';
    };

export interface RegistrationRepo {
  getExchangeConfig(): Promise<ExchangeConfig>;
  findParticipantByContact(contact: string): Promise<ParticipantRecord | null>;
  createParticipant(data: {
    fullName: string;
    contact: string;
    wishlist: string | null;
    accessCode: string;
  }): Promise<CreateParticipantResult>;
}

// Excludes visually ambiguous characters (0, O, 1, I, L)
const ACCESS_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const ACCESS_CODE_LENGTH = 6;
const MAX_CODE_RETRIES = 5;
const PHONE_CHAR_PATTERN = /^\+?[\d\s().-]+$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Generates a 6-character uppercase access code for private match lookups.
 */
export function generateAccessCode(): string {
  let code = '';
  for (let i = 0; i < ACCESS_CODE_LENGTH; i++) {
    code += ACCESS_CODE_ALPHABET[randomInt(0, ACCESS_CODE_ALPHABET.length)];
  }
  return code;
}

/**
 * Normalizes email addresses (lowercased) or phone numbers (digits + optional leading '+').
 */
export function normalizeContact(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.includes('@')) {
    return trimmed.toLowerCase();
  }
  const hasLeadingPlus = trimmed.startsWith('+');
  const digitsOnly = trimmed.replace(/\D/g, '');
  if (digitsOnly.length > 0) {
    return hasLeadingPlus ? `+${digitsOnly}` : digitsOnly;
  }
  return trimmed.toLowerCase();
}

/**
 * Validates and sanitizes member registration fields.
 */
export function validateRegistrationInput(
  input: RegistrationInput
): ValidationResult {
  const rawName = typeof input.fullName === 'string' ? input.fullName.trim() : '';
  const rawContact = typeof input.contact === 'string' ? input.contact.trim() : '';

  if (
    input.wishlist !== undefined &&
    input.wishlist !== null &&
    typeof input.wishlist !== 'string'
  ) {
    return { ok: false, error: 'Gift wishlist must be text.' };
  }
  const rawWishlist = typeof input.wishlist === 'string' ? input.wishlist.trim() : '';

  if (rawName.length < 2) {
    return { ok: false, error: 'Please enter your full name (at least 2 characters).' };
  }
  if (rawName.length > 100) {
    return { ok: false, error: 'Full name must be 100 characters or fewer.' };
  }
  if (rawContact.length === 0 || rawContact.length > 254) {
    return { ok: false, error: 'Please enter a valid phone number or email address.' };
  }

  let normalizedContact: string;
  if (rawContact.includes('@')) {
    normalizedContact = normalizeContact(rawContact);
    if (!EMAIL_PATTERN.test(normalizedContact)) {
      return { ok: false, error: 'Please enter a valid email address or phone number.' };
    }
  } else {
    if (!PHONE_CHAR_PATTERN.test(rawContact)) {
      return { ok: false, error: 'Please enter a valid phone number or email address.' };
    }
    normalizedContact = normalizeContact(rawContact);
    const digits = normalizedContact.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) {
      return { ok: false, error: 'Please enter a valid phone number or email address.' };
    }
  }

  if (rawWishlist.length > 500) {
    return { ok: false, error: 'Gift wishlist must be 500 characters or fewer.' };
  }

  return {
    ok: true,
    data: {
      fullName: rawName,
      contact: normalizedContact,
      wishlist: rawWishlist.length > 0 ? rawWishlist : null,
    },
  };
}

/**
 * Registers a participant if registration is open and contact is unique.
 */
export async function registerParticipant(
  repo: RegistrationRepo,
  input: RegistrationInput
): Promise<RegistrationResult> {
  const validation = validateRegistrationInput(input);
  if (!validation.ok) {
    return { ok: false, status: 400, error: validation.error };
  }

  const config = await repo.getExchangeConfig();
  if (config.status !== 'registration_open') {
    return {
      ok: false,
      status: 403,
      error: 'Registration is closed because pairings have already been generated.',
    };
  }

  const existing = await repo.findParticipantByContact(validation.data.contact);
  if (existing) {
    return {
      ok: false,
      status: 409,
      error: 'This phone number or email is already registered.',
    };
  }

  for (let attempt = 0; attempt < MAX_CODE_RETRIES; attempt++) {
    const accessCode = generateAccessCode();
    const created = await repo.createParticipant({
      ...validation.data,
      accessCode,
    });

    if (created.ok) {
      return { ok: true, status: 201, participant: created.participant };
    }

    if (created.reason === 'registration_closed') {
      return {
        ok: false,
        status: 403,
        error: 'Registration is closed because pairings have already been generated.',
      };
    }

    if (created.reason === 'duplicate_contact') {
      return {
        ok: false,
        status: 409,
        error: 'This phone number or email is already registered.',
      };
    }
  }

  return {
    ok: false,
    status: 500,
    error: 'Could not generate a unique access code. Please try again.',
  };
}

interface SupabaseParticipantRow {
  id: string;
  full_name: string;
  contact: string;
  wishlist: string | null;
  access_code: string;
  created_at: string;
}

function mapParticipantRow(row: SupabaseParticipantRow): ParticipantRecord {
  return {
    id: row.id,
    fullName: row.full_name,
    contact: row.contact,
    wishlist: row.wishlist,
    accessCode: row.access_code,
    createdAt: row.created_at,
  };
}

export function createSupabaseRegistrationRepo(): RegistrationRepo {
  const supabase = getSupabaseAdmin();

  return {
    async getExchangeConfig(): Promise<ExchangeConfig> {
      const { data, error } = await supabase
        .from('exchange_config')
        .select('status, event_date, budget_info, announcement')
        .eq('id', 1)
        .single();

      if (error || !data) {
        throw new Error(
          `Failed to load exchange config: ${error?.message ?? 'missing config row'}`
        );
      }

      return {
        status: data.status as ExchangeStatus,
        eventDate: data.event_date,
        budgetInfo: data.budget_info,
        announcement: data.announcement,
      };
    },

    async findParticipantByContact(contact: string): Promise<ParticipantRecord | null> {
      const { data, error } = await supabase
        .from('participants')
        .select('id, full_name, contact, wishlist, access_code, created_at')
        .eq('contact', contact)
        .maybeSingle();

      if (error) {
        throw new Error(`Failed to look up participant: ${error.message}`);
      }
      return data ? mapParticipantRow(data) : null;
    },

    async createParticipant(input): Promise<CreateParticipantResult> {
      const { data, error } = await supabase
        .from('participants')
        .insert({
          full_name: input.fullName,
          contact: input.contact,
          wishlist: input.wishlist,
          access_code: input.accessCode,
        })
        .select('id, full_name, contact, wishlist, access_code, created_at')
        .single();

      if (error) {
        if (error.message.includes('REGISTRATION_CLOSED')) {
          return { ok: false, reason: 'registration_closed' };
        }
        if (error.code === '23505') {
          if (error.message.includes('access_code')) {
            return { ok: false, reason: 'duplicate_code' };
          }
          return { ok: false, reason: 'duplicate_contact' };
        }
        throw new Error(`Failed to create participant: ${error.message}`);
      }

      return { ok: true, participant: mapParticipantRow(data) };
    },
  };
}
