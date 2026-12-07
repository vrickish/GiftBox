import {
  createSupabaseLookupRepo,
  lookupMatch,
  releaseLookupAttempt,
  reserveLookupAttempt,
  validateLookupInput,
} from '@/lib/lookup';

function getClientIp(request: Request): string | null {
  const vercelIp = request.headers.get('x-vercel-forwarded-for');
  if (vercelIp) {
    const ip = vercelIp.split(',')[0]?.trim();
    if (ip) return ip;
  }
  const forwardedFor = request.headers.get('x-forwarded-for');
  if (forwardedFor) {
    const ip = forwardedFor.split(',')[0]?.trim();
    if (ip) return ip;
  }
  return request.headers.get('x-real-ip')?.trim() || null;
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

  const input = body as { contact?: unknown; accessCode?: unknown };
  const validated = validateLookupInput(input);
  if (!validated.ok) {
    return Response.json({ error: validated.error }, { status: 400 });
  }

  const contactKey = `contact:${validated.contact}`;
  const clientIp = getClientIp(request);
  const rateLimitKeys = clientIp ? [contactKey, `ip:${clientIp}`] : [contactKey];

  const reservation = reserveLookupAttempt(rateLimitKeys);
  if (!reservation.allowed) {
    return Response.json(
      { error: 'Too many lookup attempts. Please try again later.' },
      {
        status: 429,
        headers: { 'Retry-After': String(reservation.retryAfterSeconds) },
      }
    );
  }

  try {
    const repo = createSupabaseLookupRepo();
    const result = await lookupMatch(repo, input);

    if (!result.ok) {
      if (result.status !== 404) {
        releaseLookupAttempt(rateLimitKeys);
      }
      return Response.json({ error: result.error }, { status: result.status });
    }

    releaseLookupAttempt(rateLimitKeys, contactKey);
    return Response.json(result.match, {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (err) {
    releaseLookupAttempt(rateLimitKeys);
    console.error('Match lookup failed:', err);
    return Response.json(
      { error: 'Match lookup is temporarily unavailable. Please try again.' },
      { status: 500 }
    );
  }
}
