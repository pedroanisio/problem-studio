// READ PATH on real data + round-trip. Ingest the relativity academic-paper
// instance into frame_core rows, assert the lossy boundaries are reported (not
// silent), then compose the result back and confirm it re-validates.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";

import { ingestAcademicPaper } from "../../../src/application/papers/ingest.js";
import { composeAcademicPaper } from "../../../src/application/papers/compose.js";
import { validateAcademicPaper } from "../../../scripts/validate-academic-paper.js";

const doc = JSON.parse(
  readFileSync(path.resolve(process.cwd(), "static/fixture/relativity-instance.json"), "utf8"),
);

describe("ingestAcademicPaper (read path) — relativity fixture", () => {
  const { bundle, skipped } = ingestAcademicPaper(doc, { now: "2026-01-01T00:00:00.000Z" });

  it("maps the paper to a problem and preserves claims/works", () => {
    expect(bundle.problem.id).toBe("paper-relativity-1920");
    expect(bundle.problem.domain).toBe("special relativity"); // first keyword
    expect(bundle.claims!.length).toBe(14);
    expect(bundle.works!.length).toBe(15);
    // enum vocabularies are shared → kinds/lifecycle pass through unchanged
    const aether = bundle.claims!.find((c) => c.id === "claim-aether-required")!;
    expect(aether.lifecycleStatus).toBe("superseded");
    expect(aether.supersededBy).toBe("claim-postulate-light");
  });

  it("synthesizes frame_core-required fields and reports it", () => {
    const c = bundle.claims!.find((c) => c.id === "claim-postulate-general")!; // fixture omits confidence
    expect(c.agentId).toBe("agent-ingest");
    expect(c.domainContext).toBe("special relativity");
    expect(c.confidenceLevel).toBe("speculative"); // defaulted
    expect(skipped.some((s) => s.includes("claim-postulate-general") && s.includes("confidence"))).toBe(true);
  });

  it("skips rows frame_core cannot represent (work-less evidence, claim-less citations)", () => {
    // fixture has 8 evidence; 3 are work-less → 5 survive
    expect(bundle.evidence!.length).toBe(5);
    expect(skipped.some((s) => s.includes("evidence-lorentz-derivation") && s.includes("no work"))).toBe(true);
    // citations citing only a section/finding are dropped
    expect(bundle.citations!.every((c) => c.citingClaimId)).toBe(true);
    expect(skipped.some((s) => s.includes("citation-background-maxwell"))).toBe(true);
  });

  it("round-trips: ingest → compose → re-validates", () => {
    const { doc: recomposed } = composeAcademicPaper(bundle, { defaultYear: 1920, language: "en" });
    const report = validateAcademicPaper(recomposed);
    expect(report.issues).toEqual([]);
    expect(report.ok).toBe(true);
  });
});
