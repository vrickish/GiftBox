import { isAdminAuthenticated } from '@/lib/admin-auth';
import {
  createSupabasePairingRepo,
  generateAndStorePairings,
} from '@/lib/pairings';

export async function GET() {
  const authenticated = await isAdminAuthenticated();
  if (!authenticated) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const repo = createSupabasePairingRepo();
    const pairings = await repo.listPairings();
    return Response.json(
      { pairings },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (err) {
    console.error('Failed to fetch pairings:', err);
    return Response.json(
      { error: 'Unable to load pairings.' },
      { status: 500 }
    );
  }
}

export async function POST() {
  const authenticated = await isAdminAuthenticated();
  if (!authenticated) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const repo = createSupabasePairingRepo();
    const result = await generateAndStorePairings(repo);

    if (!result.ok) {
      return Response.json({ error: result.error }, { status: result.status });
    }

    return Response.json(
      {
        pairingsCount: result.pairingsCount,
        ...(result.warning ? { warning: result.warning } : {}),
      },
      { status: result.status }
    );
  } catch (err) {
    console.error('Failed to generate pairings:', err);
    return Response.json(
      { error: 'Unable to generate pairings. Please try again.' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const authenticated = await isAdminAuthenticated();
  if (!authenticated) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: 'Confirmation body is required.' },
      { status: 400 }
    );
  }

  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    (body as { confirm?: unknown }).confirm !== true
  ) {
    return Response.json(
      { error: 'Explicit confirmation is required to reset pairings.' },
      { status: 400 }
    );
  }

  try {
    const repo = createSupabasePairingRepo();
    await repo.resetPairings();
    return Response.json({ ok: true });
  } catch (err) {
    console.error('Failed to reset pairings:', err);
    return Response.json(
      { error: 'Unable to reset pairings. Please try again.' },
      { status: 500 }
    );
  }
}
