import { describe, expect, it } from "vitest";
import type { AuthorityPolicy } from "./authority";
import { assembleCoachContext, type CoachContextInput } from "./context";
import { approveProposal, buildProposal, type Candidate, type ProposalInput } from "./pipeline";
import type { MovementFacts, Trigger } from "./triggers";

const m = (slug: string, pattern: string): MovementFacts => ({ slug, pattern });
const deep: Trigger = { label: "synthetic depth trigger", patterns: ["squat"] };

function contextInput(overrides: Partial<CoachContextInput> = {}): CoachContextInput {
  return {
    today: "2026-11-21", profile: { trainingDaysPerWeek: 5, allowsTwoADays: false },
    limitations: { read: "ok", active: 1 }, goals: { priorityEvents: 1, seasons: 1, unstructuredNotes: false },
    programs: [{ endsOn: "2027-02-01" }], upcoming: [], sessions: [], sessionsWithLoggedWork: new Set(),
    loggedRows: 0, rowCap: 1000, swim: { plans: 1 }, readiness: { latestDate: "2026-11-20" }, ...overrides,
  };
}

const grant: AuthorityPolicy = { auto: [{ kind: "swap_accessory" }, { kind: "move_future_swim", maxShiftDays: 2, sameWeekOnly: true }], maxAutoChangesPerWeek: 2 };
const swap = (id: string, extra: Partial<Candidate> = {}): Candidate => ({
  id, summary: id, action: { kind: "swap_accessory" }, from: m("lunge", "squat"),
  alternatives: [m("thruster", "squat"), m("side-plank", "isolation")], ...extra,
});

function input(overrides: Partial<ProposalInput> = {}): ProposalInput {
  return {
    basis: "r1", context: assembleCoachContext(contextInput()), candidates: [swap("a")], triggers: [deep],
    protectedSlugs: [], policy: grant, autoChangesThisWeek: 0, ...overrides,
  };
}

describe("coach proposal pipeline", () => {
  it("DC-K4 vets the swap, reports what it skipped, and applies the athlete's grant", () => {
    const { items } = buildProposal(input());
    expect(items).toEqual([{
      id: "a", summary: "a", verdict: "auto", chosen: "side-plank",
      reasons: ["skipped_for_trigger:thruster", "replaces_trigger:synthetic depth trigger"],
    }]);
  });

  it("DC-V1 blocks every change when the limitations cannot be read", () => {
    const context = assembleCoachContext(contextInput({ limitations: { read: "error", active: 0 } }));
    expect(buildProposal(input({ context })).items[0]).toMatchObject({ verdict: "blocked", reasons: ["limitations_unreadable"] });
  });

  it("never acts automatically while the athlete's limitations are unconfirmed", () => {
    const context = assembleCoachContext(contextInput({ limitations: { read: "ok", active: 0 } }));
    expect(buildProposal(input({ context })).items[0]).toMatchObject({ verdict: "ask", reasons: expect.arrayContaining(["limitations_unconfirmed"]) });
  });

  it("blocks a swap that would remove a movement the athlete said must stay", () => {
    const candidate = swap("rdl", { from: m("single-leg-rdl-bb", "hinge") });
    expect(buildProposal(input({ candidates: [candidate], protectedSlugs: ["single-leg-rdl-bb"] })).items[0])
      .toMatchObject({ verdict: "blocked", reasons: ["protected_by_athlete"] });
  });

  it("blocks a swap with no safe replacement instead of choosing a triggering one", () => {
    const candidate = swap("cossack", { alternatives: [m("thruster", "squat"), m("goblet-squat", "squat")] });
    expect(buildProposal(input({ candidates: [candidate] })).items[0]).toMatchObject({ verdict: "blocked", reasons: ["no_safe_alternative"] });
  });

  it("stops going automatic once the weekly cap is used, counting earlier items in the same proposal", () => {
    const candidates = [swap("a"), swap("b"), swap("c")];
    expect(buildProposal(input({ candidates })).items.map((item) => item.verdict)).toEqual(["auto", "auto", "ask"]);
    expect(buildProposal(input({ candidates, autoChangesThisWeek: 2 })).items.map((item) => item.verdict)).toEqual(["ask", "ask", "ask"]);
  });

  it("blocks starting the next block until the athlete's goal is answered, and never delegates editing finished work", () => {
    const context = assembleCoachContext(contextInput({ goals: { priorityEvents: 0, seasons: 0, unstructuredNotes: false } }));
    const next: Candidate = { id: "next", summary: "next", action: { kind: "start_next_block" } };
    const edit: Candidate = { id: "edit", summary: "edit", action: { kind: "edit_started_or_completed_workout" } };
    expect(buildProposal(input({ context, candidates: [next, edit] })).items).toMatchObject([
      { verdict: "blocked", reasons: ["unanswered:set_goal"] }, { verdict: "blocked", reasons: ["not_delegable"] },
    ]);
  });

  describe("approval", () => {
    const needsApproval = () => buildProposal(input({ policy: { auto: [], maxAutoChangesPerWeek: 0 }, candidates: [swap("a"), swap("blocked", { alternatives: [m("thruster", "squat")] })] }));

    it("applies only the items that need approval, never a blocked one, and only once", () => {
      const proposal = needsApproval();
      const receipts = new Set<string>();
      const first = approveProposal(proposal, proposal.digest, "r1", receipts);
      expect(first.status).toBe("applied");
      expect(first.apply.map((item) => item.id)).toEqual(["a"]);
      expect(approveProposal(proposal, proposal.digest, "r1", receipts).status).toBe("replayed");
    });

    it("rejects an approval of different content, or after the basis moved", () => {
      const proposal = needsApproval();
      expect(approveProposal(proposal, "0".repeat(64), "r1", new Set()).status).toBe("invalid");
      expect(approveProposal(proposal, proposal.digest, "r2", new Set()).status).toBe("stale");
    });

    it("changes the digest when any item, reason or the basis changes", () => {
      const base = needsApproval().digest;
      expect(buildProposal(input({ basis: "r2", policy: { auto: [], maxAutoChangesPerWeek: 0 }, candidates: [swap("a"), swap("blocked", { alternatives: [m("thruster", "squat")] })] })).digest).not.toBe(base);
      expect(buildProposal(input({ policy: { auto: [], maxAutoChangesPerWeek: 0 }, candidates: [swap("a")] })).digest).not.toBe(base);
    });

    it("has nothing to apply when every item is automatic or blocked", () => {
      const proposal = buildProposal(input());
      expect(approveProposal(proposal, proposal.digest, "r1", new Set()).status).toBe("nothing_to_apply");
    });
  });
});
