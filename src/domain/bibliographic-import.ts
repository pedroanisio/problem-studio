// src/domain extension zone — FRAME Phase 4 (Scale) bibliographic import.
//
// Pure, deterministic parsers that map an arXiv Atom feed or a PubMed esummary
// document into normalized `WorkImport` records (the shape the import endpoint
// upserts into `works`). No network, no DB — fully unit-testable against
// fixtures. PALS's LAW: external feed content is untrusted; every record is
// validated here (title required, fields typed) and malformed entries are
// skipped, never silently coerced.
//
// SCOPE NOTE (arXiv): parseArxivAtom is a TARGETED extractor for arXiv's stable
// Atom export shape (entry → title / id / published / author>name / arxiv:doi /
// arxiv:journal_ref) — NOT a general XML parser. Entries it cannot parse (no
// title) are dropped. This avoids adding an XML dependency for one stable format.

export interface WorkImport {
  source: "arxiv" | "pubmed";
  /** Stable external identifier, e.g. "arxiv:2401.00001" or "pubmed:38000000". */
  externalId: string;
  kind: string; // workKind value
  title: string;
  authorsFreeText: string[];
  year: number | null;
  doi: string | null;
  url: string | null;
  venue: string | null;
}

// ── shared helpers ───────────────────────────────────────────────────────────
function decodeEntities(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}
function clean(s: string): string {
  return decodeEntities(s).replace(/\s+/g, " ").trim();
}
function yearFrom(s: string | null | undefined): number | null {
  if (!s) return null;
  const m = s.match(/\b(\d{4})\b/);
  if (!m) return null;
  const y = Number(m[1]);
  return y >= 0 && y <= 2100 ? y : null;
}

// ── arXiv Atom ───────────────────────────────────────────────────────────────
/** First inner text of <name>…</name> (namespace-aware via the literal tag). */
function firstTag(block: string, tag: string): string | null {
  const m = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i"));
  return m ? clean(m[1]) : null;
}
function allTags(block: string, tag: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "gi");
  let m: RegExpExecArray | null;
  while ((m = re.exec(block)) !== null) out.push(clean(m[1]));
  return out;
}

export function parseArxivAtom(xml: string): WorkImport[] {
  const entries = xml.match(/<entry\b[\s\S]*?<\/entry>/gi) ?? [];
  const out: WorkImport[] = [];
  for (const entry of entries) {
    const title = firstTag(entry, "title");
    if (!title) continue; // a work must have a title
    const idRaw = firstTag(entry, "id") ?? "";
    // id looks like http://arxiv.org/abs/2401.00001v1 → strip prefix + version
    const absId = idRaw.replace(/^https?:\/\/arxiv\.org\/abs\//i, "").replace(/v\d+$/i, "");
    const externalId = absId ? `arxiv:${absId}` : `arxiv:${title.slice(0, 40)}`;
    const authors = allTags(entry, "name").filter((n) => n.length > 0);
    const doi = firstTag(entry, "arxiv:doi");
    const venue = firstTag(entry, "arxiv:journal_ref");
    out.push({
      source: "arxiv",
      externalId,
      kind: "preprint",
      title,
      authorsFreeText: authors,
      year: yearFrom(firstTag(entry, "published")),
      doi: doi && doi.length > 0 ? doi : null,
      url: idRaw || null,
      venue: venue && venue.length > 0 ? venue : null,
    });
  }
  return out;
}

// ── PubMed esummary (retmode=json) ───────────────────────────────────────────
interface PubmedDoc {
  uid?: string;
  title?: string;
  authors?: Array<{ name?: string }>;
  pubdate?: string;
  articleids?: Array<{ idtype?: string; value?: string }>;
  fulljournalname?: string;
  source?: string;
}

export function parsePubmedSummary(input: unknown): WorkImport[] {
  let obj: unknown = input;
  if (typeof input === "string") {
    try {
      obj = JSON.parse(input);
    } catch {
      return [];
    }
  }
  const result = (obj as { result?: Record<string, unknown> } | null)?.result;
  if (!result || typeof result !== "object") return [];
  const uids = Array.isArray((result as { uids?: unknown }).uids)
    ? ((result as { uids: unknown[] }).uids as unknown[]).map(String)
    : [];

  const out: WorkImport[] = [];
  for (const uid of uids) {
    const doc = (result as Record<string, unknown>)[uid] as PubmedDoc | undefined;
    if (!doc || typeof doc !== "object") continue;
    const title = typeof doc.title === "string" ? clean(doc.title) : "";
    if (!title) continue;
    const authors = Array.isArray(doc.authors)
      ? doc.authors.map((a) => (typeof a?.name === "string" ? clean(a.name) : "")).filter((n) => n.length > 0)
      : [];
    const doiEntry = Array.isArray(doc.articleids)
      ? doc.articleids.find((a) => a?.idtype === "doi" && typeof a.value === "string")
      : undefined;
    const venue = typeof doc.fulljournalname === "string" ? doc.fulljournalname : typeof doc.source === "string" ? doc.source : null;
    out.push({
      source: "pubmed",
      externalId: `pubmed:${uid}`,
      kind: "journal-article",
      title,
      authorsFreeText: authors,
      year: yearFrom(doc.pubdate),
      doi: doiEntry?.value ?? null,
      url: `https://pubmed.ncbi.nlm.nih.gov/${uid}/`,
      venue: venue && venue.length > 0 ? venue : null,
    });
  }
  return out;
}
