import { Suspense } from 'react';
import Link from 'next/link';
import { MatchLookupForm } from '@/components/MatchLookupForm';

interface CheckPageProps {
  searchParams: Promise<{ code?: string | string[] }>;
}

async function LookupSection({ searchParams }: CheckPageProps) {
  const resolved = await searchParams;
  const rawCode = Array.isArray(resolved.code)
    ? resolved.code[0]
    : resolved.code;

  const code = (rawCode ?? '').trim().toUpperCase();
  return <MatchLookupForm key={code} initialCode={code} />;
}

export default function CheckMatchPage({ searchParams }: CheckPageProps) {
  return (
    <div className="min-h-screen bg-gradient-to-b from-emerald-50/60 via-white to-amber-50/40 text-slate-900">
      <main className="mx-auto max-w-xl px-4 py-10 sm:py-16">
        <header className="text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-white px-3.5 py-1 text-xs font-semibold text-emerald-800 shadow-xs">
            <span>St. James the Great AYF Group</span>
            <span aria-hidden="true">•</span>
            <span>Private Match Lookup</span>
          </div>

          <h1 className="mt-4 text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900">
            Find Your Recipient
          </h1>
          <p className="mt-2 text-sm sm:text-base text-slate-600">
            Only you can see who you are giving a gift to. Nobody can see who
            is giving to them!
          </p>
        </header>

        <section className="mt-8">
          <Suspense
            fallback={
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                Loading lookup form...
              </div>
            }
          >
            <LookupSection searchParams={searchParams} />
          </Suspense>
        </section>

        <footer className="mt-8 flex items-center justify-center gap-6 text-sm text-slate-500">
          <Link href="/" className="hover:text-emerald-700 underline underline-offset-4">
            ← Back to Registration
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
