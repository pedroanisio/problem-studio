/**
 * The complete published remediation vocabulary, as a runtime constant.
 *
 * This exists so the OpenAPI `remediation.action` enum can be derived from the
 * WHOLE vocabulary. Deriving it from `ERROR_REGISTRY` (as it briefly was) only
 * captures the 12 per-class DEFAULTS and silently omits every action emitted as
 * a per-site override — which would make a spec-validating consumer reject a
 * perfectly valid envelope.
 *
 * The `Remediation` union below is built from these literals, so the type and
 * the published enum cannot drift apart.
 */
export const REMEDIATION_ACTIONS = [
  // Transport / CRUD repairs.
  "correct_field",
  "create_referent",
  "create_or_fix_id",
  "reread_retry",
  "use_existing",
  "new_idempotency_key",
  "legal_transition",
  "wait_retry",
  "reauthenticate",
  "escalate",
  "backoff_retry",
  "abandon",
  // Epistemic moves (ADR-0016). Each one ships with a gate that emits it: a
  // vocabulary entry with no emitter is advertised surface that does not exist.
  "add_evidence",
  "record_verification",
  "dispose_claim",
  "resolve_conflict",
  "raise_strength",
  "supersede_instead",
] as const;

export type RemediationAction = (typeof REMEDIATION_ACTIONS)[number];

export type Remediation =
  | { action: "correct_field" }
  | { action: "create_referent"; resource: string; businessKey: string; then: "retry" }
  /** `resource`/`id` say WHICH addressed resource was absent — a route may carry several. */
  | { action: "create_or_fix_id"; resource: string; id: string }
  | { action: "reread_retry" }
  | { action: "use_existing"; id: string }
  | { action: "new_idempotency_key" }
  | { action: "legal_transition"; allowed: string[] }
  | { action: "wait_retry"; retryAfter: number }
  | { action: "reauthenticate" }
  | { action: "escalate" }
  | { action: "backoff_retry" }
  | { action: "abandon" }
  // ── Epistemic moves (ADR-0016) ────────────────────────────────────────────
  /** The claim cannot reach the requested status until qualifying evidence exists (C2). */
  | { action: "add_evidence"; claimId: string; acceptableEvidenceTypes: string[] }
  /** Evidence proves a claim CAN be verified; this says nobody has recorded that they DID (C2). */
  | { action: "record_verification"; claimId: string }
  /**
   * Unreviewed premises must be disposed in the acting session before they can
   * be leaned on.
   *
   * ADR-0021: `frameSessionId` is OPTIONAL, and its ABSENCE is itself the
   * instruction. Present → dispose these claims in that session and replay.
   * Absent → the write named no session at all, so the agent must declare one
   * (its own open session) and dispose them there. The dispatch is unchanged
   * either way: an agent already branching on `dispose_claim` needs no new
   * branch, only to notice which case it is in.
   */
  | { action: "dispose_claim"; claimIds: string[]; frameSessionId?: string; disposition: "accepted" }
  /** Both parties to a contradiction are quarantined until the conflict is resolved. */
  | { action: "resolve_conflict"; claimIds: string[] }
  /** Supporting evidence exists but is weaker than the floor the claim declares. */
  | { action: "raise_strength"; claimId: string; minStrength: string }
  /** Trusted knowledge falls only to counter-evidence or supersession — never a rewrite. */
  | { action: "supersede_instead"; claimId: string };

import type { LawId } from "../domain/laws.js";

export interface Violation {
  path: string;
  value?: unknown;
  rule: string;
  expected?: string;
  /**
   * The legal target values, when the violated rule defines a closed set (e.g.
   * the ADR-0003 claim transition matrix). `expected` states the constraint for
   * the human reviewer; `allowed` is what an agent branches on, so it never has
   * to parse prose to learn its next legal move.
   */
  allowed?: string[];
  policy?: "STRICT" | "ADVISORY";
}

export interface ErrorExtra {
  violations?: Violation[];
  remediation?: Remediation;
  /**
   * ADR-0024: typed against the law registry, so a gate emitting a law outside
   * it is a BUILD failure rather than an envelope the agent cannot resolve.
   * The runtime half is the drift test that scans src in both directions.
   */
  law?: LawId | null;
  retryAfter?: number;
}

export interface ErrorEnvelope {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  code: ErrorCode;
  retryable: boolean;
  retryAfter?: number;
  law?: string | null;
  violations?: Violation[];
  remediation?: Remediation;
}

interface ErrorRegistryRow {
  code: `ER:${string}`;
  status: number;
  retryable: boolean;
  remediation: Remediation["action"];
  law: string | null;
}

export const ERROR_REGISTRY = {
  validation_failed: { code: "ER:VAL", status: 422, retryable: false, remediation: "correct_field", law: null },
  reference_not_found: {
    code: "ER:REF",
    status: 422,
    retryable: false,
    remediation: "create_referent",
    law: "reference-policy:STRICT",
  },
  not_found: { code: "ER:NFD", status: 404, retryable: false, remediation: "create_or_fix_id", law: null },
  version_conflict: { code: "ER:VER", status: 409, retryable: true, remediation: "reread_retry", law: null },
  duplicate_resource: { code: "ER:DUP", status: 409, retryable: false, remediation: "use_existing", law: null },
  idempotency_conflict: {
    code: "ER:IDM",
    status: 409,
    retryable: false,
    remediation: "new_idempotency_key",
    law: null,
  },
  precondition_failed: { code: "ER:PRE", status: 412, retryable: false, remediation: "reread_retry", law: null },
  invalid_state_transition: {
    code: "ER:STATE",
    status: 409,
    retryable: false,
    remediation: "legal_transition",
    law: null,
  },
  rate_limited: { code: "ER:RATE", status: 429, retryable: true, remediation: "wait_retry", law: null },
  /**
   * ADR-0023: another session holds an advisory lease on this subject. Retryable
   * BY WAITING — the envelope carries `retryAfter` (seconds until the lease
   * expires) and names the holder, so the agent can decide to wait, work
   * elsewhere, or ask. It refuses the LEASE, never the underlying write.
   */
  lease_held: { code: "ER:LSE", status: 409, retryable: true, remediation: "wait_retry", law: null },
  unauthorized: { code: "ER:AUTH", status: 401, retryable: false, remediation: "reauthenticate", law: null },
  forbidden: { code: "ER:FBD", status: 403, retryable: false, remediation: "escalate", law: null },
  external_service_failed: { code: "ER:EXT", status: 502, retryable: true, remediation: "backoff_retry", law: null },
  not_implemented: { code: "ER:NIMP", status: 501, retryable: false, remediation: "abandon", law: null },
  internal_error: { code: "ER:INT", status: 500, retryable: false, remediation: "escalate", law: null },
} as const satisfies Record<string, ErrorRegistryRow>;

export type ErrorClass = keyof typeof ERROR_REGISTRY;
export type ErrorCode = (typeof ERROR_REGISTRY)[ErrorClass]["code"];

export const ERROR_TAXONOMY: Record<ErrorClass, { status: number; retryable: boolean }> = Object.fromEntries(
  Object.entries(ERROR_REGISTRY).map(([key, row]) => [key, { status: row.status, retryable: row.retryable }]),
) as Record<ErrorClass, { status: number; retryable: boolean }>;

export const WIRE_TO_CODE: Record<ErrorClass, ErrorCode> = Object.fromEntries(
  Object.entries(ERROR_REGISTRY).map(([key, row]) => [key, row.code]),
) as Record<ErrorClass, ErrorCode>;

export function isErrorClass(value: string): value is ErrorClass {
  return Object.hasOwn(ERROR_REGISTRY, value);
}

// RFC 9457 `type` for a registry class: a path-absolute URI reference
// ("/errors/<class>") that resolves against the request's own origin on any
// deployment host and dereferences to GET /errors/:error_class (router.ts).
// Non-registry titles (framework codes like FST_ERR_*) get "about:blank" —
// RFC 9457's "no semantics beyond the status code" type — because a
// /errors/<fastify-code> reference would dangle.
export function problemTypeUri(title: string): string {
  return isErrorClass(title) ? `/errors/${title}` : "about:blank";
}

export function defaultRemediation(errorClass: ErrorClass): Remediation {
  const action = ERROR_REGISTRY[errorClass].remediation;
  switch (action) {
    case "create_referent":
      return { action, resource: "unknown", businessKey: "unknown", then: "retry" };
    case "use_existing":
      return { action, id: "unknown" };
    case "legal_transition":
      return { action, allowed: [] };
    case "wait_retry":
      return { action, retryAfter: 0 };
    case "create_or_fix_id":
      return { action, resource: "unknown", id: "unknown" };
    default:
      return { action } as Remediation;
  }
}

/**
 * An upstream dependency failed. Thrown by `src/infrastructure/**`, which must
 * not know about HTTP: `handleError` maps this to `external_service_failed`
 * (ER:EXT, 502, retryable, `backoff_retry`).
 *
 * Before this type existed those failures were raised as bare `Error`s and fell
 * through to the terminal `internal_error` branch — a Fuseki hiccup told the
 * agent to stop and escalate to a human when the correct move was bounded
 * backoff.
 *
 * `upstreamBody` is deliberately NOT part of `message`: the message becomes the
 * envelope's `detail` and is returned to the caller, so echoing an upstream
 * response body there would forward another system's payload to our client.
 * Keep it on the instance for server-side logging only.
 */
export class ExternalServiceError extends Error {
  constructor(
    readonly service: string,
    readonly reason: string,
    readonly upstreamStatus?: number,
    readonly upstreamBody?: string,
  ) {
    super(upstreamStatus == null ? `${service}: ${reason}` : `${service}: ${reason} (upstream status ${upstreamStatus})`);
    this.name = "ExternalServiceError";
  }
}

/**
 * An external-service call was refused before it left this process because the
 * CALLER's input broke the service's contract (an oversized statement, too many
 * axioms). This is a 422 the client can fix, not a 500 fault of ours — it used
 * to be a bare `Error` and therefore reported as `internal_error`.
 *
 * Like `ExternalServiceError` this is HTTP-agnostic on purpose: infrastructure
 * must not construct `DomainError` (ADR-0001 keeps that behind the typed
 * factories, pinned by test/adr-error-factory-drift.test.ts), so the mapping to
 * an envelope happens once, in `handleError`.
 */
export class ExternalInputRejectedError extends Error {
  constructor(
    readonly service: string,
    readonly path: string,
    readonly rule: string,
    readonly expected: string,
    message: string,
  ) {
    super(message);
    this.name = "ExternalInputRejectedError";
  }
}

export class DomainError extends Error {
  public readonly errorClass: ErrorClass;
  public readonly extra: ErrorExtra;

  constructor(errorClass: ErrorClass, message?: string, extra: ErrorExtra = {}) {
    super(message || errorClass);
    this.errorClass = errorClass;
    this.extra = extra;
  }

  private get row() {
    return ERROR_REGISTRY[this.errorClass] ?? ERROR_REGISTRY.internal_error;
  }

  get status(): number {
    return this.row.status;
  }

  get retryable(): boolean {
    return this.row.retryable;
  }

  get code(): ErrorCode {
    return this.row.code;
  }

  get law(): string | null {
    return this.extra.law ?? this.row.law;
  }
}
