import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

async function ctx(sub = "dedup-review-branches") {
  const { app, pool, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub });
  const headers = auth(jwt);
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });
  const patch = (url: string, payload?: unknown) => app.inject({ method: "PATCH", url, headers, payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers });
  const problem = (await post("/problems", { title: "Dedup review branch problem", domain: "d", target: "t" })).json();
  const claim = async (statement: string) =>
    (
      await post("/claims", {
        problemId: problem.id,
        agentId: "agent-1",
        statement,
        domainContext: "dc",
        kind: "empirical",
        falsifier: "a concrete counterexample would refute this",
      })
    ).json();
  const insertReview = async (fields: Record<string, unknown>) => {
    const row = {
      id: fields.id ?? `review-${Math.random().toString(16).slice(2)}`,
      source_table: fields.sourceTable ?? "claims",
      source_id: fields.sourceId ?? "source",
      target_id: fields.targetId ?? null,
      match_type: fields.matchType ?? "entity_equivalence",
      confidence: fields.confidence ?? "0.90",
      checked_at: fields.checkedAt ?? new Date().toISOString(),
      checked_by_method: fields.checkedByMethod ?? "test",
      shacl_violation: fields.shaclViolation ?? false,
      violation_message: fields.violationMessage ?? null,
      human_review_required: fields.humanReviewRequired ?? true,
      metadata: JSON.stringify(fields.metadata ?? {}),
      review_outcome: fields.reviewOutcome ?? null,
      reviewed_by_agent_id: fields.reviewedByAgentId ?? null,
      reviewed_at: fields.reviewedAt ?? null,
      review_note: fields.reviewNote ?? null,
    };
    await pool.query(
      `INSERT INTO deduplication_results
       (id, source_table, source_id, target_id, match_type, confidence, checked_at, checked_by_method,
        shacl_violation, violation_message, human_review_required, metadata, review_outcome,
        reviewed_by_agent_id, reviewed_at, review_note)
       VALUES
       ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14,$15,$16)`,
      [
        row.id,
        row.source_table,
        row.source_id,
        row.target_id,
        row.match_type,
        row.confidence,
        row.checked_at,
        row.checked_by_method,
        row.shacl_violation,
        row.violation_message,
        row.human_review_required,
        row.metadata,
        row.review_outcome,
        row.reviewed_by_agent_id,
        row.reviewed_at,
        row.review_note,
      ],
    );
    return row.id as string;
  };
  return { pool, post, patch, get, problem, claim, insertReview };
}

beforeEach(() => __resetRateLimit());

describe("dedup review edge branches", () => {
  it("paginates the pending queue with a next cursor", async () => {
    const { get, insertReview } = await ctx("dedup-list-cursor");
    await insertReview({ id: "cursor-a", sourceId: "source-a", targetId: "target-a", checkedAt: "2026-01-01T00:00:01.000Z" });
    await insertReview({ id: "cursor-b", sourceId: "source-b", targetId: "target-b", checkedAt: "2026-01-01T00:00:02.000Z" });

    const res = await get("/dedup-reviews?limit=1&offset=-10");
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().items).toHaveLength(1);
    expect(res.json().nextCursor).toBe("1");
  });

  it("rejects unflagged reviews and merge reviews without a target", async () => {
    const { post, claim, insertReview } = await ctx("dedup-invalid-review-state");
    const source = await claim("Source claim.");
    const unflagged = await insertReview({
      id: "unflagged-review",
      sourceId: source.id,
      targetId: "target",
      humanReviewRequired: false,
    });
    const unflaggedRes = await post(`/dedup-reviews/${unflagged}/resolve`, {
      outcome: "kept_distinct",
      reviewedByAgentId: "agent-1",
    });
    expect(unflaggedRes.statusCode, unflaggedRes.body).toBe(422);

    const noTarget = await insertReview({ id: "no-target-review", sourceId: source.id, targetId: null });
    const noTargetRes = await post(`/dedup-reviews/${noTarget}/resolve`, {
      outcome: "merged",
      reviewedByAgentId: "agent-1",
    });
    expect(noTargetRes.statusCode, noTargetRes.body).toBe(422);
  });

  it("reports a missing source claim during merge resolution", async () => {
    const { post, claim, insertReview } = await ctx("dedup-missing-source");
    const target = await claim("Target claim.");
    const reviewId = await insertReview({ id: "missing-source-review", sourceId: "missing-source", targetId: target.id });
    const res = await post(`/dedup-reviews/${reviewId}/resolve`, {
      outcome: "merged",
      reviewedByAgentId: "agent-1",
    });
    expect(res.statusCode, res.body).toBe(404);
    expect(res.json().title).toBe("not_found");
  });

  it("does not append a second claim audit entry when the source is already superseded", async () => {
    const { pool, post, patch, get, claim, insertReview } = await ctx("dedup-already-superseded");
    const target = await claim("Target stable claim.");
    const source = await claim("Already superseded claim.");
    const superseded = await patch(`/claims/${source.id}`, {
      lifecycleStatus: "superseded",
      supersededBy: target.id,
      changedByAgentId: "agent-1",
    });
    expect(superseded.statusCode, superseded.body).toBe(200);
    const before = Number((await pool.query("SELECT count(*) AS n FROM claim_audit_log WHERE claim_id = $1", [source.id])).rows[0].n);

    const reviewId = await insertReview({ id: "already-superseded-review", sourceId: source.id, targetId: target.id });
    const res = await post(`/dedup-reviews/${reviewId}/resolve`, {
      outcome: "merged",
      reviewedByAgentId: "agent-1",
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().reviewOutcome).toBe("merged");
    const after = Number((await pool.query("SELECT count(*) AS n FROM claim_audit_log WHERE claim_id = $1", [source.id])).rows[0].n);
    expect(after).toBe(before);
    expect((await get(`/claims/${source.id}`)).json().lifecycleStatus).toBe("superseded");
  });
});
