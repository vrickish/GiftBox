import {
  createSupabaseRegistrationRepo,
  registerParticipant,
} from '@/lib/registration';

export async function GET() {
  try {
    const repo = createSupabaseRegistrationRepo();
    const config = await repo.getExchangeConfig();
    return Response.json(config);
  } catch (err) {
    console.error('Failed to load exchange config:', err);
    return Response.json(
      { error: 'Unable to load exchange configuration.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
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
    const repo = createSupabaseRegistrationRepo();
    const result = await registerParticipant(
      repo,
      body as { fullName?: unknown; contact?: unknown; wishlist?: unknown }
    );

    if (!result.ok) {
      return Response.json({ error: result.error }, { status: result.status });
    }

    return Response.json(
      {
        participant: {
          id: result.participant.id,
          fullName: result.participant.fullName,
          contact: result.participant.contact,
          wishlist: result.participant.wishlist,
          accessCode: result.participant.accessCode,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('Registration failed:', err);
    return Response.json(
      { error: 'Registration is temporarily unavailable. Please try again shortly.' },
      { status: 500 }
    );
  }
}
