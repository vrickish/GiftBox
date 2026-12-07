import { getSupabaseAdmin } from './supabase';
import {
  normalizeContact,
  type ExchangeConfig,
  type ExchangeStatus,
} from './registration';

export interface LookupInput {
  contact?: unknown;
  accessCode?: unknown;
}

export type LookupMatchResult =
  | {
      ok: true;
      status: 200;
      match:
        | {
            paired: false;
            giverName: string;
            eventDate: string;
            budgetInfo: string | null;
            announcement: string | null;
          }
        | {
            paired: true;
            giverName: string;
            receiverName: string;
            receiverWishlist: string | null;
            eventDate: string;
            budgetInfo: string | null;
            announcement: string | null;
          };
    }
  | { ok: false; status: 400 | 404 | 409; error: string };

export interface LookupRepo {
  getExchangeConfig(): Promise<ExchangeConfig>;
  findParticipantByCredentials(
    contact: string,
    accessCode: string
  ): Promise<{ id: string; fullName: string } | null>;
  findAssignedReceiver(
    giverId: string
  ): Promise<{ fullName: string; wishlist: string | null } | null>;
}

const ACCESS_CODE_PATTERN = /^[A-Z0-9]{4,12}$/;
const MAX_LOOKUP_FAILURES = 10;
const LOOKUP_LOCKOUT_MS = 10 * 60 * 1000;
const MAX_TRACKED_KEYS = 2000;
const failedLookupAttempts = new Map<
  string,
  { count: number; resetAt: number }
>();

function pruneExpired(nowMs: number): void {
  if (failedLookupAttempts.size < MAX_TRACKED_KEYS) {
    return;
  }
  for (const [k, v] of failedLookupAttempts) {
    if (nowMs >= v.resetAt) {
      failedLookupAttempts.delete(k);
    }
  }
  if (failedLookupAttempts.size >= MAX_TRACKED_KEYS) {
    const oldestKey = failedLookupAttempts.keys().next().value;
    if (oldestKey !== undefined) {
      failedLookupAttempts.delete(oldestKey);
    }
  }
}

function checkKeyLimit(
  key: string,
  nowMs: number
): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  const entry = failedLookupAttempts.get(key);
  if (!entry) return { allowed: true };
  if (nowMs >= entry.resetAt) {
    failedLookupAttempts.delete(key);
    return { allowed: true };
  }
  if (entry.count >= MAX_LOOKUP_FAILURES) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - nowMs) / 1000)),
    };
  }
  return { allowed: true };
}

function incrementKeyAttempt(key: string, nowMs: number): void {
  pruneExpired(nowMs);
  const existing = failedLookupAttempts.get(key);
  if (!existing || nowMs >= existing.resetAt) {
    failedLookupAttempts.set(key, {
      count: 1,
      resetAt: nowMs + LOOKUP_LOCKOUT_MS,
    });
    return;
  }
  existing.count += 1;
}

function decrementKeyAttempt(key: string): void {
  const existing = failedLookupAttempts.get(key);
  if (!existing) return;
  if (existing.count <= 1) {
    failedLookupAttempts.delete(key);
  } else {
    existing.count -= 1;
  }
}

/**
 * Atomically reserves an attempt slot before async DB queries to prevent concurrent bursts.
 */
export function reserveLookupAttempt(
  keys: string[],
  nowMs = Date.now()
): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  for (const key of keys) {
    const status = checkKeyLimit(key, nowMs);
    if (!status.allowed) {
      return status;
    }
  }
  for (const key of keys) {
    incrementKeyAttempt(key, nowMs);
  }
  return { allowed: true };
}

/**
 * Refunds reserved attempt slots on a valid lookup (or non-404) without clearing other targets.
 */
export function releaseLookupAttempt(
  keys: string[],
  clearTargetKey?: string
): void {
  for (const key of keys) {
    decrementKeyAttempt(key);
  }
  if (clearTargetKey) {
    failedLookupAttempts.delete(clearTargetKey);
  }
}

export function resetAllLookupRateLimits(): void {
  failedLookupAttempts.clear();
}

/**
 * Validates and normalizes contact + accessCode lookup credentials.
 */
export function validateLookupInput(
  input: LookupInput
):
  | { ok: true; contact: string; accessCode: string }
  | { ok: false; error: string } {
  const rawContact =
    typeof input.contact === 'string' ? input.contact.trim() : '';
  const rawCode =
    typeof input.accessCode === 'string'
      ? input.accessCode.trim().toUpperCase()
      : '';

  if (rawContact.length === 0 || rawContact.length > 254) {
    return {
      ok: false,
      error: 'Please enter the phone number or email you registered with.',
    };
  }

  if (!ACCESS_CODE_PATTERN.test(rawCode)) {
    return {
      ok: false,
      error: 'Please enter your 6-character Access Code.',
    };
  }

  return {
    ok: true,
    contact: normalizeContact(rawContact),
    accessCode: rawCode,
  };
}

/**
 * Privately looks up who the authenticated participant is giving a gift to.
 * Never returns who is giving to the caller.
 */
export async function lookupMatch(
  repo: LookupRepo,
  input: LookupInput
): Promise<LookupMatchResult> {
  const validated = validateLookupInput(input);
  if (!validated.ok) {
    return { ok: false, status: 400, error: validated.error };
  }

  const participant = await repo.findParticipantByCredentials(
    validated.contact,
    validated.accessCode
  );

  if (!participant) {
    return {
      ok: false,
      status: 404,
      error:
        'No matching registration found. Please double-check your contact and Access Code.',
    };
  }

  const config = await repo.getExchangeConfig();

  if (config.status === 'registration_open') {
    return {
      ok: true,
      status: 200,
      match: {
        paired: false,
        giverName: participant.fullName,
        eventDate: config.eventDate,
        budgetInfo: config.budgetInfo,
        announcement: config.announcement,
      },
    };
  }

  const receiver = await repo.findAssignedReceiver(participant.id);
  if (!receiver) {
    return {
      ok: false,
      status: 409,
      error: 'Pairings are currently being updated. Please try again shortly.',
    };
  }

  return {
    ok: true,
    status: 200,
    match: {
      paired: true,
      giverName: participant.fullName,
      receiverName: receiver.fullName,
      receiverWishlist: receiver.wishlist,
      eventDate: config.eventDate,
      budgetInfo: config.budgetInfo,
      announcement: config.announcement,
    },
  };
}

function unwrapRelation<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

export function createSupabaseLookupRepo(): LookupRepo {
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

    async findParticipantByCredentials(contact: string, accessCode: string) {
      const { data, error } = await supabase
        .from('participants')
        .select('id, full_name')
        .eq('contact', contact)
        .eq('access_code', accessCode)
        .maybeSingle();

      if (error) {
        throw new Error(`Failed to verify credentials: ${error.message}`);
      }

      if (!data) {
        return null;
      }

      return {
        id: data.id,
        fullName: data.full_name,
      };
    },

    async findAssignedReceiver(giverId: string) {
      const { data, error } = await supabase
        .from('pairings')
        .select(
          `
          receiver:participants!pairings_receiver_id_fkey ( full_name, wishlist )
        `
        )
        .eq('giver_id', giverId)
        .maybeSingle();

      if (error) {
        throw new Error(`Failed to look up match: ${error.message}`);
      }

      const receiver = unwrapRelation<{
        full_name: string;
        wishlist: string | null;
      }>(data?.receiver);

      if (!receiver) {
        return null;
      }

      return {
        fullName: receiver.full_name,
        wishlist: receiver.wishlist,
      };
    },
  };
}
