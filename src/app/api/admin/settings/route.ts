import { isAdminAuthenticated } from '@/lib/admin-auth';
import {
  createSupabaseSettingsRepo,
  updateEventSettings,
  type UpdateSettingsInput,
} from '@/lib/settings';

export async function PATCH(request: Request) {
  const authenticated = await isAdminAuthenticated();
  if (!authenticated) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: 'Invalid JSON request body.' },
      { status: 400 }
    );
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return Response.json(
      { error: 'Request body must be a JSON object.' },
      { status: 400 }
    );
  }

  try {
    const repo = createSupabaseSettingsRepo();
    const result = await updateEventSettings(repo, body as UpdateSettingsInput);
    if (!result.ok) {
      return Response.json({ error: result.error }, { status: result.status });
    }

    return Response.json(
      { config: result.config },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (err) {
    console.error('Failed to update event settings:', err);
    return Response.json(
      { error: 'Unable to update event settings.' },
      { status: 500 }
    );
  }
}
