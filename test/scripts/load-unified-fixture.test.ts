import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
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

afterEach(() => __resetRateLimit());

function loaderPlan(): Map<string, string> {
  const source = readFileSync("scripts/load_unified_fixture.py", "utf8");
  const plan = new Map<string, string>();
  for (const match of source.matchAll(/\("([^"]+)",\s*"([^"]+)",\s*"(single|list)"\)/g)) {
    plan.set(match[1], match[2]);
  }
  return plan;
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

    expect(plan.get("statusCorrections")).toBe("status-corrections");
    expect(plan.get("directionFrontier")).toBe("directions");
    expect(plan.get("proposedDirectionFrontier")).toBe("directions");
    expect(plan.get("resumption")).toBe("resumptions");
    expect(plan.get("attackPlan")).toBe("attack-plans");
    expect(plan.get("reviewPatch")).toBe("review-patches");
    expect(plan.get("toolingUpdate")).toBe("tooling-updates");
    expect(plan.get("supersededEntities")).toBe("archived-records");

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
