import { randomInt } from 'node:crypto';
import { getSupabaseAdmin } from './supabase';
import type { ExchangeStatus, ParticipantRecord } from './registration';

export interface PairingLink {
  giverId: string;
  receiverId: string;
}

export interface PairingDisplayRow {
  id: string;
  giverId: string;
  giverName: string;
  giverContact: string;
  receiverId: string;
  receiverName: string;
  receiverWishlist: string | null;
  createdAt: string;
}

export interface PairingRepo {
  getExchangeStatus(): Promise<ExchangeStatus>;
  listParticipants(): Promise<ParticipantRecord[]>;
  savePairingsAndLock(
    pairs: PairingLink[]
  ): Promise<
    | { ok: true }
    | {
        ok: false;
        reason: 'already_paired' | 'not_enough_participants' | 'participant_mismatch';
      }
  >;
  resetPairings(): Promise<void>;
  listPairings(): Promise<PairingDisplayRow[]>;
}

/**
 * Generates a uniform single-cycle derangement using Sattolo's algorithm.
 * Works for any N >= 2 (odd or even), guaranteeing zero self-matches and one closed cycle.
 */
export function generateSattoloPairings(participantIds: readonly string[]): PairingLink[] {
  if (participantIds.length < 2) {
    throw new Error('At least 2 participants are required to generate pairings.');
  }

  const uniqueIds = new Set(participantIds);
  if (uniqueIds.size !== participantIds.length) {
    throw new Error('Duplicate participant IDs are not allowed.');
  }

  const receivers = [...participantIds];
  for (let i = receivers.length - 1; i > 0; i--) {
    const j = randomInt(0, i); // strictly < i for Sattolo's single-cycle derangement
    [receivers[i], receivers[j]] = [receivers[j], receivers[i]];
  }

  return participantIds.map((giverId, index) => ({
    giverId,
    receiverId: receivers[index],
  }));
}

export type GeneratePairingsResult =
  | { ok: true; status: 201; pairingsCount: number; warning?: string }
  | { ok: false; status: 400 | 409; error: string };

/**
 * Validates exchange state & participant count, generates Sattolo pairings, and stores them atomically.
 */
export async function generateAndStorePairings(
  repo: PairingRepo
): Promise<GeneratePairingsResult> {
  const status = await repo.getExchangeStatus();
  if (status !== 'registration_open') {
    return {
      ok: false,
      status: 409,
      error: 'Pairings have already been generated. Reset pairings first to re-roll.',
    };
  }

  const participants = await repo.listParticipants();
  if (participants.length < 2) {
    return {
      ok: false,
      status: 400,
      error: 'At least 2 participants must register before generating pairings.',
    };
  }

  const pairs = generateSattoloPairings(participants.map((p) => p.id));
  const saved = await repo.savePairingsAndLock(pairs);

  if (!saved.ok) {
    if (saved.reason === 'already_paired') {
      return {
        ok: false,
        status: 409,
        error: 'Pairings have already been generated. Reset pairings first to re-roll.',
      };
    }
    if (saved.reason === 'not_enough_participants') {
      return {
        ok: false,
        status: 400,
        error: 'At least 2 participants must register before generating pairings.',
      };
    }
    return {
      ok: false,
      status: 409,
      error: 'Participant list changed during pairing. Please try again.',
    };
  }

  const warning =
    participants.length === 2
      ? 'Only 2 participants are registered, so they are paired with each other.'
      : undefined;

  return {
    ok: true,
    status: 201,
    pairingsCount: pairs.length,
    ...(warning ? { warning } : {}),
  };
}

function unwrapRelation<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

export function createSupabasePairingRepo(): PairingRepo {
  const supabase = getSupabaseAdmin();

  return {
    async getExchangeStatus(): Promise<ExchangeStatus> {
      const { data, error } = await supabase
        .from('exchange_config')
        .select('status')
        .eq('id', 1)
        .single();

      if (error || !data) {
        throw new Error(
          `Failed to load exchange status: ${error?.message ?? 'missing config row'}`
        );
      }

      return data.status as ExchangeStatus;
    },

    async listParticipants(): Promise<ParticipantRecord[]> {
      const { data, error } = await supabase
        .from('participants')
        .select('id, full_name, contact, wishlist, access_code, created_at')
        .order('created_at', { ascending: true });

      if (error) {
        throw new Error(`Failed to list participants: ${error.message}`);
      }

      return (data ?? []).map((row) => ({
        id: row.id,
        fullName: row.full_name,
        contact: row.contact,
        wishlist: row.wishlist,
        accessCode: row.access_code,
        createdAt: row.created_at,
      }));
    },

    async savePairingsAndLock(pairs: PairingLink[]) {
      const payload = pairs.map((p) => ({
        giver_id: p.giverId,
        receiver_id: p.receiverId,
      }));

      const { error } = await supabase.rpc('generate_gift_pairings', {
        p_pairs: payload,
      });

      if (error) {
        if (error.message.includes('ALREADY_PAIRED')) {
          return { ok: false, reason: 'already_paired' as const };
        }
        if (error.message.includes('NOT_ENOUGH_PARTICIPANTS')) {
          return { ok: false, reason: 'not_enough_participants' as const };
        }
        if (error.message.includes('PARTICIPANT_COUNT_MISMATCH')) {
          return { ok: false, reason: 'participant_mismatch' as const };
        }
        throw new Error(`Failed to save pairings: ${error.message}`);
      }

      return { ok: true as const };
    },

    async resetPairings(): Promise<void> {
      const { error } = await supabase.rpc('reset_gift_pairings');
      if (error) {
        throw new Error(`Failed to reset pairings: ${error.message}`);
      }
    },

    async listPairings(): Promise<PairingDisplayRow[]> {
      const { data, error } = await supabase
        .from('pairings')
        .select(
          `
          id,
          giver_id,
          receiver_id,
          created_at,
          giver:participants!pairings_giver_id_fkey ( full_name, contact ),
          receiver:participants!pairings_receiver_id_fkey ( full_name, wishlist )
        `
        )
        .order('created_at', { ascending: true });

      if (error) {
        throw new Error(`Failed to list pairings: ${error.message}`);
      }

      const rows: PairingDisplayRow[] = [];
      for (const row of data ?? []) {
        const giver = unwrapRelation<{ full_name: string; contact: string }>(
          row.giver
        );
        const receiver = unwrapRelation<{
          full_name: string;
          wishlist: string | null;
        }>(row.receiver);

        if (!giver || !receiver) {
          throw new Error(`Incomplete pairing row encountered: ${row.id}`);
        }

        rows.push({
          id: row.id,
          giverId: row.giver_id,
          giverName: giver.full_name,
          giverContact: giver.contact,
          receiverId: row.receiver_id,
          receiverName: receiver.full_name,
          receiverWishlist: receiver.wishlist,
          createdAt: row.created_at,
        });
      }

      return rows.sort((a, b) => a.giverName.localeCompare(b.giverName));
    },
  };
}
