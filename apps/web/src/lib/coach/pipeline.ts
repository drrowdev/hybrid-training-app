import { createHash } from "node:crypto";
import { authorize, type AuthorityPolicy, type CoachAction } from "./authority";
import type { CoachContext } from "./context";
import { chooseAlternative, triggeredBy, type MovementFacts, type Trigger } from "./triggers";

export type Candidate = {
  id: string;
  summary: string;
  action: CoachAction;
  /** The movement being replaced, when the change swaps one. */
  from?: MovementFacts;
  /** Replacement candidates in the app's ranked order, for swaps. */
  alternatives?: readonly MovementFacts[];
};

export type ItemVerdict = "auto" | "ask" | "blocked";

export type ProposalItem = {
  id: string;
  summary: string;
  verdict: ItemVerdict;
  reasons: string[];
  /** The replacement the coach chose, for a swap. */
  chosen?: string;
};

export type Proposal = {
  /** Binds an approval to exactly this basis and these items. */
  digest: string;
  basis: string;
  items: ProposalItem[];
};

export type ProposalInput = {
  /** The version of everything the proposal was derived from; approval fails if it moves. */
  basis: string;
  context: CoachContext;
  candidates: readonly Candidate[];
  triggers: readonly Trigger[];
  /** Movements the athlete has said must stay in the programme. */
  protectedSlugs: readonly string[];
  policy: AuthorityPolicy;
  autoChangesThisWeek: number;
};

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stable(entry)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/**
 * Turns candidate changes into a proposal. The model suggests; this decides what is blocked,
 * what needs the athlete, and what may proceed on a grant. Nothing here writes anything.
 */
export function buildProposal(input: ProposalInput): Proposal {
  const { context } = input;
  const limitationsUnreadable = context.limitations.status === "missing";
  const limitationsUnconfirmed = context.limitations.status === "unverified";
  const blockingQuestion = context.questions.find((question) => question.blocks === "prescription");
  let autoUsed = input.autoChangesThisWeek;

  const items = input.candidates.map((candidate): ProposalItem => {
    const base = { id: candidate.id, summary: candidate.summary };
    if (limitationsUnreadable) return { ...base, verdict: "blocked", reasons: ["limitations_unreadable"] };
    if (candidate.from && input.protectedSlugs.includes(candidate.from.slug)) {
      return { ...base, verdict: "blocked", reasons: ["protected_by_athlete"] };
    }
    if (candidate.action.kind === "start_next_block" && blockingQuestion) {
      return { ...base, verdict: "blocked", reasons: [`unanswered:${blockingQuestion.code}`] };
    }

    const reasons: string[] = [];
    let chosen: string | undefined;
    if (candidate.alternatives) {
      const choice = chooseAlternative(candidate.alternatives, input.triggers);
      if (!choice.chosen) return { ...base, verdict: "blocked", reasons: ["no_safe_alternative"] };
      chosen = choice.chosen.slug;
      if (choice.rejected.length > 0) reasons.push(`skipped_for_trigger:${choice.rejected.map((entry) => entry.slug).join(",")}`);
    }
    const from = candidate.from ? triggeredBy(candidate.from, input.triggers) : null;
    if (from) reasons.push(`replaces_trigger:${from.label}`);

    let verdict = authorize(candidate.action, input.policy, autoUsed);
    if (verdict === "forbidden") return { ...base, verdict: "blocked", reasons: ["not_delegable"] };
    if (verdict === "auto" && limitationsUnconfirmed) {
      verdict = "ask";
      reasons.push("limitations_unconfirmed");
    }
    if (verdict === "auto") autoUsed++;
    return { ...base, verdict, reasons, ...(chosen ? { chosen } : {}) };
  });

  const digest = createHash("sha256").update(stable({ basis: input.basis, items })).digest("hex");
  return { digest, basis: input.basis, items };
}

export type ApprovalResult =
  | { status: "applied" | "replayed"; apply: ProposalItem[] }
  | { status: "stale" | "invalid" | "nothing_to_apply"; apply: [] };

/**
 * Approval is for exactly one proposal at one basis. Blocked items can never be applied, even
 * when the digest matches; items that were already automatic are not repeated here.
 */
export function approveProposal(
  proposal: Proposal,
  digest: string,
  currentBasis: string,
  receipts: Set<string>,
): ApprovalResult {
  if (digest !== proposal.digest) return { status: "invalid", apply: [] };
  const apply = proposal.items.filter((item) => item.verdict === "ask");
  if (receipts.has(digest)) return { status: "replayed", apply };
  if (currentBasis !== proposal.basis) return { status: "stale", apply: [] };
  if (apply.length === 0) return { status: "nothing_to_apply", apply: [] };
  receipts.add(digest);
  return { status: "applied", apply };
}
