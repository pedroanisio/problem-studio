// Timestamp coercion, in one place.
//
// This exists because of a bug that cost a debugging cycle in ADR-0022:
// Drizzle hands back `Date` objects, and `String(date)` renders them WITHOUT
// milliseconds ("Fri Aug 15 2026 00:31:07 GMT-0300"). A comparison written as
// `new Date(String(a)) >= new Date(String(b))` therefore silently truncates
// BOTH sides to whole seconds — and every test that does not race the clock
// still passes.
//
// Every watermark, expiry and cursor comparison in this codebase goes through
// here, so that mistake has exactly one place to be made and it is already made
// correctly.

/** Milliseconds since the epoch, preserving sub-second precision. */
export function millis(value: unknown): number {
  return value instanceof Date ? value.getTime() : new Date(String(value)).getTime();
}

/** A `Date`, whatever the driver handed us. */
export function toDate(value: unknown): Date {
  return value instanceof Date ? value : new Date(String(value));
}
