# Hybrid Training App

Science-informed hybrid training with adaptive load management — a public-ready, multi-user training app for serious recreational athletes who train across strength + endurance.

**Status:** Production. Multi-user, mobile-ready, with a five-archetype engine rebalanced through ADRs 0004–0006. Cardio is logged manually or linked from an already-recorded activity (the Strava integration was retired — Strava now charges for API access). See `HANDOFF.md` for the current-state snapshot and `CHANGELOG.md` for the running cycle log.

---

## What this is

An opinionated, principle-driven training app that treats hybrid training as a first-class concern. The engine reasons in five archetypes (`balanced_hybrid_build`, `strength_biased_hybrid`, `aesthetic_hybrid`, `engine_biased_hybrid`, `rebuild_return`) parameterised by user inputs, and respects a stress-budget model spanning six buckets (neural, mechanical, metabolic, impact, axial, tissue) and seven body regions.

The engine is **methodology-pure**: zero external program names appear in the catalog, data model, or engine. Marketing comparisons only.

For the conceptual framework, engine math, and 108 testable constraints driving the implementation, see [`docs/knowledge/`](./docs/knowledge/).

## Repo layout

```
hybrid-training-app/
├── apps/
│   └── web/                Next.js 16 app (UI + server actions + API routes)
├── packages/
│   ├── domain/             Pure TS: ceiling math, region freshness, EWMAs, RPE helpers
│   ├── db/                 Drizzle schema + zod schemas + typed client
│   ├── engine/             v2 archetype budgets, bucket pressure, stall diagnosis, modality-aware concurrent scalar
│   └── ui/                 shadcn/ui components shared web ↔ Capacitor
├── docs/
│   ├── knowledge/          The maintained wiki (plan, research, design constraints, log, index)
│   └── adr/                Architecture Decision Records
└── .github/workflows/      CI + deploy
```

## Quick start

```powershell
# From repo root, after cloning:
pnpm install
pnpm typecheck
pnpm test
pnpm dev          # runs apps/web on http://localhost:3000
```

You'll need a `.env.local` in `apps/web/` (and one in `packages/db/` for migrations) — see `apps/web/.env.example`.

### Offline coach prototype

Use `pnpm --filter @hta/web coach:prototype roadmap 2026-11-23 2026-12-20 2027-04-16`
for consecutive HYROX blocks, one per race date, with a recovery week between
them and swims placed in the days the program leaves free. The start must be a
Monday.
Run `pnpm --filter @hta/web coach:prototype pool-closed wed 2026-11-23 2026-12-06`,
then `review` and `approve <id>` with the same command prefix to preview and
move one swim. `status` shows the remembered availability, what the coach may do
without asking, and the decision history across runs. `grant-swim-moves 1 2` lets
the coach move a swim by up to one day within its week, twice a week, without
asking; `revoke-grants` returns to asking about everything. Every move goes
through the same proposal pipeline, and an approval is bound to the exact
proposal, so changing the calendar, the pool availability or the grant makes it
stale. The command works without app credentials, a model provider, or a
database; it changes only the local fixture in `apps/web/.cache/coach-prototype`.
It does not add a coach to the deployed app.

`pnpm --filter @hta/web coach:context <export.json>` reads a personal export on
your machine and prints, per area, whether the coach would treat it as known,
unverified or missing, plus the questions that would block a safe prescription.
It prints counts and statuses only.

`pnpm --filter @hta/web coach:limits <export.json> muscle [triggers.json]` replays
the app's limitation response on the final planned week and shows the proposal
the coach would make from it: which changes it would ask about, which are blocked,
and what would be automatic under a given grant. The optional triggers file holds
reported triggers and movements that must stay; keep it outside the repository.

`pnpm --filter @hta/web coach:eval --provider anthropic --model <id> --runs 3`
runs built-in synthetic scenarios against one model and scores each reply with
the app's trigger rules. Use `--provider openai-responses --base-url <endpoint>`
for Azure or OpenAI. Keys come from `ANTHROPIC_API_KEY` or `COACH_EVAL_API_KEY`;
no account data is read or sent, and replies are saved under `.cache/`.
`coach:eval-files emit <dir> <model>...` writes the same prompts as files, and
`coach:eval-files score <dir>` grades replies saved as
`<dir>/replies/<model>/<scenario>.json`, for models reached through another tool.

`pnpm --filter @hta/web coach:plan-eval emit <dir> <model>...` writes the
long-horizon planning test: a fictional athlete with an office job, benchmarks,
two races and a weekly calendar with holiday and travel weeks, asked for a
phased plan to the main race and then for a revision after an illness. Models
save plans as `<dir>/plans/<model>/{A1,A2,B1}.json`; `run` fetches them from an
Azure or OpenAI Responses endpoint (`COACH_EVAL_API_KEY`, `--base-url`,
`--deployment`, optional `--effort` and `--label`); `check` applies the
calendar, load and taper rules, `judge-emit` builds blinded packets for a judge
panel, and `judge-score` unblinds their scores.

`pnpm --filter @hta/web coach:smoke` calls the plan and routine models once each
through the coach adapter with a synthetic request. `coach:plan <export.json>
<intake.json> <triggers.json> [--consent] [--garmin]` builds what the coach would
send for a real athlete and writes it under `.cache/coach-run` for review; it sends
nothing unless `--send` is added. `--consent` shares health information and
`--garmin` shares data from the Garmin account. Both read `COACH_AZURE_BASE_URL` and
`COACH_AZURE_API_KEY`, and optionally `COACH_PLAN_DEPLOYMENT` and
`COACH_PLAN_EFFORT` (default `gpt-6-3-astra` at `xhigh`; only these scripts use the
plan tier, the application uses the routine tier),
`COACH_ROUTINE_DEPLOYMENT` and `COACH_ROUTINE_EFFORT` (default `gpt-6-2-sol` at
`high`), and `COACH_DAILY_CAP_USD` (default 5).

The Garmin sync (`/api/cron/garmin-sync`, daily) reads `GARMIN_PERSONAL_API_KEY`,
`GARMIN_PERSONAL_USER_ID` (the account the key belongs to) and optionally
`GARMIN_PERSONAL_KEY_EXPIRES_ON` (`YYYY-MM-DD`), alongside `CRON_SECRET`.

### Required environment variables

- `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` — Supabase project credentials.
- `DATABASE_URL` — Drizzle migration target.
- `NEXT_PUBLIC_SITE_URL` — canonical public URL used by Supabase Auth redirects.

## Stack

| Layer | Choice |
|---|---|
| Framework | Next.js 16 (App Router) |
| Language | TypeScript (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) |
| Database | PostgreSQL via Supabase (EU-central region) |
| ORM | Drizzle ORM |
| Auth | Supabase Auth (`@supabase/ssr`) |
| Styling | Tailwind v4 + shadcn/ui |
| Data fetching | TanStack Query |
| Forms | React Hook Form + Zod |
| Hosting | Vercel (web) + Supabase (DB) |
| Cardio | Logged in-app (manual entry, or link an activity you already recorded elsewhere) |
| Errors / analytics | Sentry + PostHog (Phase 0 stub) |

## MVP scope

See [`docs/knowledge/design-constraints.md` § U](./docs/knowledge/design-constraints.md). Headline: pre-session 2-slider check-in (fatigue + soreness), user-logged cardio, derived region freshness from logged training, structured `limitations` table for injuries. No HRV, no AI, no daily symptom self-report in v1.

## Cardio logging

Cardio is entered in-app: log it directly on a planned cardio slot, or use
**Link activity** to attach a run/ride you already logged in the app to an
unfulfilled planned slot. Heart-rate zone distribution (`cardio_logs.hr_zones`)
drives intensity in the engine; HR bands are set in Settings → HR zones and
re-bucketing retained history is handled by `lib/cardio/hr-histogram.ts`.

The third-party activity-sync integration was removed in 2026-08 because the
upstream provider began charging for API access. Historical imported rows and
their columns (`cardio_logs.strava_activity_id`, `external_source`,
`hr_histogram`, `hr_zones`, `inferred_kind`, `inferred_confidence`,
`sessions.strava_activity_id`) are **retained** — `inferred_kind` still feeds
effective stress load. See `docs/knowledge/log.md` (2026-08-17).

## Contributing / agent handoff

See `AGENTS.md` for conventions and `HANDOFF.md` for the current-state snapshot.
