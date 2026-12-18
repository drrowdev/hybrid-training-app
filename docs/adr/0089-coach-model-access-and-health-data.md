# ADR 0089: Coach model access and health-data policy

Date: 2026-11-22
Status: Proposed. The data policy and the provider adapter below are implemented
in `apps/web/src/lib/coach/outbound.ts` and `provider.ts` and tested against a
fake endpoint; no key is configured and nothing is connected. ADRs 0002 and 0003
(user-supplied keys and MCP) stay retired as migration 0121 left them.

## Decision

Any call to a model provider is built by one function, `prepareModelPayload`,
which assembles the request field by field. Nothing on its input that it does not
name can leave, and the request carries no identifier of any kind: no user id,
email, display name or device token.

Two tiers decide what is sent.

| Tier | Contents | Condition |
|---|---|---|
| Training | Plan structure, goals, race dates, schedule constraints, coach memory on logistics topics, fact statuses and counts, and a numbers-only summary of training: weekly minutes by modality, lift and cardio trends, planned sessions and the athlete's schedule. No titles, notes or other free text. | Always. |
| Health | Limitations (what aggravates a problem, which movements must stay), memory on any other topic, and body measurements (bodyweight, average heart rate). | The athlete has given explicit health-data consent. |

A memory topic is training only if it is on the allowlist. Every other topic is
treated as health, so a new topic is withheld until someone decides otherwise.

When the coach is asked for each session's exercises, the payload also carries the
app's movement catalog, one line per movement (slug, pattern, equipment, cardio
modality). It is the same for every athlete, holds nothing about them and goes
with the training tier. The coach's choices from it are checked in code against
the catalog and the athlete's limitations, never taken on its say-so.

Without consent the coach is told limitations are unknown, not that there are
none, so every change that depends on them stays blocked. With consent, only
functional restrictions are sent. Imaging findings, diagnoses, clinician names,
GPS routes and unmarked free-text notes are not part of the payload.

Typed text is scrubbed of email addresses, links, phone numbers and the
athlete's own names. This is best effort for text the athlete wrote; the
allowlist is the boundary. A task longer than 4,000 characters is refused, not
cut, and a plan under review goes in the payload as `currentPlan`, scrubbed
string by string.

Each call produces a manifest: the tiers used, the top-level fields, counts, a
SHA-256 of the exact body and its size. The manifest holds no content and is
what an audit reads.

Consent and the call log live in the existing memory ledger, so they need no new
table. The athlete's agreement or withdrawal is a standing statement under the
`health-consent` topic, written only from an explicit action by the athlete and
carrying the version of the disclosure it agreed to; no answer means no consent.
Each call adds one content-free `action` entry under `model-call`: the tiers,
fields, counts, hash, model, tokens and cost. Both topics are internal and are
never sent to the model. On withdrawal, `healthMemoryIds` lists the entries the
athlete can have erased.

An intake record becomes memory only through `intakeToLedger`: what the athlete
reported, and for limitations only the body region, status, what aggravates it,
what is tolerated and what must stay. The imaging finding, the management
decision, clinician remarks and any parenthesised label, where diagnoses sit, are
dropped before anything can be sent.

The adapter, `askCoach`, accepts only an object `prepareModelPayload` built and
only if its body still hashes to the manifest, so what was recorded is what
leaves. It calls the deployment over https with `store: false`, a timeout, a
bounded retry on rate limits and server errors, and a daily spend cap checked
against the worst case before the request is made. Errors carry a status and a
provider code, never a prompt, a reply or the key. The key is read on the server
only.

## Provider

Not decided. Processing in the EU is available through Amazon Bedrock EU
profiles for Anthropic models, Azure Foundry EU Data Zone deployments for
OpenAI models, and Vertex AI EU endpoints for Google models. Anthropic's own API
offers `us` or `global` inference only, keeps prompts for 30 days unless zero
retention is arranged, and requires 30-day retention for its Fable and Mythos
families. Azure bills Anthropic models through the marketplace, which the Visual
Studio credit excludes, and offers them in a US data zone only.

Public leaderboards do not separate the leading models on this work, and no
2026 study covers multi-sport planning with injury constraints. The provider is
chosen from `coach:plan-eval`, which asks each candidate for a phased plan to a
race for a synthetic athlete and for a revision after an illness, checks the
calendar and load rules in code, and has a blinded panel from three model
families score the plans. It sends no account data. A first run on 22 November
2026 put GPT-6.1 Sol and GPT-6.2 Sol first with every judge, ahead of Gemini 4
Carbon, Claude Sonnet 5.5, Claude Haiku 5.5 and Gemini 4 Hydrogen. Opus 5.5,
Fable 5.2, GPT-6.2 Astra and Gemini 4 Neon were not tested.

Direction, 22 November 2026: models from the GPT-6.2 family on an Azure Foundry
deployment of type Data Zone Standard (EU), billed to the owner's Visual Studio
Enterprise credit. The owner has accepted that the credit is licensed for
development and testing and that Microsoft may suspend use it judges to be
production.

Repeated against the real deployment, with high reasoning effort and a
blinded panel of three model families, the first run's result held in part.
GPT-6.2 Astra at `xhigh` effort ranked first for the long-horizon plan with
every judge and second for the post-illness revision. GPT-6.2 Sol scored lower
on the live endpoint than in the first run, and higher reasoning effort
improved it: its revision score rose from 2.83 at the default to 3.92 at
`xhigh`. Two identical `xhigh` Sol runs differed by about 0.3 on the plan, so
one run is not enough to separate close candidates. Astra's revision plan, one
of Sol's at `high` and GPT-6.1 Sol's did not reduce load enough in the week of
Race 1; the rule is part of `coach:plan-eval`.

Measured cost per generated plan at `xhigh`: about 12,000 output tokens for
Astra ($9.60 input and $48 output per million tokens in the EU Data Zone, about
$0.50 a plan) and about 10,000 to 13,000 for Sol ($2.40 and $12, about $0.15).
GPT-6.1 Sol used 16,000 to 30,000 output tokens.

Working choice, approved by the owner on 22 November 2026: Astra at `xhigh` to
write and revise multi-week plans, which happens rarely, and Sol at `high` for
weekly reviews and chat, which are short. Both are set by `COACH_*` environment
variables (`coachConfigFromEnv`), with a daily spend cap checked before each
call. The choice stays open until Opus 5.5 has been tried on the same test and
the effect of effort on Sol has been confirmed with more than one run.

Provisioned 22 November 2026 in the owner's subscription: resource group
`rg-hta-coach` and Foundry resource `hta-coach-eu` in Sweden Central, with
Data Zone Standard deployments `gpt-6-2-sol`, `gpt-6-2-astra` and `gpt-6-1-sol`
(50K tokens per minute each) and a $20 monthly budget alert. The key is read
from the resource when needed and is not stored in the repository.

Amendment, 17 December 2026: the plan tier's default deployment is `gpt-6-3-astra`
(`gpt-6.3-astra`, version 2026-12-11, Data Zone Standard, 50K tokens per minute),
created next to `gpt-6-2-astra`, which is left in place to go back to. The owner
asked for the change. One call at `xhigh` with `store: false`, the shape the coach
sends, was answered. The price in `config.ts` (9.6 input and 48 output) is 6.2
Astra's: Azure's retail price list has no 6.3 meters yet and OpenAI's list price
for 6.3 Astra ($8 and $40) is the same as for 6.2 Astra, whose Data Zone price is
that plus 20%. It only sets what the spend cap counts, so it is to be checked
against the first bill.

Correction, the same day: this changes what the offline scripts use (`coach:plan`,
`coach:smoke`, the plan-eval judge) and nothing the application does. The application
asks the model at the routine tier everywhere (`app-config.ts`: `coachConfigForApp`,
`coachConfigForProposal` and `coachConfigForWeekLayout` all name `"routine"`), so notes,
season proposals, weekly layouts, replies, swim plans and the reading of a workout run
on `gpt-6-2-sol`, as ADR 0096 says, and every real-model check of the coach so far was
made with it. The owner chose to leave the application on Sol. The `gpt-6-3-astra`
deployment is not used by it, and nothing of the coach has been checked with 6.3.

Amendment, 17 December 2026: the owner is the application's only user. The module that was
to record an athlete's agreement and withdrawal in the ledger (`consent.ts`: the grant and
withdraw functions for health and Garmin consent, `healthMemoryIds` and `recordModelCall`)
was never called by the application and is removed. Each request keeps the cost of its own
calls (the `model-call` entries), and the health and Garmin tiers are sent as the owner's own
choice, which the code applies as `granted: true`. The two consent topics stay in the list of
internal topics, so an entry under either is never sent to the model. The consequence below
that asks for a settings surface to grant and withdraw consent is not needed for one user.
Opening the coach to anyone else is a new ADR, with the assessment named under Consequences.

## Consequences

- Granting and withdrawing health consent, and recording each call's manifest,
  need storage and a settings surface that do not exist yet.
- A provider's default retention must be disclosed in the consent text. Azure
  keeps abuse-monitoring prompts and replies for 30 days in the resource's
  geography, reviewed by staff in the EEA for EEA resources, and is withdrawing
  its opt-out for models released from 1 November 2026.
- Plans take one to five minutes to generate, longer than a typical serverless
  function allows, so generation must run as a background job.
- Telemetry (Sentry, PostHog) must never capture prompts or replies.
- Opening the coach to anyone but the owner needs a written data protection
  impact assessment first.
