import type { ZodError } from "zod";

import type { Remediation, Violation } from "../../generated/errors.js";
import type { LawId } from "../../domain/laws.js";
import { Errors } from "./factories.js";

function escapeJsonPointerSegment(segment: string): string {
  return segment.replace(/~/g, "~0").replace(/\//g, "~1");
}

export function jsonPointer(path: Array<PropertyKey>): string {
  if (path.length === 0) return "/";
  return "/" + path.map((segment) => escapeJsonPointerSegment(String(segment))).join("/");
}

export function violationsFromZod(error: ZodError): Violation[] {
  return error.issues.map((issue) => ({
    path: jsonPointer(issue.path),
    rule: issue.code,
    expected: issue.message,
  }));
}

/**
 * A one-line human summary of a Zod failure.
 *
 * `ZodError.message` is the pretty-printed JSON of the issue array. Using it as
 * `detail` shipped the machine payload twice — once unreadable (embedded JSON
 * with newlines, inside a JSON string) and once structured in `violations` —
 * on the most frequent error class in the API. frame-vocabulary §12 is explicit
 * that `detail` is for the human reviewer and that agents must never parse it
 * for control flow, so the structure belongs in `violations` alone.
 */
export function summarizeZodIssues(error: ZodError): string {
  const paths = error.issues.map((issue) => jsonPointer(issue.path));
  const unique = [...new Set(paths)];
  return `validation failed for ${unique.length} field${unique.length === 1 ? "" : "s"}: ${unique.join(", ")}`;
}

export function validationErrorFromZod(error: ZodError | undefined, fallback = "invalid request") {
  if (!error) {
    return Errors.validationFailed(fallback, [{ path: "/", rule: "invalid_request", expected: fallback }]);
  }
  return Errors.validationFailed(summarizeZodIssues(error), violationsFromZod(error));
}

export function validationErrorForField(input: {
  message: string;
  path: string;
  rule: string;
  expected?: string;
  value?: unknown;
}) {
  return Errors.validationFailed(input.message, [
    {
      path: input.path,
      rule: input.rule,
      ...(input.expected !== undefined ? { expected: input.expected } : {}),
      ...(input.value !== undefined ? { value: input.value } : {}),
    },
  ]);
}

/**
 * Raise a FRAME law violation.
 *
 * `rule` is REQUIRED, and deliberately so. It used to default to the string
 * `"domain-rule"`, which meant every gate in the system — a vacuous falsifier, a
 * circular justification, a demotion the transition matrix forbids — reported
 * the same non-identifier, leaving an agent no choice but to parse `detail`
 * (the one thing frame-vocabulary §12 tells it never to do). Making the
 * parameter required turns the type checker into the guard: a new gate cannot
 * be added without naming the rule it enforces.
 *
 * `law` names the governing invariant (`C2`, `C5`, an ADR id). §12 has always
 * documented the field; until now only `reference-policy:STRICT` populated it.
 *
 * `allowed` carries the legal target values when the rule defines a closed set,
 * so the agent's next move is data rather than prose.
 */
export function validationErrorFromRules(
  message: string,
  rules: string[],
  options: {
    path?: string;
    rule: string;
    law?: LawId;
    value?: unknown;
    allowed?: string[];
    remediation?: Remediation;
  },
) {
  const violations: Violation[] = (rules.length ? rules : [message]).map((rule) => ({
    path: options.path ?? "/",
    rule: options.rule,
    expected: rule,
    ...(options.value !== undefined ? { value: options.value } : {}),
    ...(options.allowed !== undefined ? { allowed: options.allowed } : {}),
  }));
  return Errors.validationFailed(message, violations, options.law, options.remediation);
}
