import { getSupabaseAdmin } from './supabase';
import type {
  ExchangeConfig,
  ExchangeStatus,
  ParticipantRecord,
} from './registration';

export interface AdminRosterData {
  config: ExchangeConfig;
  participants: ParticipantRecord[];
}

export interface AdminRosterRepo {
  getExchangeConfig(): Promise<ExchangeConfig>;
  listParticipants(): Promise<ParticipantRecord[]>;
}

/**
 * Loads the exchange configuration and all registered participants for the admin dashboard.
 */
export async function getAdminRoster(
  repo: AdminRosterRepo
): Promise<AdminRosterData> {
  const [config, participants] = await Promise.all([
    repo.getExchangeConfig(),
    repo.listParticipants(),
  ]);

  return { config, participants };
}

export function createSupabaseAdminRosterRepo(): AdminRosterRepo {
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
  };
}
