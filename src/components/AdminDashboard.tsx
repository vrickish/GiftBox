'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ExchangeConfig, ParticipantRecord } from '@/lib/registration';
import type { PairingDisplayRow } from '@/lib/pairings';

interface AdminDashboardProps {
  config: ExchangeConfig;
  participants: ParticipantRecord[];
  pairings: PairingDisplayRow[];
}

export function AdminDashboard({
  config,
  participants,
  pairings,
}: AdminDashboardProps) {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [pairingBusy, setPairingBusy] = useState(false);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [eventDate, setEventDate] = useState(config.eventDate);
  const [budgetInfo, setBudgetInfo] = useState(config.budgetInfo ?? '');
  const [announcement, setAnnouncement] = useState(config.announcement ?? '');
  const [markCompleted, setMarkCompleted] = useState(
    config.status === 'completed'
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const configKey = `${config.status}|${config.eventDate}|${config.budgetInfo ?? ''}|${config.announcement ?? ''}`;
  const [syncedConfigKey, setSyncedConfigKey] = useState(configKey);
  if (syncedConfigKey !== configKey) {
    setSyncedConfigKey(configKey);
    setEventDate(config.eventDate);
    setBudgetInfo(config.budgetInfo ?? '');
    setAnnouncement(config.announcement ?? '');
    setMarkCompleted(config.status === 'completed');
  }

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
    setActionError(null);
    setSigningOut(true);
    try {
      const res = await fetch('/api/admin/logout', { method: 'POST' });
      if (!res.ok) {
        setActionError('Could not sign out. Please try again.');
        return;
      }
      router.refresh();
    } catch {
      setActionError('Network error while signing out. Please try again.');
    } finally {
      if (mountedRef.current) {
        setSigningOut(false);
      }
    }
  }

  async function handleGeneratePairings() {
    if (pairingBusy) return;
    setActionError(null);
    setActionNotice(null);
    setPairingBusy(true);
    try {
      const res = await fetch('/api/admin/pairings', { method: 'POST' });
      let payload: {
        pairingsCount?: number;
        warning?: string;
        error?: string;
      } | null = null;
      try {
        payload = (await res.json()) as {
          pairingsCount?: number;
          warning?: string;
          error?: string;
        };
      } catch {
        payload = null;
      }

      if (!res.ok) {
        setActionError(payload?.error ?? 'Failed to generate pairings.');
        return;
      }

      setActionNotice(
        payload?.warning ??
          `Generated ${payload?.pairingsCount ?? participants.length} gift pairings! Registration is now locked.`
      );
      router.refresh();
    } catch {
      setActionError('Network error while generating pairings.');
    } finally {
      if (mountedRef.current) {
        setPairingBusy(false);
      }
    }
  }

  async function handleResetPairings() {
    if (pairingBusy) return;
    setActionError(null);
    setActionNotice(null);
    setPairingBusy(true);
    try {
      const res = await fetch('/api/admin/pairings', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      });

      let payload: { ok?: boolean; error?: string } | null = null;
      try {
        payload = (await res.json()) as { ok?: boolean; error?: string };
      } catch {
        payload = null;
      }

      if (!res.ok || !payload?.ok) {
        setActionError(payload?.error ?? 'Failed to reset pairings.');
        return;
      }

      setConfirmingReset(false);
      setActionNotice('Pairings cleared. Registration is open again.');
      router.refresh();
    } catch {
      setActionError('Network error while resetting pairings.');
    } finally {
      if (mountedRef.current) {
        setPairingBusy(false);
      }
    }
  }

  async function handleSaveSettings(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (savingSettings) return;
    setActionError(null);
    setActionNotice(null);
    setSavingSettings(true);

    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventDate,
          budgetInfo,
          announcement,
          ...(config.status !== 'registration_open' ? { markCompleted } : {}),
        }),
      });

      let payload: { config?: ExchangeConfig; error?: string } | null = null;
      try {
        payload = (await res.json()) as {
          config?: ExchangeConfig;
          error?: string;
        };
      } catch {
        payload = null;
      }

      if (!res.ok || !payload?.config) {
        setActionError(payload?.error ?? 'Failed to save event settings.');
        return;
      }

      setActionNotice('Event settings updated.');
      router.refresh();
    } catch {
      setActionError('Network error while saving settings.');
    } finally {
      if (mountedRef.current) {
        setSavingSettings(false);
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
      {actionError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {actionError}
        </div>
      )}

      {actionNotice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          {actionNotice}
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

      {/* Pairing Controls */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Gift Exchange Pairings
            </h2>
            <p className="text-xs text-slate-500">
              Uses Sattolo&apos;s algorithm so every member gives 1 gift and
              receives 1 gift—works for both odd and even group sizes.
            </p>
          </div>

          {config.status === 'registration_open' ? (
            <button
              type="button"
              onClick={handleGeneratePairings}
              disabled={pairingBusy || participants.length < 2}
              className="rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-50 transition cursor-pointer"
            >
              {pairingBusy ? 'Generating...' : 'Generate Pairings'}
            </button>
          ) : !confirmingReset ? (
            <button
              type="button"
              onClick={() => setConfirmingReset(true)}
              disabled={pairingBusy}
              className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50 transition cursor-pointer"
            >
              Reset / Re-roll Pairings
            </button>
          ) : null}
        </div>

        {config.status === 'registration_open' && participants.length < 2 && (
          <p className="text-xs text-slate-500">
            At least 2 registered members are required before pairings can be
            generated.
          </p>
        )}

        {config.status === 'registration_open' && participants.length === 2 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
            Warning: Only 2 participants are currently registered, so they will
            be paired with each other. Register 3 or more for a true Secret
            Santa surprise.
          </div>
        )}

        {confirmingReset && config.status !== 'registration_open' && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs sm:text-sm text-rose-900">
              Are you sure? Resetting clears all current pairings and re-opens
              registration. Anyone who already checked their match will see a
              new match after re-rolling.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleResetPairings}
                disabled={pairingBusy}
                className="rounded-lg bg-rose-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50 transition cursor-pointer"
              >
                {pairingBusy ? 'Resetting...' : 'Confirm Reset'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmingReset(false)}
                disabled={pairingBusy}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {pairings.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">Giver</th>
                  <th className="px-4 py-3 font-semibold">Gives To</th>
                  <th className="px-4 py-3 font-semibold">Receiver Wishlist</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {pairings.map((pair) => (
                  <tr key={pair.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {pair.giverName}
                      <span className="block text-xs font-normal text-slate-500">
                        {pair.giverContact}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-semibold text-emerald-800">
                      → {pair.receiverName}
                    </td>
                    <td className="px-4 py-3 text-slate-600 max-w-xs truncate">
                      {pair.receiverWishlist ?? (
                        <span className="text-slate-400 italic">None</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Event Settings */}
      <form
        onSubmit={handleSaveSettings}
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4"
      >
        <div>
          <h2 className="text-lg font-bold text-slate-900">Event Settings</h2>
          <p className="text-xs text-slate-500">
            Configure the exchange date, suggested budget, and group announcement
            displayed to members.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="eventDate"
              className="block text-xs font-medium text-slate-700"
            >
              Exchange Date
            </label>
            <input
              id="eventDate"
              type="date"
              required
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            />
          </div>

          <div>
            <label
              htmlFor="budgetInfo"
              className="block text-xs font-medium text-slate-700"
            >
              Suggested Budget <span className="text-slate-400">(optional)</span>
            </label>
            <input
              id="budgetInfo"
              type="text"
              maxLength={120}
              value={budgetInfo}
              onChange={(e) => setBudgetInfo(e.target.value)}
              placeholder="e.g. $15 - $25 (or GHS 150)"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="announcement"
            className="block text-xs font-medium text-slate-700"
          >
            Group Announcement / Note{' '}
            <span className="text-slate-400">(optional)</span>
          </label>
          <textarea
            id="announcement"
            rows={2}
            maxLength={500}
            value={announcement}
            onChange={(e) => setAnnouncement(e.target.value)}
            placeholder="e.g. Bring wrapped gifts to the AYF Hall by 5:00 PM on December 17!"
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
          />
        </div>

        {config.status !== 'registration_open' && (
          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={markCompleted}
              onChange={(e) => setMarkCompleted(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
            />
            <span>Mark gift exchange as Completed (archive state)</span>
          </label>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingSettings}
            className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 transition cursor-pointer"
          >
            {savingSettings ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>

      {/* Participant Roster */}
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
