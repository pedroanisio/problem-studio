// TDD (red) — A7: nothing stops a law from being half-wired.
//
// A1 made the laws data. A2 gave them counters, A4 detectors, A3 an audit path.
// Nothing checks that a law has all four. A gate added tomorrow with no
// detector is invisible to reconciliation; one with no metric is invisible to
// `/metrics`; one that mutates state outside A3's helper is invisible to the
// audit log. Each of those is a silent hole of exactly the kind this plan
// exists to remove, and each is trivially avoidable by a build-time check.
//
// **The exclusion list is as much the deliverable as the check.** A law without
// a detector is fine — nine of them are — but it must be DECLARED with a reason,
// not merely absent. A silent gap and a declared one are different artifacts:
// the first is a bug nobody has noticed, the second is a decision somebody made.
//
// And the guard must be provable. A static check that cannot fail is the
// characteristic failure mode of static checks: it passes forever, including
// through the regression it was written to catch. So the parity rules are a PURE
// FUNCTION over a registry, and this suite runs them against deliberately broken
// registries to prove each rule bites.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { LAW_IDS, LAW_REGISTRY, type Law } from "../../src/domain/laws.js";
import {
  AUDIT_EXEMPT_MUTATORS,
  UNDETECTED_LAWS,
  auditParityViolations,
  lawParityViolations,
} from "../../src/domain/law-parity.js";

function sourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) sourceFiles(full, acc);
    else if (full.endsWith(".ts")) acc.push(full);
  }
  return acc;
}

const SRC = sourceFiles("src");
const allSource = SRC.map((f) => readFileSync(f, "utf8")).join("\n");

/** A registry entry that satisfies every rule, so a test can break exactly one. */
const SOUND: Law = {
  title: "A sound law",
  source: "test",
  rules: ["claim-evidence-law"],
  enforcedBy: "enforceClaimEvidenceLaw",
  detector: "deriveConformance (test)",
  backstop: null,
  metric: "sound_law",
};

describe("A7 — the three-way parity guard", () => {
  describe("the real registry", () => {
    it("passes every parity rule", () => {
      // The headline. If this fails, a law is half-wired.
      expect(lawParityViolations(LAW_REGISTRY, UNDETECTED_LAWS)).toEqual([]);
    });

    it("names a gate that EXISTS in the source for every law", () => {
      // `enforcedBy` is prose today and nothing checks it resolves. A law
      // pointing at a renamed or deleted function reads as enforced and is not.
      for (const id of LAW_IDS) {
        const identifiers = LAW_REGISTRY[id].enforcedBy
          .split(/[,\s]+/)
          .map((t) => t.replace(/[()]/g, ""))
          .filter((t) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(t) && t !== "lifecycleAudit");
        expect(identifiers.length, `${id}.enforcedBy names no identifier`).toBeGreaterThan(0);
        for (const fn of identifiers) {
          expect(allSource, `${id}.enforcedBy names '${fn}', absent from src/`).toContain(fn);
        }
      }
    });

    it("declares every undetected law with a REASON, not merely by omission", () => {
      const undetected = LAW_IDS.filter((id) => LAW_REGISTRY[id].detector === null);
      expect([...undetected].sort()).toEqual(Object.keys(UNDETECTED_LAWS).sort());
      for (const [id, reason] of Object.entries(UNDETECTED_LAWS)) {
        expect(reason.length, `${id}'s exclusion needs a real rationale`).toBeGreaterThan(60);
      }
    });

    it("declares no exclusion for a law that HAS a detector", () => {
      // The reverse direction. A stale exclusion is a claim about the system
      // that stopped being true, and it would mask the next real gap.
      for (const id of Object.keys(UNDETECTED_LAWS)) {
        expect(
          LAW_REGISTRY[id as keyof typeof LAW_REGISTRY].detector,
          `${id} has a detector but is still listed as undetected`,
        ).toBeNull();
      }
    });
  });

  describe("the guard can fail — proved against broken registries", () => {
    it("catches a law with no gate", () => {
      const broken = { L: { ...SOUND, enforcedBy: "" } };
      const violations = lawParityViolations(broken as never, {});
      expect(violations.some((v) => v.includes("gate"))).toBe(true);
    });

    it("catches a law with no metric", () => {
      const broken = { L: { ...SOUND, metric: "" } };
      expect(lawParityViolations(broken as never, {}).some((v) => v.includes("metric"))).toBe(true);
    });

    it("catches a metric label that is unsafe as a Prometheus value", () => {
      const broken = { L: { ...SOUND, metric: "Not A Label" } };
      expect(lawParityViolations(broken as never, {}).some((v) => v.includes("metric"))).toBe(true);
    });

    it("catches two laws sharing one metric label", () => {
      const broken = { A: { ...SOUND }, B: { ...SOUND } };
      expect(lawParityViolations(broken as never, {}).some((v) => v.includes("unique"))).toBe(true);
    });

    it("catches a law with NO detector and NO declared exclusion", () => {
      // The rule the whole step exists for: silence is not a decision.
      const broken = { L: { ...SOUND, detector: null } };
      const violations = lawParityViolations(broken as never, {});
      expect(violations.some((v) => v.includes("detector"))).toBe(true);
    });

    it("ACCEPTS a law with no detector when the exclusion is declared", () => {
      const broken = { L: { ...SOUND, detector: null } };
      expect(lawParityViolations(broken as never, { L: "x".repeat(80) })).toEqual([]);
    });

    it("catches an exclusion with a token rationale", () => {
      // "not yet" is not a reason. An exclusion nobody had to justify is an
      // exclusion nobody thought about.
      const broken = { L: { ...SOUND, detector: null } };
      expect(lawParityViolations(broken as never, { L: "not yet" }).length).toBeGreaterThan(0);
    });

    it("catches a STALE exclusion for a law that now has a detector", () => {
      expect(
        lawParityViolations({ L: SOUND } as never, { L: "x".repeat(80) }).some((v) =>
          v.includes("stale"),
        ),
      ).toBe(true);
    });

    it("catches a law declaring no rules", () => {
      const broken = { L: { ...SOUND, rules: [] } };
      expect(lawParityViolations(broken as never, {}).some((v) => v.includes("rule"))).toBe(true);
    });

    it("passes a registry that satisfies every rule", () => {
      // The negative control. A guard that reports violations on a sound
      // registry would be as useless as one that never reports any.
      expect(lawParityViolations({ L: SOUND } as never, {})).toEqual([]);
    });
  });
});

describe("A7 — audit parity: no epistemic mutation outside the helper", () => {
  it("every file that mutates a claim's epistemic state routes through the audit helper", () => {
    // A3 closed this hole for the sweep's demotions. Nothing stops the next one
    // from being reopened by a new route that writes `quarantined` or
    // `qualityStatus` directly — which is how the sweep's own hole survived
    // eight major versions.
    expect(auditParityViolations(SRC.map((f) => ({ path: f, text: readFileSync(f, "utf8") })))).toEqual(
      [],
    );
  });

  it("declares every exemption with a reason", () => {
    for (const [path, reason] of Object.entries(AUDIT_EXEMPT_MUTATORS)) {
      expect(reason.length, `${path}'s exemption needs a real rationale`).toBeGreaterThan(60);
    }
  });

  it("names a file that exists, in the tree the guard actually scans", () => {
    // Coupling #12 of the drift-risk map: these keys are PATHS, mirrored by hand
    // against the filesystem. A renamed or moved module leaves an exemption
    // pointing at nothing — and an exemption that matches no scanned file is
    // inert, so it protects nothing and reports nothing. Previously this
    // surfaced, if at all, as an unexplained ENOENT from `readFileSync` two
    // assertions further down.
    const scanned = new Set(SRC.map((f) => f.replaceAll("\\", "/")));
    for (const path of Object.keys(AUDIT_EXEMPT_MUTATORS)) {
      expect(existsSync(path), `${path} is exempted but no such file exists`).toBe(true);
      expect(
        scanned.has(path),
        `${path} is exempted but is not in the source set this guard scans, so the exemption covers nothing`,
      ).toBe(true);
    }
  });

  it("declares no exemption for a file the rule would not flag anyway", () => {
    // A stale exemption would silently license the next mutation added to that
    // file. Checked by REMOVING the exemption and requiring the rule to bite:
    // "mentions an epistemic column somewhere" is a weaker question than "would
    // be reported without this entry", and only the second is what an exemption
    // claims.
    for (const path of Object.keys(AUDIT_EXEMPT_MUTATORS)) {
      const text = readFileSync(path, "utf8");
      const withoutExemption = auditParityViolations([{ path: `${path}.unexempted`, text }]);
      expect(
        withoutExemption.length,
        `${path} is exempted but the audit-parity rule would not flag it — the exemption is inert`,
      ).toBeGreaterThan(0);
    }
  });

  describe("the audit guard can fail", () => {
    it("catches a file that writes qualityStatus without the helper", () => {
      const violations = auditParityViolations([
        { path: "src/fake/rogue.ts", text: 'db.update(claims).set({ qualityStatus: "OPN" })' },
      ]);
      expect(violations.length).toBeGreaterThan(0);
      expect(violations[0]).toContain("rogue.ts");
    });

    it("catches a file that writes quarantined without the helper", () => {
      // Quarantine IS epistemic state: ADR-0014 makes a quarantined claim
      // unusable as a premise. Setting it silently is the same hole as an
      // unaudited demotion.
      const violations = auditParityViolations([
        { path: "src/fake/rogue.ts", text: "db.update(claims).set({ quarantined: true })" },
      ]);
      expect(violations.length).toBeGreaterThan(0);
    });

    it("accepts a file that writes it AND calls the helper", () => {
      expect(
        auditParityViolations([
          {
            path: "src/fake/ok.ts",
            text: 'db.update(claims).set({ qualityStatus: "OPN" }); recordSystemClaimMutation({});',
          },
        ]),
      ).toEqual([]);
    });

    it("accepts a file that writes only bookkeeping flags", () => {
      // `dirty` is a review marker, not epistemic state — the sweep clears it
      // problem-wide every run and auditing that would drown the real events.
      expect(
        auditParityViolations([
          { path: "src/fake/flags.ts", text: "db.update(claims).set({ dirty: false })" },
        ]),
      ).toEqual([]);
    });
  });
});
