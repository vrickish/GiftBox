import { getSupabaseAdmin } from './supabase';
import type { ExchangeConfig, ExchangeStatus } from './registration';

export interface UpdateSettingsInput {
  budgetInfo?: unknown;
  announcement?: unknown;
  eventDate?: unknown;
  markCompleted?: unknown;
}

export interface SettingsUpdatePatch {
  budgetInfo?: string | null;
  announcement?: string | null;
  eventDate?: string;
  status?: ExchangeStatus;
  expectedStatus?: ExchangeStatus;
}

export interface SettingsRepo {
  getExchangeConfig(): Promise<ExchangeConfig>;
  updateExchangeConfig(
    patch: SettingsUpdatePatch
  ): Promise<{ ok: true; config: ExchangeConfig } | { ok: false; reason: 'status_conflict' }>;
}

export type UpdateSettingsResult =
  | { ok: true; status: 200; config: ExchangeConfig }
  | { ok: false; status: 400 | 409; error: string };

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validates and applies updates to event settings (budget, announcement, date, completed archive state).
 */
export async function updateEventSettings(
  repo: SettingsRepo,
  input: UpdateSettingsInput
): Promise<UpdateSettingsResult> {
  if (
    input.budgetInfo !== undefined &&
    input.budgetInfo !== null &&
    typeof input.budgetInfo !== 'string'
  ) {
    return { ok: false, status: 400, error: 'Budget info must be text.' };
  }

  if (
    input.announcement !== undefined &&
    input.announcement !== null &&
    typeof input.announcement !== 'string'
  ) {
    return { ok: false, status: 400, error: 'Announcement must be text.' };
  }

  if (
    input.eventDate !== undefined &&
    typeof input.eventDate !== 'string'
  ) {
    return { ok: false, status: 400, error: 'Event date must be YYYY-MM-DD.' };
  }

  if (
    input.markCompleted !== undefined &&
    typeof input.markCompleted !== 'boolean'
  ) {
    return {
      ok: false,
      status: 400,
      error: 'markCompleted must be a boolean.',
    };
  }

  const patch: SettingsUpdatePatch = {};

  if (input.budgetInfo !== undefined) {
    const budgetTrimmed =
      typeof input.budgetInfo === 'string' ? input.budgetInfo.trim() : '';
    if (budgetTrimmed.length > 120) {
      return {
        ok: false,
        status: 400,
        error: 'Budget info must be 120 characters or fewer.',
      };
    }
    patch.budgetInfo = budgetTrimmed.length > 0 ? budgetTrimmed : null;
  }

  if (input.announcement !== undefined) {
    const announcementTrimmed =
      typeof input.announcement === 'string' ? input.announcement.trim() : '';
    if (announcementTrimmed.length > 500) {
      return {
        ok: false,
        status: 400,
        error: 'Announcement must be 500 characters or fewer.',
      };
    }
    patch.announcement =
      announcementTrimmed.length > 0 ? announcementTrimmed : null;
  }

  if (input.eventDate !== undefined) {
    const candidate = input.eventDate.trim();
    if (!ISO_DATE_PATTERN.test(candidate)) {
      return {
        ok: false,
        status: 400,
        error: 'Event date must be in YYYY-MM-DD format.',
      };
    }
    const parsed = new Date(`${candidate}T00:00:00Z`);
    if (
      Number.isNaN(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== candidate
    ) {
      return { ok: false, status: 400, error: 'Event date is not valid.' };
    }
    patch.eventDate = candidate;
  }

  if (input.markCompleted !== undefined) {
    const current = await repo.getExchangeConfig();
    if (input.markCompleted === true) {
      if (current.status === 'registration_open') {
        return {
          ok: false,
          status: 409,
          error: 'Pairings must be generated before marking the exchange completed.',
        };
      }
      if (current.status === 'paired') {
        patch.status = 'completed';
        patch.expectedStatus = 'paired';
      }
    } else if (input.markCompleted === false && current.status === 'completed') {
      patch.status = 'paired';
      patch.expectedStatus = 'completed';
    }
  }

  const updated = await repo.updateExchangeConfig(patch);
  if (!updated.ok) {
    return {
      ok: false,
      status: 409,
      error: 'Exchange status changed concurrently. Please refresh and try again.',
    };
  }

  return { ok: true, status: 200, config: updated.config };
}

export function createSupabaseSettingsRepo(): SettingsRepo {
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

    async updateExchangeConfig(patch) {
      const updatePayload: {
        budget_info?: string | null;
        announcement?: string | null;
        event_date?: string;
        status?: ExchangeStatus;
        updated_at: string;
      } = {
        updated_at: new Date().toISOString(),
      };

      if (patch.budgetInfo !== undefined) {
        updatePayload.budget_info = patch.budgetInfo;
      }
      if (patch.announcement !== undefined) {
        updatePayload.announcement = patch.announcement;
      }
      if (patch.eventDate !== undefined) {
        updatePayload.event_date = patch.eventDate;
      }
      if (patch.status !== undefined) {
        updatePayload.status = patch.status;
      }

      let query = supabase
        .from('exchange_config')
        .update(updatePayload)
        .eq('id', 1);

      if (patch.expectedStatus !== undefined) {
        query = query.eq('status', patch.expectedStatus);
      }

      const { data, error } = await query
        .select('status, event_date, budget_info, announcement')
        .maybeSingle();

      if (error) {
        throw new Error(`Failed to update exchange config: ${error.message}`);
      }

      if (!data) {
        return { ok: false, reason: 'status_conflict' };
      }

      return {
        ok: true,
        config: {
          status: data.status as ExchangeStatus,
          eventDate: data.event_date,
          budgetInfo: data.budget_info,
          announcement: data.announcement,
        },
      };
    },
  };
}
