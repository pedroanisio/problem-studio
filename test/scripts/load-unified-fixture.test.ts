import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

const fixturePath = "static/fixture/frame-book-ramsey-4n-2_unified.json";
const gapSections = [
  "statusCorrections",
  "directionFrontier",
  "proposedDirectionFrontier",
  "resumption",
  "attackPlan",
  "reviewPatch",
  "toolingUpdate",
  "supersededEntities",
] as const;

afterEach(() => __resetRateLimit());

function writeGapFixtureSlice(): { path: string; cleanup: () => void } {
  const fullFixture = JSON.parse(readFileSync(fixturePath, "utf8")) as Record<string, unknown>;
  const claims = (Array.isArray(fullFixture.claims) ? fullFixture.claims : []) as Array<Record<string, unknown>>;
  const evidence = (Array.isArray(fullFixture.evidence) ? fullFixture.evidence : []) as Array<Record<string, unknown>>;
  const vrfEvidence = new Set(["E:PRF", "E:CMP", "E:ENM", "E:REF"]);
  const claimIds = new Set(claims.map((claim) => claim.id).filter((id): id is string => typeof id === "string"));
  const strongEvidenceClaimIds = new Set(
    evidence
      .filter((row) => typeof row.claimId === "string" && claimIds.has(row.claimId) && vrfEvidence.has(String(row.evidenceType)))
      .map((row) => row.claimId as string),
  );
  const sliceClaims = claims.filter((claim) => {
    if (claim.qualityStatus !== "VRF") return true;
    return typeof claim.id === "string" && strongEvidenceClaimIds.has(claim.id);
  });
  const sliceClaimIds = new Set(sliceClaims.map((claim) => claim.id).filter((id): id is string => typeof id === "string"));
  const sliceEvidence = evidence.filter((row) => typeof row.claimId === "string" && sliceClaimIds.has(row.claimId));
  const tmp = mkdtempSync(join(tmpdir(), "frame-gap-fixture-"));
  const path = join(tmp, "gap-fixture.json");
  writeFileSync(
    path,
    JSON.stringify(
      {
        problem: fullFixture.problem,
        agents: fullFixture.agents,
        // works + evidence back the problem's V:OPN verdict (EPCL RULE V-7): the
        // bibliography is cited via evidence.workId, so the deferred verdict
        // upgrade is satisfiable in this slice.
        works: fullFixture.works,
        claims: sliceClaims,
        evidence: sliceEvidence,
        statusCorrections: fullFixture.statusCorrections,
        directionFrontier: fullFixture.directionFrontier,
        proposedDirectionFrontier: fullFixture.proposedDirectionFrontier,
        resumption: fullFixture.resumption,
        attackPlan: fullFixture.attackPlan,
        reviewPatch: fullFixture.reviewPatch,
        toolingUpdate: fullFixture.toolingUpdate,
        supersededEntities: fullFixture.supersededEntities,
      },
      null,
      2,
    ),
  );
  return { path, cleanup: () => rmSync(tmp, { recursive: true, force: true }) };
}

async function runLoader(args: string[], timeoutMs = 30000): Promise<string> {
  return await new Promise((resolve, reject) => {
    const child = spawn("python3", ["-u", "scripts/load_unified_fixture.py", ...args], {
      cwd: process.cwd(),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`loader timed out after ${timeoutMs}ms\nstdout:\n${stdout}\nstderr:\n${stderr}`));
    }, timeoutMs);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(stdout);
      else reject(new Error(`loader exited ${code}\nstdout:\n${stdout}\nstderr:\n${stderr}`));
    });
  });
}

describe("unified fixture loader plan", () => {
  it("loads every persistent unified-fixture section and skips only by-design envelopes in dry-run", () => {
    const stdout = execFileSync(
      "python3",
      [
        "scripts/load_unified_fixture.py",
        "--dry-run",
        "--fixture",
        fixturePath,
      ],
      { cwd: process.cwd(), encoding: "utf8" },
    );

    expect(stdout).toContain("== statusCorrections -> /status-corrections  (8 row(s))");
    expect(stdout).toContain("== directionFrontier -> /directions  (13 row(s))");
    expect(stdout).toContain("== proposedDirectionFrontier -> /directions  (15 row(s))");
    expect(stdout).toContain("== resumption -> /resumptions  (1 row(s))");
    expect(stdout).toContain("== attackPlan -> /attack-plans  (1 row(s))");
    expect(stdout).toContain("== reviewPatch -> /review-patches  (1 row(s))");
    expect(stdout).toContain("== toolingUpdate -> /tooling-updates  (1 row(s))");
    expect(stdout).toContain("== supersededEntities -> /archived-records  (3 row(s))");

    const skipped = stdout
      .split("\n")
      .filter((line) => line.startsWith("  - "))
      .map((line) => line.replace(/^  - ([^ ]+).*/, "$1"));
    expect(skipped).toEqual(["_confidence", "_merge", "_ingest"]);
  });

  it("imports non-zero rows for every newly covered section through the live API", async () => {
    process.env.AUTH_ACCESS_TOKEN_SECRET = "fixture-loader-test-secret";
    process.env.LOG_LEVEL = "silent";
    __resetRateLimit();
    const fixtureSlice = writeGapFixtureSlice();
    const { app } = await getRouteHarness();
    await app.listen({ host: "127.0.0.1", port: 0 });
    try {
      const address = app.server.address() as AddressInfo;
      const stdout = await runLoader(
        [
          "--base-url",
          `http://127.0.0.1:${address.port}`,
          "--secret",
          "fixture-loader-test-secret",
          "--fixture",
          fixtureSlice.path,
        ],
        30000,
      );

      for (const section of gapSections) {
        const sectionBlock = stdout.match(new RegExp(`== ${section} -> [\\s\\S]*?(?=\\n== |\\n={60})`));
        expect(sectionBlock?.[0], `missing loader output for ${section}`).toBeTruthy();
        const importedRows = sectionBlock?.[0].split("\n").filter((line) => line.startsWith("  ok   /")).length ?? 0;
        expect(importedRows, `${section} should import at least one row`).toBeGreaterThan(0);
      }
      expect(stdout).toContain("Failed: 0");
      // Round-trip proof for the restored EPCL entailment gate: the problem's
      // judgment verdict (V:OPN) is deferred past the problem create — when no
      // references exist yet — and PATCHed up only after its bibliography/evidence
      // loads, so the verdict survives without ever being asserted unbacked.
      expect(stdout).toContain("== problem verdict upgrade -> V:OPN");
      expect(stdout).toMatch(/ok {3}\/problems\/[\w-]+ -> V:OPN/);
    } finally {
      await app.close();
      fixtureSlice.cleanup();
    }
  }, 40000);
});
