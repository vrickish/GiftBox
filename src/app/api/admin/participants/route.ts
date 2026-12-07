import { isAdminAuthenticated } from '@/lib/admin-auth';
import {
  createSupabaseAdminRosterRepo,
  getAdminRoster,
} from '@/lib/admin-roster';

export async function GET() {
  const authenticated = await isAdminAuthenticated();
  if (!authenticated) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const repo = createSupabaseAdminRosterRepo();
    const roster = await getAdminRoster(repo);
    return Response.json(roster, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (err) {
    console.error('Failed to fetch admin roster:', err);
    return Response.json(
      { error: 'Unable to load participant roster.' },
      { status: 500 }
    );
  }
}
