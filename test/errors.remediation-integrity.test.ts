import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { Errors } from "../src/application/errors/factories.js";
import { ERROR_REGISTRY } from "../src/generated/errors.js";
import { handleError } from "../src/generated/problem.js";

/**
 * Batch A4 + B5 + B6 — integrity of the two machine-readable affordances the
 * envelope has: `remediation.action` and `remediation.allowed[]`.
 *
 * A4  `not_implemented` defaults to `abandon` ("this will never work"). A
 *     capability that is merely UNCONFIGURED is a different situation: an
 *     operator action fixes it. Sites must be able to override the default
 *     without changing the registry class.
 *
 * B5  `legal_transition.allowed[]` is the ONLY field that tells an agent its
 *     legal next moves. Three sites shipped prose in it ("issue a new key"),
 *     which breaks `allowed.includes(target)` for every consumer.
 *
 * B6  `retryable` and `remediation` must not contradict each other. ADR-0001
 *     fixes both per class, so this pins the pairs rather than changing them:
 *     a flip is a contract change and belongs to a superseding ADR.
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
  handleError({ id: "req-rem" } as any, reply, err);
  return state;
}

describe("A4 — an unconfigured capability is not an abandoned one", () => {
  it("keeps `abandon` as the not_implemented default", () => {
    const state = envelopeFor(Errors.notImplemented("this operation does not exist"));

    expect(state.status).toBe(501);
    expect(state.body.code).toBe("ER:NIMP");
    expect(state.body.remediation).toEqual({ action: "abandon" });
  });

  it("accepts a remediation override so a config gate can say `escalate`", () => {
    const state = envelopeFor(
      Errors.notImplemented("triple store is not configured (FUSEKI_URL unset)", { action: "escalate" }),
    );

    expect(state.status).toBe(501);
    expect(state.body.code).toBe("ER:NIMP");
    expect(state.body.remediation).toEqual({ action: "escalate" });
  });
});

describe("B5 — `allowed[]` carries states, never prose", () => {
  const STATE_TOKEN = /^[A-Za-z0-9][A-Za-z0-9:_.-]*$/;

  it("rejects whitespace-bearing entries in the factory contract", () => {
    const state = envelopeFor(Errors.invalidStateTransition("api key is already revoked", ["revoked"]));

    for (const allowed of state.body.remediation.allowed) {
      expect(allowed, `"${allowed}" must be a state token, not an instruction`).toMatch(STATE_TOKEN);
    }
  });

  it("no call site in src/ ships an instruction inside allowed[]", () => {
    const files: string[] = [];
    (function walk(dir: string) {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (full.endsWith(".ts")) files.push(full);
      }
    })("src");

    const offenders: string[] = [];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(/invalidStateTransition\([\s\S]*?,\s*(\[[^\]]*\])\s*\)/g)) {
        for (const literal of match[1].matchAll(/"([^"]*)"/g)) {
          if (!STATE_TOKEN.test(literal[1])) offenders.push(`${file}: "${literal[1]}"`);
        }
      }
    }

    expect(offenders, `allowed[] must list target states, not prose:\n${offenders.join("\n")}`).toEqual([]);
  });
});

describe("B6 — retryable and remediation agree, and the pairing is pinned", () => {
  it("pins every registry class's (status, retryable, remediation) triple", () => {
    const pinned = Object.fromEntries(
      Object.entries(ERROR_REGISTRY).map(([cls, row]) => [cls, [row.status, row.retryable, row.remediation]]),
    );

    expect(pinned).toEqual({
      validation_failed: [422, false, "correct_field"],
      reference_not_found: [422, false, "create_referent"],
      not_found: [404, false, "create_or_fix_id"],
      version_conflict: [409, true, "reread_retry"],
      duplicate_resource: [409, false, "use_existing"],
      idempotency_conflict: [409, false, "new_idempotency_key"],
      precondition_failed: [412, false, "reread_retry"],
      invalid_state_transition: [409, false, "legal_transition"],
      rate_limited: [429, true, "wait_retry"],
      // ADR-0023: another session holds an advisory lease. Retryable BY WAITING —
      // `retryAfter` carries the seconds until it expires, so the agent can decide
      // to wait, work elsewhere, or ask. It refuses the lease, never the write.
      lease_held: [409, true, "wait_retry"],
      unauthorized: [401, false, "reauthenticate"],
      forbidden: [403, false, "escalate"],
      external_service_failed: [502, true, "backoff_retry"],
      not_implemented: [501, false, "abandon"],
      internal_error: [500, false, "escalate"],
    });
  });

  it("marks every retryable class with a remediation that a retry can satisfy", () => {
    const retryableActions = new Set(["reread_retry", "wait_retry", "backoff_retry"]);

    for (const [cls, row] of Object.entries(ERROR_REGISTRY)) {
      if (row.retryable) {
        expect(retryableActions.has(row.remediation), `${cls} is retryable`).toBe(true);
      }
    }
  });
});
