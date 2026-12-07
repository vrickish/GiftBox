# St. James the Great AYF Group — Gift Exchange (`GiftBox`)

A **$0-cost** Secret Santa / Gift Exchange web app built for the **St. James the Great AYF Group** event on **December 17, 2026**.

* **Giver knows Receiver, Receiver never knows Giver:** All database access runs through server-side Next.js API routes using Supabase's `service_role` key with Row Level Security (RLS) locked down.
* **Works for any group size $\ge 2$ (odd or even):** Uses **Sattolo's algorithm** to generate a single closed cycle with zero self-matches.
* **Zero-friction member experience:** Members register with their name, phone/email, and optional gift wishlist, and receive a private 6-character **Access Code** (plus a personal `/check?code=...` link).
* **Admin Dashboard (`/admin`):** Password-protected view of all registered members, Access Codes, one-click pairing generation/re-roll, full `Giver → Receiver` master list, and event settings.

---

## Free-Tier Deployment Guide ($0 Cost, No Credit Card)

### 1. Set Up Supabase (Free Tier)
1. Create a free project at [supabase.com](https://supabase.com).
2. Open the **SQL Editor** in your Supabase dashboard and run the entire contents of [`supabase/schema.sql`](./supabase/schema.sql).
3. Go to **Project Settings → API** and copy:
   * `Project URL` → `NEXT_PUBLIC_SUPABASE_URL`
   * `service_role` secret key → `SUPABASE_SERVICE_ROLE_KEY` *(never expose this on the client)*

### 2. Deploy to Vercel (Hobby Free Tier)
1. Push this repository to GitHub (or import `vrickish/GiftBox`) in [vercel.com](https://vercel.com).
2. Add the following **Environment Variables** in Vercel Project Settings:
   * `NEXT_PUBLIC_SUPABASE_URL` — your Supabase Project URL
   * `SUPABASE_SERVICE_ROLE_KEY` — your Supabase `service_role` key
   * `ADMIN_PASSWORD` — a strong password for `/admin`
   * `SESSION_SECRET` — a random string of **at least 32 characters** (e.g., `openssl rand -hex 32`)
3. Click **Deploy**.

---

## Local Development

```bash
cp .env.example .env.local
# Fill in NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ADMIN_PASSWORD, and SESSION_SECRET

npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000):
* `/` — Member Registration
* `/check` — Private Match Lookup
* `/admin` — Admin Dashboard

---

## Verification Commands

```bash
npm test      # Vitest unit, API, privacy, and E2E lifecycle tests
npm run lint  # ESLint
npm run build # Production Next.js build + TypeScript check
```
