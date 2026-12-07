'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';

type MatchPayload =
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

interface MatchLookupFormProps {
  initialCode?: string;
}

function formatEventDate(isoDate: string): string {
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(parsed);
}

export function MatchLookupForm({ initialCode = '' }: MatchLookupFormProps) {
  const [contact, setContact] = useState('');
  const [accessCode, setAccessCode] = useState(
    initialCode.trim().toUpperCase()
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [match, setMatch] = useState<MatchPayload | null>(null);
  const activeRef = useRef(true);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Clear revealed match, credentials, and in-flight requests whenever route hides (<Activity>) or unmounts
  useEffect(() => {
    activeRef.current = true;
    return () => {
      activeRef.current = false;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      setMatch(null);
      setContact('');
      setAccessCode(initialCode.trim().toUpperCase());
      setError(null);
      setSubmitting(false);
    };
  }, [initialCode]);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch('/api/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contact, accessCode }),
        signal: controller.signal,
      });

      let payload: (MatchPayload & { error?: unknown }) | { error?: unknown } | null =
        null;
      try {
        payload = (await res.json()) as
          | (MatchPayload & { error?: unknown })
          | { error?: unknown };
      } catch {
        payload = null;
      }

      if (!activeRef.current) return;

      if (
        !res.ok ||
        !payload ||
        typeof payload !== 'object' ||
        Array.isArray(payload) ||
        !('paired' in payload)
      ) {
        const message =
          payload &&
          typeof payload === 'object' &&
          'error' in payload &&
          typeof payload.error === 'string'
            ? payload.error
            : `Unable to look up your match (status ${res.status}). Please try again.`;
        setError(message);
        return;
      }

      setMatch(payload);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      if (activeRef.current) {
        setError('Network error. Please check your connection and try again.');
      }
    } finally {
      if (activeRef.current) {
        setSubmitting(false);
      }
    }
  }

  function handleResetView() {
    setMatch(null);
    setError(null);
    setContact('');
    setAccessCode('');
  }

  if (match) {
    const formattedDate = formatEventDate(match.eventDate);

    if (!match.paired) {
      return (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-6 sm:p-8 shadow-sm text-center space-y-4">
          <div className="inline-flex items-center gap-2 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">
            Pairings Not Drawn Yet
          </div>
          <h2 className="text-2xl font-bold text-slate-900">
            Hi {match.giverName}!
          </h2>
          <p className="text-sm text-slate-600">
            Your registration is confirmed, and the admin hasn&apos;t generated
            the gift pairings yet. Check back soon before{' '}
            <span className="font-semibold">{formattedDate}</span>!
          </p>
          {(match.budgetInfo || match.announcement) && (
            <div className="rounded-xl border border-amber-200/80 bg-white/80 p-3.5 text-left text-xs sm:text-sm text-amber-950 space-y-1">
              {match.budgetInfo && (
                <p>
                  <span className="font-semibold">Suggested Budget:</span>{' '}
                  {match.budgetInfo}
                </p>
              )}
              {match.announcement && <p>{match.announcement}</p>}
            </div>
          )}
          <button
            type="button"
            onClick={handleResetView}
            className="mt-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition cursor-pointer"
          >
            Check Another Code
          </button>
        </div>
      );
    }

    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-6 sm:p-8 shadow-sm space-y-5">
        <div className="text-center">
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-800">
            Private Match Revealed
          </p>
          <p className="mt-1 text-sm text-slate-600">
            Hi <span className="font-semibold text-slate-900">{match.giverName}</span>,
            you are giving a gift to:
          </p>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-white p-6 text-center shadow-xs">
          <p className="text-2xl sm:text-3xl font-extrabold text-emerald-800">
            {match.receiverName}
          </p>

          <div className="mt-4 border-t border-slate-100 pt-4 text-left">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Their Gift Wishlist / Ideas
            </p>
            <p className="mt-1 text-sm text-slate-700 whitespace-pre-line">
              {match.receiverWishlist ??
                'No specific wishlist provided—feel free to surprise them!'}
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 p-4 text-xs sm:text-sm text-amber-950 space-y-1">
          <p>
            <span className="font-semibold">Exchange Date:</span> {formattedDate}
          </p>
          {match.budgetInfo && (
            <p>
              <span className="font-semibold">Suggested Budget:</span>{' '}
              {match.budgetInfo}
            </p>
          )}
          {match.announcement && <p>{match.announcement}</p>}
        </div>

        <p className="text-center text-xs text-slate-500">
          Keep it a surprise! Your recipient does not know you are giving to
          them.
        </p>

        <div className="text-center">
          <button
            type="button"
            onClick={handleResetView}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition cursor-pointer"
          >
            Hide / Check Another Code
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm space-y-5"
    >
      <div>
        <h2 className="text-xl font-bold text-slate-900">
          Check Who You&apos;re Giving To
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          Enter the phone number or email you registered with and your private
          Access Code.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}

      <div>
        <label
          htmlFor="lookupContact"
          className="block text-sm font-medium text-slate-700"
        >
          Registered Phone or Email <span className="text-rose-600">*</span>
        </label>
        <input
          id="lookupContact"
          name="contact"
          type="text"
          required
          maxLength={254}
          value={contact}
          onChange={(e) => setContact(e.target.value)}
          placeholder="e.g. +233 24 123 4567 or grace@example.com"
          className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
        />
      </div>

      <div>
        <label
          htmlFor="lookupCode"
          className="block text-sm font-medium text-slate-700"
        >
          Private Access Code <span className="text-rose-600">*</span>
        </label>
        <input
          id="lookupCode"
          name="accessCode"
          type="text"
          required
          maxLength={12}
          value={accessCode}
          onChange={(e) => setAccessCode(e.target.value.toUpperCase())}
          placeholder="e.g. AYF72K"
          className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 font-mono text-sm uppercase tracking-widest text-slate-900 placeholder:text-slate-400 placeholder:tracking-normal focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
        />
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="w-full rounded-xl bg-emerald-700 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-60 transition cursor-pointer"
      >
        {submitting ? 'Checking...' : 'Reveal My Recipient'}
      </button>
    </form>
  );
}
