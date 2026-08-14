// Guard-of-the-guard: the RE-CRT alignment bridge (ADR-0007) stays generated,
// existence-checked, and honest about its one equivalence.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "..");
const ttl = () => readFileSync(join(ROOT, "static/refs/schemas/frame-recrt-align.ttl"), "utf8");

describe("frame-recrt alignment bridge", () => {
  it("is up to date (generator --check passes)", () => {
    const out = execFileSync("npx", ["tsx", "scripts/generate-frame-recrt-align.ts", "--check"], {
      cwd: ROOT,
      encoding: "utf8",
    });
    expect(out).toContain("up to date");
  });

  it("asserts exactly one owl:equivalentClass — the ADR-0004 receipt borrow", () => {
    const equivalences = ttl().match(/owl:equivalentClass/g) ?? [];
    expect(equivalences).toHaveLength(1);
    expect(ttl()).toContain("frame:TrialArtifact owl:equivalentClass recrt:EvidenceBundle");
  });

  it("every referenced recrt term exists in re-crt.ttl", () => {
    const recrtSource = readFileSync(join(ROOT, "static/refs/schemas/re-crt.ttl"), "utf8");
    const defined = new Set([...recrtSource.matchAll(/recrt:([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1]));
    const referenced = new Set(
      [...ttl().matchAll(/recrt:([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1]),
    );
    for (const term of referenced) {
      expect(defined.has(term), `recrt:${term} must exist in re-crt.ttl`).toBe(true);
    }
  });

  it("records the Phase 2 adoption: bypass taxonomy, defeat edge, and FR:RTY reinstatement", () => {
    expect(ttl()).toContain("frame:Obstruction_Bypass skos:closeMatch recrt:OT_bypass");
    expect(ttl()).toContain("frame:defeats skos:closeMatch recrt:bypassDefeatsBarrier");
    expect(ttl()).toContain("frame:FR_RTY skos:closeMatch recrt:BlockedButBypassed");
    expect(ttl()).toMatch(/UNIVERSAL, barrier-tethered reinstatement/);
  });
});
