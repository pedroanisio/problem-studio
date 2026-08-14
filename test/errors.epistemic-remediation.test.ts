import { describe, expect, it } from "vitest";

import { Errors } from "../src/application/errors/factories.js";
import { ERROR_REGISTRY, REMEDIATION_ACTIONS } from "../src/generated/errors.js";
import { buildProblemDetailsSchema } from "../src/application/crud/register.js";
import { handleError } from "../src/generated/problem.js";

/**
 * Batch D — the remediation vocabulary becomes epistemic.
 *
 * Every FRAME law violation used to collapse into `correct_field`: a claim
 * lacking evidence, a premise nobody has reviewed this session, a quarantined
 * contradiction and a strength floor all told the agent to "set the field to
 * `expected` and resubmit", which none of them can be fixed by. The action was
 * not merely vague — it was wrong, and an SDK remediation engine acting on it
 * would loop.
 *
 * Rule adopted: an action ships ONLY with a gate that emits it. A vocabulary
 * with no emitter is advertised surface that does not exist.
 */

function fakeReply() {
  const state: { status?: number; headers: Record<string, string>; body?: any } = { headers: {} };
  const reply = {
    code(s: number) {
      state.status = s;
      return reply;
    },
    header(n: string, v: string) {
      state.headers[n.toLowerCase()] = v;
      return reply;
    },
    send(b: unknown) {
      state.body = b;
      return reply;
    },
  };
  return { reply: reply as any, state };
}

function envelopeFor(err: unknown) {
  const { reply, state } = fakeReply();
  handleError({ id: "req-d" } as any, reply, err);
  return state;
}

describe("D — the published action vocabulary", () => {
  it("exports every action as a runtime constant", () => {
    expect([...REMEDIATION_ACTIONS].sort()).toEqual(
      [
        "abandon",
        "add_evidence",
        "backoff_retry",
        "correct_field",
        "create_or_fix_id",
        "create_referent",
        "dispose_claim",
        "escalate",
        "legal_transition",
        "new_idempotency_key",
        "raise_strength",
        "reauthenticate",
        "record_verification",
        "reread_retry",
        "resolve_conflict",
        "supersede_instead",
        "use_existing",
        "wait_retry",
      ].sort(),
    );
  });

  it("publishes exactly that vocabulary in the OpenAPI schema", () => {
    const schema = buildProblemDetailsSchema() as any;

    // Previously derived from ERROR_REGISTRY, which only knows the 12 DEFAULT
    // actions — the epistemic ones are overrides and would have been omitted,
    // so a spec-validating consumer would reject a valid envelope.
    expect([...schema.properties.remediation.properties.action.enum].sort()).toEqual([...REMEDIATION_ACTIONS].sort());
  });

  it("still covers every registry default", () => {
    for (const [cls, row] of Object.entries(ERROR_REGISTRY)) {
      expect(REMEDIATION_ACTIONS, cls).toContain(row.remediation);
    }
  });
});

describe("D — each epistemic action carries what the agent needs to act", () => {
  it("add_evidence names the claim and the evidence types that would qualify", () => {
    const state = envelopeFor(
      Errors.addEvidenceRequired({
        message: "VRF requires evidence of strength ≥ medium",
        claimId: "claim:1",
        acceptableEvidenceTypes: ["E:PRF", "E:CMP"],
      }),
    );

    expect(state.status).toBe(422);
    expect(state.body.code).toBe("ER:VAL");
    expect(state.body.law).toBe("C2");
    expect(state.body.remediation).toEqual({
      action: "add_evidence",
      claimId: "claim:1",
      acceptableEvidenceTypes: ["E:PRF", "E:CMP"],
    });
  });

  it("record_verification is distinct from add_evidence — the second half of C2", () => {
    const state = envelopeFor(
      Errors.verificationRecordRequired({ message: "VRF requires a passing verification record", claimId: "claim:2" }),
    );

    expect(state.body.remediation).toEqual({ action: "record_verification", claimId: "claim:2" });
  });

  it("dispose_claim names every unreviewed premise and the disposition to record", () => {
    const state = envelopeFor(
      Errors.dispositionRequired({
        message: "use forces disposition",
        claimIds: ["claim:a", "claim:b"],
        frameSessionId: "fs:1",
      }),
    );

    expect(state.body.law).toBe("VISION:methodic-doubt");
    expect(state.body.remediation).toEqual({
      action: "dispose_claim",
      claimIds: ["claim:a", "claim:b"],
      frameSessionId: "fs:1",
      disposition: "accepted",
    });
  });

  it("resolve_conflict names the quarantined parties", () => {
    const state = envelopeFor(
      Errors.conflictQuarantined({ message: "quarantined by an unresolved conflict", claimIds: ["claim:x"] }),
    );

    expect(state.body.law).toBe("VISION:contradiction");
    expect(state.body.remediation).toEqual({ action: "resolve_conflict", claimIds: ["claim:x"] });
  });

  it("raise_strength names the floor that was not met", () => {
    const state = envelopeFor(
      Errors.strengthFloorNotMet({ message: "minStrength not met", claimId: "claim:3", minStrength: "checked" }),
    );

    expect(state.body.remediation).toEqual({
      action: "raise_strength",
      claimId: "claim:3",
      minStrength: "checked",
    });
  });

  it("supersede_instead points at the claim to supersede", () => {
    const state = envelopeFor(
      Errors.supersessionRequired({
        message: "VRF may only be refuted or superseded",
        claimId: "claim:4",
        allowed: ["VRF", "RFT"],
      }),
    );

    expect(state.body.law).toBe("ADR-0003:claim-transition-matrix");
    expect(state.body.remediation).toEqual({ action: "supersede_instead", claimId: "claim:4" });
    expect(state.body.violations[0].allowed).toEqual(["VRF", "RFT"]);
  });
});
