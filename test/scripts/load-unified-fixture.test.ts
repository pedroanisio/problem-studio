import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { ENTITIES } from "../../src/application/crud/entities.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

const fixturePath = "static/fixture/frame-book-ramsey-4n-2_unified.v3.json";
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
const sectionResources: Record<(typeof gapSections)[number], string> = {
  statusCorrections: "status-corrections",
  directionFrontier: "directions",
  proposedDirectionFrontier: "directions",
  resumption: "resumptions",
  attackPlan: "attack-plans",
  reviewPatch: "review-patches",
  toolingUpdate: "tooling-updates",
  supersededEntities: "archived-records",
};
const evidenceGatedClaimStatuses = new Set(["VRF", "DRV", "RFT"]);
const safeCreateClaimStatus = "CNJ";
const judgmentVerdicts = new Set(["V:IMP", "V:ENC", "V:OPN"]);

afterEach(() => __resetRateLimit());

interface LoadPlanEntry {
  resource: string;
  shape: "single" | "list";
}

function loaderPlan(): Map<string, LoadPlanEntry> {
  const source = readFileSync("scripts/load_unified_fixture.py", "utf8");
  const plan = new Map<string, LoadPlanEntry>();
  for (const match of source.matchAll(/\("([^"]+)",\s*"([^"]+)",\s*"(single|list)"\)/g)) {
    plan.set(match[1], { resource: match[2], shape: match[3] as "single" | "list" });
  }
  return plan;
}

function schemaKeys(schema: { shape?: unknown; _def?: Record<string, unknown> }): Set<string> {
  let current: any = schema;
  for (let depth = 0; depth < 5; depth += 1) {
    const shape = current.shape ?? current._def?.shape;
    if (shape) return new Set(Object.keys(typeof shape === "function" ? shape() : shape));
    current = current._def?.schema ?? current._def?.innerType;
    if (!current) break;
  }
  throw new Error("Cannot derive Zod object keys for create schema");
}

function fixtureRows(fixture: Record<string, unknown>, key: string, shape: "single" | "list"): Record<string, unknown>[] {
  const value = fixture[key];
  const rows = shape === "single" ? [value] : Array.isArray(value) ? value : [];
  return rows.filter((row): row is Record<string, unknown> => !!row && typeof row === "object" && !Array.isArray(row));
}

function fixtureProblemId(fixture: Record<string, unknown>): string {
  const problem = fixture.problem;
  if (!problem || typeof problem !== "object" || Array.isArray(problem) || typeof problem.id !== "string") {
    throw new Error("Fixture problem.id is required to shape loader rows");
  }
  return problem.id;
}

function supersessionMarker(fixture: Record<string, unknown>): Record<string, string> | null {
  const merge = fixture._merge;
  const problem = fixture.problem;
  if (!merge || typeof merge !== "object" || Array.isArray(merge)) return null;
  const at = typeof merge.unifiedAt === "string" ? merge.unifiedAt :
    problem && typeof problem === "object" && !Array.isArray(problem) && typeof problem.updatedAt === "string" ? problem.updatedAt :
    null;
  if (!at) return null;
  return {
    at,
    reason: typeof merge.policy === "string" ? merge.policy : "superseded during unified merge (union-by-id)",
  };
}

function markSuperseded(key: string, row: Record<string, unknown>, fixture: Record<string, unknown>): Record<string, unknown> {
  const marker = supersessionMarker(fixture);
  if (key !== "supersededProposedTrials" || marker === null) return row;
  return {
    ...row,
    supersededAt: row.supersededAt ?? marker.at,
    supersedeReason: row.supersedeReason ?? marker.reason,
  };
}

function prepareFixtureRow(key: string, row: Record<string, unknown>, fixture: Record<string, unknown>): Record<string, unknown> {
  const out = { ...markSuperseded(key, row, fixture) };
  // ADR-0014 migration path: pre-5.0.0 fixtures predate the falsifier flip.
  // The loader supplies a MARKED placeholder — flagged for restatement, and a
  // standing vacuity-contest target, never silent.
  if (key === "claims" && out.falsifier == null) {
    out.falsifier = "pre-5.0.0 fixture row: falsifier not yet stated (ADR-0014 migration; restate before contest)";
  }
  if (key === "problem" && typeof out.problemVerdict === "string" && judgmentVerdicts.has(out.problemVerdict)) {
    delete out.problemVerdict;
  }
  if (key === "agents") {
    if (out.type == null && out.kind != null) {
      out.type = String(out.kind) === "ai" ? "ai_model" : out.kind;
    }
    out.firstSeen ??= out.createdAt;
    out.lastSeen ??= out.updatedAt ?? out.createdAt;
  } else if (key === "directionFrontier") {
    out.problemId ??= fixtureProblemId(fixture);
    out.proposed ??= false;
  } else if (key === "proposedDirectionFrontier" || key === "nextDirectionFrontier") {
    out.problemId ??= fixtureProblemId(fixture);
    out.proposed = true;
  } else if (key === "attackPlan") {
    out.problemId ??= fixtureProblemId(fixture);
  } else if (key === "supersededEntities") {
    const record = out.record;
    if (!record || typeof record !== "object" || Array.isArray(record) || typeof record.problemId !== "string") {
      throw new Error("superseded entity record is missing record.problemId");
    }
    out.problemId = record.problemId;
    out.originalId ??= record.id;
  }
  return out;
}

function projectToCreateSchema(row: Record<string, unknown>, allowed: Set<string>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(row).filter(([key]) => allowed.has(key)));
}

async function postOk(app: any, jwt: string, resource: string, payload: Record<string, unknown>) {
  const res = await app.inject({
    method: "POST",
    url: `/${resource}`,
    headers: { authorization: "Bearer " + jwt, "x-tenant": "tenant-A" },
    payload,
  });
  expect(res.statusCode, `${resource}: ${res.body}`).toBe(201);
  return res.json() as Record<string, unknown>;
}

describe("unified fixture loader plan", () => {
  it("maps every persistent unified-fixture section and skips only by-design envelopes", () => {
    const fixture = JSON.parse(readFileSync(fixturePath, "utf8")) as Record<string, unknown>;
    const plan = loaderPlan();

    expect(plan.get("statusCorrections")?.resource).toBe("status-corrections");
    expect(plan.get("directionFrontier")?.resource).toBe("directions");
    expect(plan.get("proposedDirectionFrontier")?.resource).toBe("directions");
    expect(plan.get("resumption")?.resource).toBe("resumptions");
    expect(plan.get("attackPlan")?.resource).toBe("attack-plans");
    expect(plan.get("reviewPatch")?.resource).toBe("review-patches");
    expect(plan.get("toolingUpdate")?.resource).toBe("tooling-updates");
    expect(plan.get("supersededEntities")?.resource).toBe("archived-records");

    expect((fixture.statusCorrections as unknown[]).length).toBe(17);
    expect((fixture.directionFrontier as unknown[]).length).toBe(13);
    expect((fixture.proposedDirectionFrontier as unknown[]).length).toBe(19);
    expect(fixture.resumption).toBeTruthy();
    expect(fixture.attackPlan).toBeTruthy();
    expect(fixture.reviewPatch).toBeTruthy();
    expect(fixture.toolingUpdate).toBeTruthy();
    expect((fixture.supersededEntities as unknown[]).length).toBe(3);

    const skipped = Object.keys(fixture).filter((key) => !plan.has(key));
    expect(skipped).toEqual(["_confidence", "_merge", "_ingest"]);
  });

  it("mints a passing verification before every VRF upgrade (verification-record law)", () => {
    // The API rejects a VRF claim without a passing Verification row
    // (SURFACE_GAP_AUDIT §4.3), so the loader's defer-then-upgrade path must
    // POST /verifications before the upgrade PATCH — asserted against the
    // loader source the same way loaderPlan() is.
    const source = readFileSync("scripts/load_unified_fixture.py", "utf8");
    const upgrade = source.slice(source.indexOf("def upgrade_claims"));
    const verificationPost = upgrade.indexOf('"/verifications"');
    const upgradePatch = upgrade.indexOf('self.client.patch(f"/claims/');
    expect(verificationPost).toBeGreaterThan(-1);
    expect(upgradePatch).toBeGreaterThan(verificationPost);
    expect(upgrade).toContain('"result": True');
    expect(upgrade).toContain('"verifiedByAgentId": agent');
  });

  it("schema-validates every loader-planned fixture row after loader shaping", () => {
    const fixture = JSON.parse(readFileSync(fixturePath, "utf8")) as Record<string, unknown>;
    const plan = loaderPlan();
    const entitiesByResource = new Map(ENTITIES.map((entity) => [entity.resource, entity]));
    const failures: string[] = [];

    for (const [key, entry] of plan) {
      const rows = fixtureRows(fixture, key, entry.shape);
      if (rows.length === 0) continue;
      const entity = entitiesByResource.get(entry.resource);
      if (!entity) {
        failures.push(`${key}: no CRUD entity for /${entry.resource}`);
        continue;
      }
      const allowed = schemaKeys(entity.create as any);
      for (const [index, row] of rows.entries()) {
        try {
          const prepared = prepareFixtureRow(key, row, fixture);
          if (entry.resource === "claims" && typeof prepared.qualityStatus === "string" && evidenceGatedClaimStatuses.has(prepared.qualityStatus)) {
            prepared.qualityStatus = safeCreateClaimStatus;
          }
          const body = projectToCreateSchema(prepared, allowed);
          const result = entity.create.safeParse(body);
          if (!result.success) {
            failures.push(`${key}[${index}] -> /${entry.resource}: ${result.error.issues.map((issue) => `${issue.path.join(".") || "<root>"} ${issue.message}`).join("; ")}`);
          }
        } catch (error) {
          failures.push(`${key}[${index}] -> /${entry.resource}: ${(error as Error).message}`);
        }
      }
    }

    expect(failures).toEqual([]);
  });

  it("accepts representative rows for every newly covered fixture section through the live API", async () => {
    process.env.PII_ENCRYPTION_KEY_BASE64 = Buffer.alloc(32, 3).toString("base64");
    process.env.LOG_LEVEL = "silent";
    __resetRateLimit();
    const { app, signTestJwt } = await getRouteHarness();
    const jwt = await signTestJwt({
      tenant_id: "test-tenant_id",
      role: "researcher",
      roles: ["researcher", "admin"],
      sub: "fixture-loader-api-proof",
    });

    const problem = await postOk(app, jwt, "problems", { title: "Fixture gap proof", domain: "math", target: "proof" });
    const agent = await postOk(app, jwt, "agents", { type: "human", name: "Fixture Agent" });
    const problemId = problem.id as string;
    const agentId = agent.id as string;

    const imported = new Set<string>();
    await postOk(app, jwt, sectionResources.statusCorrections, {
      problemId,
      statement: "status correction statement",
      oldStatus: { before: "unknown" },
      newStatus: { after: "corrected" },
    });
    imported.add("statusCorrections");

    await postOk(app, jwt, sectionResources.directionFrontier, {
      problemId,
      directionId: "dir-live",
      status: "FR:PRM",
      label: "Live direction",
      basis: ["fixture"],
    });
    imported.add("directionFrontier");

    await postOk(app, jwt, sectionResources.proposedDirectionFrontier, {
      problemId,
      directionId: "dir-proposed",
      status: "FR:UNT",
      label: "Proposed direction",
      proposed: true,
      basis: ["fixture"],
    });
    imported.add("proposedDirectionFrontier");

    await postOk(app, jwt, sectionResources.resumption, {
      problemId,
      promising: ["dir-live"],
      untried: ["dir-proposed"],
      nextAction: "try the proposed direction",
    });
    imported.add("resumption");

    await postOk(app, jwt, sectionResources.attackPlan, {
      problemId,
      status: "planned",
      goal: "attack the frontier",
      basis: { directionId: "dir-live" },
      plannedGates: [{ gate: "review" }],
    });
    imported.add("attackPlan");

    await postOk(app, jwt, sectionResources.reviewPatch, {
      problemId,
      status: "applied",
      keepProblemVerdict: "V:UNA",
      note: "review patch accepted",
    });
    imported.add("reviewPatch");

    await postOk(app, jwt, sectionResources.toolingUpdate, {
      problemId,
      status: "added",
      keepProblemVerdict: "V:UNA",
      addedByAgentId: agentId,
      artifact: "tool://fixture-gap-proof",
      producedEvidence: ["E:CMP"],
    });
    imported.add("toolingUpdate");

    await postOk(app, jwt, sectionResources.supersededEntities, {
      problemId,
      fromCollection: "proposedTrials",
      originalId: "legacy-proposal",
      reason: "superseded during fixture merge",
      supersededAt: "2026-01-01T00:00:00.000Z",
      record: { id: "legacy-proposal", problemId },
    });
    imported.add("supersededEntities");

    for (const section of gapSections) {
      expect(imported.has(section), `${section} should import at least one row`).toBe(true);
    }
  }, 40000);
});
