import { Suspense } from 'react';
import Link from 'next/link';
import { connection } from 'next/server';
import { isAdminAuthenticated } from '@/lib/admin-auth';
import {
  createSupabaseAdminRosterRepo,
  getAdminRoster,
  type AdminRosterData,
} from '@/lib/admin-roster';
import {
  createSupabasePairingRepo,
  type PairingDisplayRow,
} from '@/lib/pairings';
import { AdminDashboard } from '@/components/AdminDashboard';
import { AdminLoginForm } from '@/components/AdminLoginForm';

async function AdminContent() {
  await connection();
  const authenticated = await isAdminAuthenticated();

  if (!authenticated) {
    return <AdminLoginForm />;
  }

  let roster: AdminRosterData | null = null;
  let pairings: PairingDisplayRow[] = [];
  try {
    const rosterRepo = createSupabaseAdminRosterRepo();
    roster = await getAdminRoster(rosterRepo);

    if (roster.config.status !== 'registration_open') {
      const pairingRepo = createSupabasePairingRepo();
      pairings = await pairingRepo.listPairings();
    }
  } catch (err) {
    console.error('Failed to load admin dashboard data:', err);
    roster = null;
  }

  if (!roster) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center text-sm text-rose-800">
        Unable to load the participant roster. Check your Supabase connection
        and environment variables.
      </div>
    );
  }

  return (
    <AdminDashboard
      config={roster.config}
      participants={roster.participants}
      pairings={pairings}
    />
  );
}

export default function AdminPage() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <main className="mx-auto max-w-4xl px-4 py-10 sm:py-14">
        <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
              St. James the Great AYF Group
            </p>
            <h1 className="mt-1 text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
              Admin Dashboard
            </h1>
          </div>
          <Link
            href="/"
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition"
          >
            ← Back to Registration
          </Link>
        </header>

        <Suspense
          fallback={
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              Checking admin session...
            </div>
          }
        >
          <AdminContent />
        </Suspense>
      </main>
    </div>
  );
}
