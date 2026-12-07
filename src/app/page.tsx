import { Suspense } from 'react';
import Link from 'next/link';
import { connection } from 'next/server';
import {
  createSupabaseRegistrationRepo,
  type ExchangeConfig,
  type ExchangeStatus,
} from '@/lib/registration';
import { RegistrationForm } from '@/components/RegistrationForm';

type ConfigLoadResult =
  | { ok: true; config: ExchangeConfig }
  | { ok: false };

async function loadExchangeConfig(): Promise<ConfigLoadResult> {
  await connection();
  try {
    const repo = createSupabaseRegistrationRepo();
    const config = await repo.getExchangeConfig();
    return { ok: true, config };
  } catch {
    return { ok: false };
  }
}

function formatEventDate(isoDate: string): string {
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(parsed);
}

function getStatusDisplay(status: ExchangeStatus): {
  label: string;
  dotClass: string;
} {
  switch (status) {
    case 'registration_open':
      return { label: 'Registration Open', dotClass: 'bg-emerald-500' };
    case 'paired':
      return { label: 'Pairings Generated', dotClass: 'bg-amber-500' };
    case 'completed':
      return { label: 'Exchange Completed', dotClass: 'bg-slate-400' };
  }
}

async function ExchangeSection() {
  const result = await loadExchangeConfig();

  if (!result.ok) {
    return (
      <div className="mt-8 rounded-2xl border border-rose-200 bg-rose-50 p-6 sm:p-8 text-center shadow-sm">
        <h2 className="text-lg font-bold text-rose-900">
          Registration Temporarily Unavailable
        </h2>
        <p className="mt-2 text-sm text-rose-800">
          The gift exchange database is not reachable right now. Please try
          again shortly or contact the AYF Group admin.
        </p>
      </div>
    );
  }

  const { config } = result;
  const formattedDate = formatEventDate(config.eventDate);
  const statusDisplay = getStatusDisplay(config.status);

  return (
    <>
      <div className="mt-4 flex justify-center">
        <div className="inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium bg-slate-100 text-slate-700">
          <span className={`h-2 w-2 rounded-full ${statusDisplay.dotClass}`} />
          {statusDisplay.label} · {formattedDate}
        </div>
      </div>

      {(config.budgetInfo || config.announcement) && (
        <section className="mt-6 rounded-2xl border border-amber-200/80 bg-amber-50/70 p-4 text-sm text-amber-950 space-y-1">
          {config.budgetInfo && (
            <p>
              <span className="font-semibold">Suggested Budget:</span>{' '}
              {config.budgetInfo}
            </p>
          )}
          {config.announcement && <p>{config.announcement}</p>}
        </section>
      )}

      <section className="mt-8">
        <RegistrationForm
          status={config.status}
          formattedEventDate={formattedDate}
        />
      </section>
    </>
  );
}

export default function HomePage() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-emerald-50/60 via-white to-amber-50/40 text-slate-900">
      <main className="mx-auto max-w-xl px-4 py-10 sm:py-16">
        <header className="text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-white px-3.5 py-1 text-xs font-semibold text-emerald-800 shadow-xs">
            <span>St. James the Great AYF Group</span>
            <span aria-hidden="true">•</span>
            <span>Dec 17, 2026</span>
          </div>

          <h1 className="mt-4 text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900">
            Youth Gift Exchange
          </h1>
          <p className="mt-2 text-sm sm:text-base text-slate-600">
            You&apos;ll know who you&apos;re blessing with a gift—without knowing
            who&apos;s blessing you!
          </p>
        </header>

        <Suspense
          fallback={
            <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              Loading gift exchange status...
            </div>
          }
        >
          <ExchangeSection />
        </Suspense>

        <footer className="mt-8 flex items-center justify-center gap-6 text-sm text-slate-500">
          <Link href="/check" className="hover:text-emerald-700 underline underline-offset-4">
            Check My Match
          </Link>
          <span aria-hidden="true">·</span>
          <Link href="/admin" className="hover:text-emerald-700 underline underline-offset-4">
            Admin Dashboard
          </Link>
        </footer>
      </main>
    </div>
  );
}
