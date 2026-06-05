import type { ZodError } from "zod";

import type { Violation } from "../../generated/errors.js";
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

export function validationErrorFromZod(error: ZodError | undefined, fallback = "invalid request") {
  if (!error) {
    return Errors.validationFailed(fallback, [{ path: "/", rule: "invalid_request", expected: fallback }]);
  }
  return Errors.validationFailed(error.message, violationsFromZod(error));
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

export function validationErrorFromRules(message: string, rules: string[], options: { path?: string; rule?: string } = {}) {
  const violations = (rules.length ? rules : [message]).map((rule) => ({
    path: options.path ?? "/",
    rule: options.rule ?? "domain-rule",
    expected: rule,
  }));
  return Errors.validationFailed(message, violations);
}
