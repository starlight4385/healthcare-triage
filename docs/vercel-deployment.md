# Deploying to Vercel

This app CAN go live on Vercel, but two parts of the current local setup do not
survive Vercel's serverless model. Read the two blockers first, then follow the
steps for the path you choose.

## Blocker 1 — SQLite does not persist on Vercel (important)

`prisma/schema.prisma` currently uses `provider = "sqlite"` with
`DATABASE_URL="file:./dev.db"`. Vercel functions have an **ephemeral,
read-only-except-/tmp filesystem**: a SQLite file is wiped between requests and
cannot be written reliably. A deployed copy would lose every case.

Choose one:

- **Proper fix (recommended for any real use): switch to hosted PostgreSQL.**
  Neon (neon.tech), Supabase or Vercel Postgres all have free tiers.
  1. Create a Postgres database and copy its connection string.
  2. In `prisma/schema.prisma` change the datasource:
     `provider = "postgresql"`.
  3. Locally, point `DATABASE_URL` at the hosted database and run
     `npx prisma db push` (creates the tables) then `npm run db:seed`
     (loads the demo data). This migrates your dev data too.
  4. Commit, push, deploy — Vercel only needs `DATABASE_URL` set (below).
- **Demo-only workaround:** deploy as-is knowing the database resets on every
  deploy/cold start. Fine for a screenshot demo, useless for a live demo with
  real flow-through.

## Blocker 2 — Uploaded reports do not persist either

Documents are stored under `UPLOAD_DIR` on local disk. On Vercel that disk is
ephemeral, so uploaded reports vanish between invocations. Options: Vercel Blob
(vercel.com/docs/storage/vercel-blob), AWS S3, or Cloudflare R2 — this needs a
small code change in `src/lib/uploads.ts` (`storeUpload`/`readStoredFile` are
the only two touchpoints). Until then, deployed uploads are best treated as
session-only.

## Steps

1. **Push the project to GitHub** (it is currently a plain folder —
   `git init`, add a `.gitignore` covering `node_modules/`, `.next/`, `.env`,
   `dev.db`, `uploads/`, then commit).
2. **Vercel → Add New Project → import the repo.** Framework preset:
   Next.js (auto-detected). Build command / output: defaults.
3. **Environment variables** (Project → Settings → Environment Variables):
   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | hosted Postgres connection string (see Blocker 1) |
   | `JWT_SECRET` | long random string (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`) |
   | `MISTRAL_API_KEY` | your Mistral key — server-side only, never `NEXT_PUBLIC_` |
   | `MISTRAL_CHAT_MODEL` | `open-mistral-nemo` (the only chat model your free tier allows) |
   | `MISTRAL_SMALL_MODEL` | `ministral-8b-latest` |
   | `MISTRAL_OCR_MODEL` | `mistral-ocr-latest` |
   | `MISTRAL_AUDIO_MODEL` | `voxtral-mini-latest` |
   | `DEMO_MODE` | `false` for anything public (see below) |
   | `LOCAL_AI_ENABLED` | `false` |
4. **Demo mode:** `DEMO_MODE="true"` lets anyone one-click into every role —
   keep it OFF on a public URL. If you want the demo walkthroughs during a
   presentation, run the demo locally, or flip the variable on temporarily and
   delete the demo users afterwards (`db:seed` re-creates them).
5. **Deploy.** Vercel runs `npm run build`; Prisma generates the client via
   postinstall. If the build complains about Prisma engines, add
   `"postinstall": "prisma generate"` to `package.json` scripts.
6. **Create the schema on the hosted DB once**, from your machine:
   `DATABASE_URL="<hosted-url>" npx prisma db push && DATABASE_URL="<hosted-url>" npm run db:seed`.

## Realistic expectations

- The **full read-write system works** on Vercel only with Blocker 1 solved
  (Postgres) and uploads moved to blob storage.
- Rate limits: everything AI runs through one free-tier Mistral key — a public
  URL with several users will hit 429s faster than your laptop does.
- Rotate `MISTRAL_API_KEY` before deploying: it was pasted into a chat
  transcript earlier in this project. Create a new key at
  console.mistral.ai, update `.env` locally and Vercel, and delete the old one.
