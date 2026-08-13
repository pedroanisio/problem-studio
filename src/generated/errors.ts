export type Remediation =
  | { action: "correct_field" }
  | { action: "create_referent"; resource: string; businessKey: string; then: "retry" }
  | { action: "create_or_fix_id" }
  | { action: "reread_retry" }
  | { action: "use_existing"; id: string }
  | { action: "new_idempotency_key" }
  | { action: "legal_transition"; allowed: string[] }
  | { action: "wait_retry"; retryAfter: number }
  | { action: "reauthenticate" }
  | { action: "escalate" }
  | { action: "backoff_retry" }
  | { action: "abandon" };

export interface Violation {
  path: string;
  value?: unknown;
  rule: string;
  expected?: string;
  policy?: "STRICT" | "ADVISORY";
}

export interface ErrorExtra {
  violations?: Violation[];
  remediation?: Remediation;
  law?: string | null;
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
  return Object.prototype.hasOwnProperty.call(ERROR_REGISTRY, value);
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
    default:
      return { action } as Remediation;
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
