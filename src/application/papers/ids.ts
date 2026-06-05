// src/application extension zone — ID bridging between the frame_core domain
// (opaque text/UUID ids) and the academic-paper schema (kebab-prefixed ids,
// e.g. `claim-…`, `work-…`, matched by `^<prefix>-[a-z0-9-]+$`).
//
// Round-trip property: an id that already conforms to the academic prefix is
// passed through unchanged, so ingest(academic) → compose(frame_core) preserves
// ids for academic-sourced data.

/** Lowercase and reduce to the `[a-z0-9-]+` alphabet the id regexes accept. */
export function slugify(raw: string): string {
  const s = raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return s.length ? s : "x";
}

/** Project a frame_core id into an academic id with the given kebab prefix.
 *  Idempotent when the id already carries that prefix. */
export function toAcademicId(prefix: string, raw: string): string {
  if (new RegExp(`^${prefix}-[a-z0-9-]+$`).test(raw)) return raw;
  return `${prefix}-${slugify(raw)}`;
}
