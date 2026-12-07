'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { ExchangeConfig, ParticipantRecord } from '@/lib/registration';

interface AdminDashboardProps {
  config: ExchangeConfig;
  participants: ParticipantRecord[];
}

export function AdminDashboard({ config, participants }: AdminDashboardProps) {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const query = search.trim().toLowerCase();
  const filtered = query
    ? participants.filter(
        (p) =>
          p.fullName.toLowerCase().includes(query) ||
          p.contact.toLowerCase().includes(query) ||
          p.accessCode.toLowerCase().includes(query)
      )
    : participants;

  async function handleLogout() {
    if (signingOut) return;
    setLogoutError(null);
    setSigningOut(true);
    try {
      const res = await fetch('/api/admin/logout', { method: 'POST' });
      if (!res.ok) {
        setLogoutError('Could not sign out. Please try again.');
        return;
      }
      router.refresh();
    } catch {
      setLogoutError('Network error while signing out. Please try again.');
    } finally {
      if (mountedRef.current) {
        setSigningOut(false);
      }
    }
  }

  async function copyAccessCode(participant: ParticipantRecord) {
    try {
      await navigator.clipboard.writeText(participant.accessCode);
      if (!mountedRef.current) return;
      setCopiedId(participant.id);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        if (mountedRef.current) {
          setCopiedId(null);
        }
      }, 2000);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  }

  const statusLabel =
    config.status === 'registration_open'
      ? 'Registration Open'
      : config.status === 'paired'
        ? 'Pairings Generated'
        : 'Completed';

  return (
    <div className="space-y-6">
      {logoutError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {logoutError}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
              Registered Members
            </p>
            <p className="mt-0.5 text-2xl font-bold text-slate-900">
              {participants.length}
            </p>
          </div>
          <div className="h-8 w-px bg-slate-200 hidden sm:block" />
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
              Status
            </p>
            <p className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-0.5 text-xs font-semibold text-slate-800">
              <span
                className={`h-2 w-2 rounded-full ${
                  config.status === 'registration_open'
                    ? 'bg-emerald-500'
                    : config.status === 'paired'
                      ? 'bg-amber-500'
                      : 'bg-slate-400'
                }`}
              />
              {statusLabel}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          disabled={signingOut}
          className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition cursor-pointer"
        >
          {signingOut ? 'Signing out...' : 'Sign Out'}
        </button>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-5">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Participant Roster
            </h2>
            <p className="text-xs text-slate-500">
              View everyone registered and copy their Access Code if someone
              loses theirs.
            </p>
          </div>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, contact, or code..."
            aria-label="Search participants"
            className="w-full sm:w-64 rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
          />
        </div>

        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            {participants.length === 0
              ? 'No members have registered yet.'
              : 'No participants match your search.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-semibold">Name</th>
                  <th className="px-5 py-3 font-semibold">Contact</th>
                  <th className="px-5 py-3 font-semibold">Wishlist</th>
                  <th className="px-5 py-3 font-semibold">Access Code</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filtered.map((person) => (
                  <tr key={person.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5 font-medium text-slate-900">
                      {person.fullName}
                    </td>
                    <td className="px-5 py-3.5 text-slate-600">
                      {person.contact}
                    </td>
                    <td className="px-5 py-3.5 text-slate-600 max-w-xs truncate">
                      {person.wishlist ?? (
                        <span className="text-slate-400 italic">None</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="inline-flex items-center gap-2">
                        <code className="rounded-md bg-slate-100 px-2 py-1 font-mono text-xs font-semibold tracking-wider text-slate-800">
                          {person.accessCode}
                        </code>
                        <button
                          type="button"
                          onClick={() => copyAccessCode(person)}
                          className="text-xs font-medium text-emerald-700 hover:text-emerald-800 underline underline-offset-2 cursor-pointer"
                        >
                          {copiedId === person.id ? 'Copied!' : 'Copy'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
