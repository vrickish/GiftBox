'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ExchangeStatus } from '@/lib/registration';

interface RegisteredParticipant {
  id: string;
  fullName: string;
  contact: string;
  wishlist: string | null;
  accessCode: string;
}

interface RegistrationFormProps {
  status: ExchangeStatus;
  formattedEventDate: string;
}

export function RegistrationForm({
  status,
  formattedEventDate,
}: RegistrationFormProps) {
  const [fullName, setFullName] = useState('');
  const [contact, setContact] = useState('');
  const [wishlist, setWishlist] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [registered, setRegistered] = useState<RegisteredParticipant | null>(null);
  const [copiedTarget, setCopiedTarget] = useState<'code' | 'link' | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const isClosed = status !== 'registration_open';

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) {
      return;
    }

    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch('/api/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName, contact, wishlist }),
      });

      let payload: { participant?: RegisteredParticipant; error?: string } | null =
        null;
      try {
        payload = (await res.json()) as {
          participant?: RegisteredParticipant;
          error?: string;
        };
      } catch {
        payload = null;
      }

      if (!res.ok || !payload?.participant) {
        setError(
          payload?.error ??
            `Unable to complete registration (status ${res.status}). Please try again.`
        );
        return;
      }

      setRegistered(payload.participant);
    } catch {
      setError('Network error. Please check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  }

  async function copyText(text: string, target: 'code' | 'link') {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(target);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => setCopiedTarget(null), 2000);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  }

  if (registered) {
    const origin =
      typeof window !== 'undefined' ? window.location.origin : '';
    const personalLink = `${origin}/check?code=${encodeURIComponent(registered.accessCode)}`;

    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-6 sm:p-8 shadow-sm">
        <div className="flex items-center gap-2 text-emerald-800 font-semibold text-sm uppercase tracking-wide">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-600" />
          Registration Confirmed
        </div>
        <h2 className="mt-2 text-2xl font-bold text-slate-900">
          You&apos;re in, {registered.fullName}!
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          Save your private Access Code below. Once the admin generates the
          pairings, you&apos;ll use this code to privately see who you are
          giving a gift to.
        </p>

        <div className="mt-6 rounded-xl border border-emerald-200 bg-white p-5 text-center">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Your Private Access Code
          </p>
          <p className="mt-2 font-mono text-3xl font-bold tracking-[0.25em] text-emerald-700">
            {registered.accessCode}
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => copyText(registered.accessCode, 'code')}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 transition cursor-pointer"
            >
              {copiedTarget === 'code' ? 'Code Copied!' : 'Copy Code'}
            </button>
            <button
              type="button"
              onClick={() => copyText(personalLink, 'link')}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition cursor-pointer"
            >
              {copiedTarget === 'link' ? 'Link Copied!' : 'Copy Personal Link'}
            </button>
          </div>
        </div>

        <p className="mt-4 text-xs text-slate-500">
          Registered contact: <span className="font-medium">{registered.contact}</span>
        </p>
      </div>
    );
  }

  if (isClosed) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 sm:p-8 text-center shadow-sm">
        <h2 className="text-xl font-bold text-slate-900">
          Registration is Closed
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          Pairings have already been generated for the {formattedEventDate} gift
          exchange! Use your Access Code to check who you are giving a gift to.
        </p>
        <Link
          href="/check"
          className="mt-5 inline-flex items-center justify-center rounded-xl bg-amber-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-amber-800 transition"
        >
          Check My Match
        </Link>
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
          Register to Participate
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          Sign up once to be included in the random gift exchange draw.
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
          htmlFor="fullName"
          className="block text-sm font-medium text-slate-700"
        >
          Full Name <span className="text-rose-600">*</span>
        </label>
        <input
          id="fullName"
          name="fullName"
          type="text"
          required
          minLength={2}
          maxLength={100}
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          placeholder="e.g. Grace Mensah"
          className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
        />
      </div>

      <div>
        <label
          htmlFor="contact"
          className="block text-sm font-medium text-slate-700"
        >
          Phone / WhatsApp or Email <span className="text-rose-600">*</span>
        </label>
        <input
          id="contact"
          name="contact"
          type="text"
          required
          maxLength={254}
          value={contact}
          onChange={(e) => setContact(e.target.value)}
          placeholder="e.g. +233 24 123 4567 or grace@example.com"
          className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
        />
        <p className="mt-1 text-xs text-slate-500">
          Used to prevent duplicate sign-ups and verify your private match lookup.
        </p>
      </div>

      <div>
        <label
          htmlFor="wishlist"
          className="block text-sm font-medium text-slate-700"
        >
          Gift Ideas / Wishlist <span className="text-slate-400">(optional)</span>
        </label>
        <textarea
          id="wishlist"
          name="wishlist"
          rows={3}
          maxLength={500}
          value={wishlist}
          onChange={(e) => setWishlist(e.target.value)}
          placeholder="Favorite colors, books, snacks, shirt size, or anything helpful for your Secret Santa..."
          className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
        />
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="w-full rounded-xl bg-emerald-700 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-60 transition cursor-pointer"
      >
        {submitting ? 'Registering...' : 'Join the Gift Exchange'}
      </button>
    </form>
  );
}
