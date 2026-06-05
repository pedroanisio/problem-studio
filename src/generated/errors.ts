export type ErrorClass = "validation_failed" | "not_found" | "version_conflict" | "idempotency_conflict" | "precondition_failed" | "unauthorized" | "forbidden" | "rate_limited" | "not_implemented" | "internal_error" | "external_service_failed" | "invalid_state_transition" | "duplicate_resource";

export const ERROR_TAXONOMY: Record<string, { status: number; retryable: boolean }> = {
  validation_failed: { status: 422, retryable: false },
  not_found: { status: 404, retryable: false },
  version_conflict: { status: 409, retryable: true },
  idempotency_conflict: { status: 409, retryable: false },
  // FRAME Phase 0 dedup: a row with the same canonical hash already exists in the
  // problem. Not retryable — retrying the identical body reproduces the conflict.
  duplicate_resource: { status: 409, retryable: false },
  precondition_failed: { status: 412, retryable: false },
  unauthorized: { status: 401, retryable: false },
  forbidden: { status: 403, retryable: false },
  rate_limited: { status: 429, retryable: true },
  not_implemented: { status: 501, retryable: false },
  internal_error: { status: 500, retryable: false },
  external_service_failed: { status: 502, retryable: true },
  invalid_state_transition: { status: 409, retryable: false },
};

export class DomainError extends Error {
  constructor(public errorClass: string, message?: string) {
    super(message || errorClass);
  }
  get status(): number {
    return ERROR_TAXONOMY[this.errorClass]?.status ?? 500;
  }
  get retryable(): boolean {
    return ERROR_TAXONOMY[this.errorClass]?.retryable ?? false;
  }
}
