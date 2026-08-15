import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool, type PoolClient } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const tenantOwnedTables = [
  "problems",
  "session_assessments",
  "justification_sets",
  "leases",
  "conformance_findings",
  "agents",
  "works",
  "claims",
  "facts",
  "evidence",
  "citations",
  "quotations",
  "findings",
  "limitations",
  "claim_relationships",
  "clauses",
  "constructions",
  "obstructions",
  "reductions",
  "formal_models",
  "watch_conditions",
  "observations",
  "claim_corrections",
  "frame_sessions",
  "proposed_trials",
  "status_corrections",
  "directions",
  "resumptions",
  "attack_plans",
  "review_patches",
  "tooling_updates",
  "archived_records",
  "trials",
  "trial_artifacts",
  "gate_records",
  "structural_scans",
  "breakthrough_classifications",
  "entity_equivalences",
  "property_equivalences",
  "ontology_axioms",
  "canonical_triple_candidates",
  "reasoning_inferences",
  "studios",
  "questions",
  "sources",
  "problem_fragments",
  "sessions",
  "verifications",
  "disputes",
  "claim_resolutions",
  "claim_audit_log",
  "fact_relationships",
  "deduplication_results",
  "clause_status_updates",
] as const;

const realPostgresUrl = process.env.REAL_POSTGRES_DATABASE_URL;

type TenantOwnedTable = typeof tenantOwnedTables[number];

interface TableIsolationCase {
  table: TenantOwnedTable;
  tenantAIds: string[];
  tenantBIds: string[];
}

function databaseUrlFor(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

function maintenanceUrlFor(url: string): string {
  return databaseUrlFor(url, "postgres");
}

function quoteIdentifier(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

async function createMigratedDatabase(baseUrl: string): Promise<{ databaseUrl: string; databaseName: string }> {
  const databaseName = `problem_studio_rls_${randomUUID().replaceAll("-", "")}`;
  const adminPool = new Pool({ connectionString: maintenanceUrlFor(baseUrl), max: 1 });
  await adminPool.query(`CREATE DATABASE ${quoteIdentifier(databaseName)}`);
  await adminPool.end();

  const databaseUrl = databaseUrlFor(baseUrl, databaseName);
  const migrationPool = new Pool({ connectionString: databaseUrl, max: 1 });
  try {
    await migrate(drizzle(migrationPool), { migrationsFolder: "./drizzle" });
  } catch (error) {
    await migrationPool.end();
    await dropDatabase(baseUrl, databaseName);
    throw error;
  } finally {
    if (!migrationPool.ended) {
      await migrationPool.end();
    }
  }

  return { databaseUrl, databaseName };
}

async function dropDatabase(baseUrl: string, databaseName: string): Promise<void> {
  const adminPool = new Pool({ connectionString: maintenanceUrlFor(baseUrl), max: 1 });
  try {
    await adminPool.query(
      "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
      [databaseName],
    );
    await adminPool.query(`DROP DATABASE IF EXISTS ${quoteIdentifier(databaseName)}`);
  } finally {
    await adminPool.end();
  }
}

async function withAppRole<T>(pool: Pool, tenantId: string, role: string, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL ROLE problem_studio_app");
    await client.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.role', $2, true)", [tenantId, role]);
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

function rowId(table: TenantOwnedTable, suffix: "a" | "b", variant = "main"): string {
  return variant === "main" ? `${table}_${suffix}` : `${table}_${suffix}_${variant}`;
}

function seededIdsFor(table: TenantOwnedTable, suffix: "a" | "b"): string[] {
  if (table === "claims" || table === "facts") {
    return [rowId(table, suffix), rowId(table, suffix, "related")];
  }
  return [rowId(table, suffix)];
}

const tableIsolationCases: TableIsolationCase[] = tenantOwnedTables.map((table) => ({
  table,
  tenantAIds: seededIdsFor(table, "a"),
  tenantBIds: seededIdsFor(table, "b"),
}));

async function seedOneTenant(client: Pool, tenantId: "tenant_a" | "tenant_b", suffix: "a" | "b"): Promise<void> {
  const problemId = rowId("problems", suffix);
  const agentId = rowId("agents", suffix);
  const workId = rowId("works", suffix);
  const claimId = rowId("claims", suffix);
  const relatedClaimId = rowId("claims", suffix, "related");
  const factId = rowId("facts", suffix);
  const relatedFactId = rowId("facts", suffix, "related");
  const quotationId = rowId("quotations", suffix);
  const clauseId = rowId("clauses", suffix);
  const watchId = rowId("watch_conditions", suffix);
  const directionId = `direction_${suffix}`;
  const frameSessionId = rowId("frame_sessions", suffix);
  const proposedTrialId = rowId("proposed_trials", suffix);
  const studioId = rowId("studios", suffix);

  await client.query(
    `
      INSERT INTO problems (id, title, domain, target, tenant_id, created_at, updated_at)
      VALUES ($1, $2, 'math', 'proof', $3, now(), now())
    `,
    [problemId, `Tenant ${suffix} problem`, tenantId],
  );
  await client.query(
    `
      INSERT INTO agents (id, tenant_id, type, name, created_at, updated_at)
      VALUES ($1, $2, 'human', $3, now(), now())
    `,
    [agentId, tenantId, `Tenant ${suffix} agent`],
  );
  await client.query(
    `
      INSERT INTO works (id, tenant_id, kind, title, created_at, updated_at)
      VALUES ($1, $2, 'unpublished', $3, now(), now())
    `,
    [workId, tenantId, `Tenant ${suffix} work`],
  );
  await client.query(
    `
      INSERT INTO claims (id, tenant_id, problem_id, agent_id, statement, domain_context, kind, confidence_score, created_at, updated_at)
      VALUES
        ($1, $2, $3, $4, $5, 'math', 'hypothesis', 0.5, now(), now()),
        ($6, $2, $3, $4, $7, 'math', 'hypothesis', 0.5, now(), now())
    `,
    [claimId, tenantId, problemId, agentId, `Tenant ${suffix} claim`, relatedClaimId, `Tenant ${suffix} related claim`],
  );
  await client.query(
    `
      INSERT INTO facts (id, tenant_id, problem_id, statement, domain_context, kind, created_at, updated_at)
      VALUES
        ($1, $2, $3, $4, 'math', 'given', now(), now()),
        ($5, $2, $3, $6, 'math', 'given', now(), now())
    `,
    [factId, tenantId, problemId, `Tenant ${suffix} fact`, relatedFactId, `Tenant ${suffix} related fact`],
  );
  await client.query(
    `
      INSERT INTO quotations (id, tenant_id, problem_id, work_id, locator, body, body_language, created_at, updated_at)
      VALUES ($1, $2, $3, $4, 'p. 1', $5, 'en', now(), now())
    `,
    [quotationId, tenantId, problemId, workId, `Tenant ${suffix} quotation`],
  );
  await client.query(
    `
      INSERT INTO evidence (id, tenant_id, problem_id, claim_id, work_id, quotation_id, supports, kind, added_by_agent_id, added_at)
      VALUES ($1, $2, $3, $4, $5, $6, true, 'citation', $7, now())
    `,
    [rowId("evidence", suffix), tenantId, problemId, claimId, workId, quotationId, agentId],
  );
  await client.query(
    `
      INSERT INTO citations (id, tenant_id, problem_id, citing_claim_id, cited_work_id, cited_quotation_id, kind, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, 'supports', now(), now())
    `,
    [rowId("citations", suffix), tenantId, problemId, claimId, workId, quotationId],
  );
  await client.query(
    `
      INSERT INTO findings (id, tenant_id, problem_id, tests_hypothesis_id, statement, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5, now(), now())
    `,
    [rowId("findings", suffix), tenantId, problemId, claimId, `Tenant ${suffix} finding`],
  );
  await client.query(
    `
      INSERT INTO limitations (id, tenant_id, problem_id, hypothesis_id, statement, created_by_agent_id, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, now())
    `,
    [rowId("limitations", suffix), tenantId, problemId, claimId, `Tenant ${suffix} limitation`, agentId],
  );
  await client.query(
    `
      INSERT INTO claim_relationships (id, tenant_id, problem_id, from_claim_id, to_claim_id, type, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5, 'supports', now(), now())
    `,
    [rowId("claim_relationships", suffix), tenantId, problemId, claimId, relatedClaimId],
  );
  await client.query(
    `
      INSERT INTO clauses (id, tenant_id, problem_id, claim_id, type, statement, verdict_critical, created_at, updated_at)
      VALUES ($1, $2, $3, $4, 'CL:POST', $5, true, now(), now())
    `,
    [clauseId, tenantId, problemId, claimId, `Tenant ${suffix} clause`],
  );
  await client.query(
    `
      INSERT INTO constructions (id, tenant_id, problem_id, name, input_spec, output_spec, method, coverage, created_at, updated_at)
      VALUES ($1, $2, $3, $4, 'input', 'output', 'method', 'local', now(), now())
    `,
    [rowId("constructions", suffix), tenantId, problemId, `Tenant ${suffix} construction`],
  );
  await client.query(
    `
      INSERT INTO obstructions (id, tenant_id, problem_id, claim_id, kind, description, formal_statement, severity, blocks, created_at, updated_at)
      VALUES ($1, $2, $3, $4, 'Algebraic', $5, 'formal', 'Partial', ARRAY['direction']::text[], now(), now())
    `,
    [rowId("obstructions", suffix), tenantId, problemId, claimId, `Tenant ${suffix} obstruction`],
  );
  await client.query(
    `
      INSERT INTO reductions (id, tenant_id, problem_id, "from", "to", direction, reference_work_id, created_at, updated_at)
      VALUES ($1, $2, $3, 'A', 'B', 'Sufficient', $4, now(), now())
    `,
    [rowId("reductions", suffix), tenantId, problemId, workId],
  );
  await client.query(
    `
      INSERT INTO formal_models (id, tenant_id, problem_id, model_type, payload, status, created_at, updated_at)
      VALUES ($1, $2, $3, 'other', '{"ok":true}'::jsonb, 'Framework', now(), now())
    `,
    [rowId("formal_models", suffix), tenantId, problemId],
  );
  await client.query(
    `
      INSERT INTO watch_conditions (id, tenant_id, problem_id, watching, trigger_kind, effect, affects, created_at, updated_at)
      VALUES ($1, $2, $3, 'frontier', 'other', 'advances-frontier', '{"direction":"d"}'::jsonb, now(), now())
    `,
    [watchId, tenantId, problemId],
  );
  await client.query(
    `
      INSERT INTO observations (id, tenant_id, problem_id, watch_id, work_id, statement, evidence_type, observed_at, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, 'E:CMP', now(), now(), now())
    `,
    [rowId("observations", suffix), tenantId, problemId, watchId, workId, `Tenant ${suffix} observation`],
  );
  await client.query(
    `
      INSERT INTO claim_corrections (id, tenant_id, problem_id, original_claim_id, issued_by_agent_id, kind, title, body, created_at)
      VALUES ($1, $2, $3, $4, $5, 'correction', $6, 'body', now())
    `,
    [rowId("claim_corrections", suffix), tenantId, problemId, claimId, agentId, `Tenant ${suffix} correction`],
  );
  await client.query(
    `
      INSERT INTO directions (id, tenant_id, problem_id, direction_id, status, label, created_at, updated_at)
      VALUES ($1, $2, $3, $4, 'FR:UNT', $5, now(), now())
    `,
    [rowId("directions", suffix), tenantId, problemId, directionId, `Tenant ${suffix} direction`],
  );
  await client.query(
    `
      INSERT INTO resumptions (id, tenant_id, problem_id, created_at, updated_at)
      VALUES ($1, $2, $3, now(), now())
    `,
    [rowId("resumptions", suffix), tenantId, problemId],
  );
  await client.query(
    `
      INSERT INTO frame_sessions (id, tenant_id, problem_id, agent_id, formalization_level, started_at, created_at, updated_at)
      VALUES ($1, $2, $3, $4, 'FL-1', now(), now(), now())
    `,
    [frameSessionId, tenantId, problemId, agentId],
  );
  // session_assessments was listed as tenant-owned but NEVER seeded, so its
  // isolation case asserted against a row that did not exist and the suite
  // failed before reaching the tables after it. The policy was fine; the proof
  // was missing. (Found while adding `leases`, which had the same gap.)
  await client.query(
    `
      INSERT INTO session_assessments (id, tenant_id, frame_session_id, claim_id, disposition, created_at, updated_at)
      VALUES ($1, $2, $3, $4, 'accepted', now(), now())
    `,
    [rowId("session_assessments", suffix), tenantId, frameSessionId, claimId],
  );
  // justification_sets was the third table listed-but-never-seeded. ADR-0021
  // made frame_session_id a real column on it, so the seed records the acting
  // session the same way a real write would.
  await client.query(
    `
      INSERT INTO justification_sets (id, tenant_id, problem_id, claim_id, members, frame_session_id, created_at, updated_at)
      VALUES ($1, $2, $3, $4, ARRAY[$5]::text[], $6, now(), now())
    `,
    [rowId("justification_sets", suffix), tenantId, problemId, claimId, relatedClaimId, frameSessionId],
  );
  // ADR-0023: a lease is advisory, but it still names which tenant's session is
  // working on which subject — so it carries the same isolation proof as every
  // other problem-scoped table.
  await client.query(
    `
      INSERT INTO leases (id, tenant_id, problem_id, subject_type, subject_id, frame_session_id, acquired_at, expires_at, created_at, updated_at)
      VALUES ($1, $2, $3, 'claim', $4, $5, now(), now() + interval '1 hour', now(), now())
    `,
    [rowId("leases", suffix), tenantId, problemId, claimId, frameSessionId],
  );
  // ADR-0027: a conformance finding names WHICH tenant's ledger diverged and
  // where. That makes it MORE sensitive than ordinary problem data, not less —
  // a leak tells another tenant exactly where your ledger is weak. Seeded here
  // rather than merely listed: ADR-0023 found three tables that were listed and
  // never seeded, so their isolation was UNPROVEN rather than broken.
  await client.query(
    `
      INSERT INTO conformance_findings (
        id, tenant_id, problem_id, law, rule, subject_type, subject_id, affected_claim_id,
        detail, observed, action, observed_at, created_at, updated_at
      )
      VALUES ($1, $2, $3, 'C2', 'claim-evidence-law', 'claim', $4, $4,
              'stored VRF, but the record does not support it', 'VRF', 'reported', now(), now(), now())
    `,
    [rowId("conformance_findings", suffix), tenantId, problemId, claimId],
  );
  await client.query(
    `
      INSERT INTO proposed_trials (
        id, tenant_id, problem_id, direction_id, session_id, label, strategy_type, basis, novelty, operator,
        planned_steps, expected_leverage, risk, frontier, created_at, updated_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, 'ST:CON', 'basis', 'NV:NEW', 'operator', ARRAY['step']::text[], 'high', 'low', 'FR:UNT', now(), now())
    `,
    [proposedTrialId, tenantId, problemId, directionId, frameSessionId, `Tenant ${suffix} proposed trial`],
  );
  await client.query(
    `
      INSERT INTO status_corrections (id, tenant_id, problem_id, statement, created_at, updated_at)
      VALUES ($1, $2, $3, $4, now(), now())
    `,
    [rowId("status_corrections", suffix), tenantId, problemId, `Tenant ${suffix} status correction`],
  );
  await client.query(
    `
      INSERT INTO attack_plans (id, tenant_id, problem_id, status, goal, created_at, updated_at)
      VALUES ($1, $2, $3, 'open', 'goal', now(), now())
    `,
    [rowId("attack_plans", suffix), tenantId, problemId],
  );
  await client.query(
    `
      INSERT INTO review_patches (id, tenant_id, problem_id, status, created_at, updated_at)
      VALUES ($1, $2, $3, 'pending', now(), now())
    `,
    [rowId("review_patches", suffix), tenantId, problemId],
  );
  await client.query(
    `
      INSERT INTO tooling_updates (id, tenant_id, problem_id, added_by_agent_id, status, created_at, updated_at)
      VALUES ($1, $2, $3, $4, 'pending', now(), now())
    `,
    [rowId("tooling_updates", suffix), tenantId, problemId, agentId],
  );
  await client.query(
    `
      INSERT INTO archived_records (id, tenant_id, problem_id, from_collection, original_id, reason, record, created_at, updated_at)
      VALUES ($1, $2, $3, 'claims', $4, 'test', '{"ok":true}'::jsonb, now(), now())
    `,
    [rowId("archived_records", suffix), tenantId, problemId, claimId],
  );
  await client.query(
    `
      INSERT INTO trials (id, tenant_id, problem_id, agent_id, frame_session_id, proposal_id, timestamp, strategy, execution, outcome, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, now(), '{"kind":"test"}'::jsonb, '{"ok":true}'::jsonb, 'TO:PAR', now(), now())
    `,
    [rowId("trials", suffix), tenantId, problemId, agentId, frameSessionId, proposedTrialId],
  );
  await client.query(
    `
      INSERT INTO trial_artifacts (id, tenant_id, problem_id, trial_id, kind, description, content, bundle_digest, created_at, updated_at)
      VALUES ($1, $2, $3, $4, 'AR:DAT', 'run summary', '{"ok":true}'::jsonb, 'sha256:test', now(), now())
    `,
    [rowId("trial_artifacts", suffix), tenantId, problemId, rowId("trials", suffix)],
  );
  await client.query(
    `
      INSERT INTO gate_records (id, tenant_id, problem_id, session_id, clause_id, gate, tool, query, result, created_at)
      VALUES ($1, $2, $3, $4, $5, 'GT-1', 'TL:CAS', 'query', 'result', now())
    `,
    [rowId("gate_records", suffix), tenantId, problemId, frameSessionId, clauseId],
  );
  await client.query(
    `
      INSERT INTO structural_scans (id, tenant_id, problem_id, session_id, s_tuple, operator_assessments, ranked_candidates, created_at, updated_at)
      VALUES ($1, $2, $3, $4, '{"s":1}'::jsonb, '{"a":1}'::jsonb, '[]'::jsonb, now(), now())
    `,
    [rowId("structural_scans", suffix), tenantId, problemId, frameSessionId],
  );
  await client.query(
    `
      INSERT INTO breakthrough_classifications (id, tenant_id, problem_id, trial_id, classification_label, mbc_check, qualifies, created_at, updated_at)
      VALUES ($1, $2, $3, $4, 'CL:PRI', '{"MBC-1":true,"MBC-2":true,"MBC-3":true,"MBC-4":true}'::jsonb, true, now(), now())
    `,
    [rowId("breakthrough_classifications", suffix), tenantId, problemId, rowId("trials", suffix)],
  );
  await client.query(
    `
      INSERT INTO entity_equivalences (id, tenant_id, problem_id, entity_a, entity_b, asserted_by_agent_id, created_at)
      VALUES ($1, $2, $3, 'A', 'B', $4, now())
    `,
    [rowId("entity_equivalences", suffix), tenantId, problemId, agentId],
  );
  await client.query(
    `
      INSERT INTO property_equivalences (id, tenant_id, problem_id, property_a, property_b, asserted_by_agent_id, created_at)
      VALUES ($1, $2, $3, 'p', 'q', $4, now())
    `,
    [rowId("property_equivalences", suffix), tenantId, problemId, agentId],
  );
  await client.query(
    `
      INSERT INTO ontology_axioms (id, tenant_id, problem_id, axiom_type, subject, predicate, object, asserted_by_agent_id, created_at)
      VALUES ($1, $2, $3, 'entity_subsumption', 'A', 'subClassOf', 'B', $4, now())
    `,
    [rowId("ontology_axioms", suffix), tenantId, problemId, agentId],
  );
  await client.query(
    `
      INSERT INTO canonical_triple_candidates (
        id, tenant_id, problem_id, source_table, source_id, statement, subject, predicate, object,
        confidence, extraction_method, created_at
      )
      VALUES ($1, $2, $3, 'claims', $4, $5, 'A', 'relatesTo', 'B', 0.90, 'test', now())
    `,
    [rowId("canonical_triple_candidates", suffix), tenantId, problemId, claimId, `Tenant ${suffix} triple candidate`],
  );
  await client.query(
    `
      INSERT INTO reasoning_inferences (
        id, tenant_id, problem_id, inference_type, subject, predicate, object, confidence, reasoner, explanation, created_at
      )
      VALUES ($1, $2, $3, 'entity_subsumption', 'A', 'subClassOf', 'B', 0.90, 'test', 'explanation', now())
    `,
    [rowId("reasoning_inferences", suffix), tenantId, problemId],
  );
  await client.query(
    `
      INSERT INTO studios (id, tenant_id, "problemId", name, goal, status, "createdAt", "updatedAt", version)
      VALUES ($1, $2, $3, $4, 'goal', 'active', now(), now(), 1)
    `,
    [studioId, tenantId, problemId, `Tenant ${suffix} studio`],
  );
  await client.query(
    `
      INSERT INTO questions (id, tenant_id, "problemId", question, priority, status, "createdAt", "updatedAt", version)
      VALUES ($1, $2, $3, $4, 'normal', 'open', now(), now(), 1)
    `,
    [rowId("questions", suffix), tenantId, problemId, `Tenant ${suffix} question`],
  );
  await client.query(
    `
      INSERT INTO sources (id, tenant_id, "problemId", kind, citation, reliability, "createdAt", "updatedAt")
      VALUES ($1, $2, $3, 'paper', 'citation', 'high', now(), now())
    `,
    [rowId("sources", suffix), tenantId, problemId],
  );
  await client.query(
    `
      INSERT INTO problem_fragments (id, tenant_id, "problemId", content, ordering, "createdAt")
      VALUES ($1, $2, $3, 'fragment', 1, now())
    `,
    [rowId("problem_fragments", suffix), tenantId, problemId],
  );
  await client.query(
    `
      INSERT INTO sessions (id, tenant_id, "studioId", "sessionFile", "createdAt")
      VALUES ($1, $2, $3, 'session.md', now())
    `,
    [rowId("sessions", suffix), tenantId, studioId],
  );
  await client.query(
    `
      INSERT INTO verifications (
        id, tenant_id, claim_id, verified_by_agent_id, verified_at, verification_method, result, confidence_from_verification
      )
      VALUES ($1, $2, $3, $4, now(), 'test', true, 'verified')
    `,
    [rowId("verifications", suffix), tenantId, claimId, agentId],
  );
  await client.query(
    `
      INSERT INTO disputes (id, tenant_id, claim_id_1, claim_id_2, opened_by_agent_id, opened_at)
      VALUES ($1, $2, $3, $4, $5, now())
    `,
    [rowId("disputes", suffix), tenantId, claimId, relatedClaimId, agentId],
  );
  await client.query(
    `
      INSERT INTO claim_resolutions (id, tenant_id, claim_id, fact_id, resolved_by_agent_id, resolved_at, outcome)
      VALUES ($1, $2, $3, $4, $5, now(), 'proven')
    `,
    [rowId("claim_resolutions", suffix), tenantId, claimId, factId, agentId],
  );
  await client.query(
    `
      INSERT INTO claim_audit_log (id, tenant_id, claim_id, new_state, changed_by_agent_id, changed_at)
      VALUES ($1, $2, $3, 'asserted', $4, now())
    `,
    [rowId("claim_audit_log", suffix), tenantId, claimId, agentId],
  );
  await client.query(
    `
      INSERT INTO fact_relationships (id, tenant_id, fact_id_1, fact_id_2, relationship_type, created_at)
      VALUES ($1, $2, $3, $4, 'supports', now())
    `,
    [rowId("fact_relationships", suffix), tenantId, factId, relatedFactId],
  );
  await client.query(
    `
      INSERT INTO deduplication_results (
        id, tenant_id, source_table, source_id, target_id, match_type, confidence, checked_at, checked_by_method
      )
      VALUES ($1, $2, 'claims', $3, NULL, 'no_match', 1.00, now(), 'test')
    `,
    [rowId("deduplication_results", suffix), tenantId, claimId],
  );
  await client.query(
    `
      INSERT INTO clause_status_updates (id, tenant_id, clause_id, status, at, created_at)
      VALUES ($1, $2, $3, 'CS:SAT', now(), now())
    `,
    [rowId("clause_status_updates", suffix), tenantId, clauseId],
  );
}

async function seedTenantOwnedRows(pool: Pool): Promise<void> {
  await pool.query(`
    INSERT INTO tenants (id, name, status, plan, created_at, updated_at)
    VALUES
      ('tenant_a', 'Tenant A', 'active', 'test', now(), now()),
      ('tenant_b', 'Tenant B', 'active', 'test', now(), now())
  `);
  await seedOneTenant(pool, "tenant_a", "a");
  await seedOneTenant(pool, "tenant_b", "b");
}

describe.runIf(realPostgresUrl)("real Postgres tenant RLS proof", () => {
  let databaseName: string;
  let databaseUrl: string;
  let pool: Pool;

  beforeAll(async () => {
    const migrated = await createMigratedDatabase(realPostgresUrl!);
    databaseName = migrated.databaseName;
    databaseUrl = migrated.databaseUrl;
    pool = new Pool({ connectionString: databaseUrl, max: 2 });

    await seedTenantOwnedRows(pool);
  }, 30_000);

  afterAll(async () => {
    await pool?.end();
    if (realPostgresUrl && databaseName) {
      await dropDatabase(realPostgresUrl, databaseName);
    }
  });

  afterEach(async () => {
    delete (globalThis as { __SPECFORGE_POOL__?: Pool }).__SPECFORGE_POOL__;
    vi.resetModules();
  });

  it("enforces FORCE RLS tenant policies on every tenant-owned table", async () => {
    const { rows } = await pool.query<{
      relname: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
      policy_count: string;
      uses_app_tenant: boolean;
      uses_ops_admin: boolean;
    }>(
      `
        SELECT
          c.relname,
          c.relrowsecurity,
          c.relforcerowsecurity,
          count(p.polname)::text AS policy_count,
          bool_or(pg_get_expr(p.polqual, p.polrelid) LIKE '%app.tenant_id%') AS uses_app_tenant,
          bool_or(pg_get_expr(p.polqual, p.polrelid) LIKE '%ops_admin%') AS uses_ops_admin
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        LEFT JOIN pg_policy p ON p.polrelid = c.oid
        WHERE n.nspname = 'public'
          AND c.relname = ANY($1::text[])
        GROUP BY c.relname, c.relrowsecurity, c.relforcerowsecurity
        ORDER BY c.relname
      `,
      [tenantOwnedTables],
    );

    expect(rows.map((row) => row.relname).sort()).toEqual([...tenantOwnedTables].sort());
    for (const row of rows) {
      expect(row.relrowsecurity, `${row.relname} must enable RLS`).toBe(true);
      expect(row.relforcerowsecurity, `${row.relname} must force RLS`).toBe(true);
      expect(Number(row.policy_count), `${row.relname} must have an RLS policy`).toBeGreaterThanOrEqual(1);
      expect(row.uses_app_tenant, `${row.relname} policy must read app.tenant_id`).toBe(true);
      expect(row.uses_ops_admin, `${row.relname} policy must expose explicit ops_admin access`).toBe(true);
    }
  });

  it("blocks cross-tenant reads and writes for every tenant-owned table with the app-layer guard absent", async () => {
    for (const tableCase of tableIsolationCases) {
      const table = quoteIdentifier(tableCase.table);
      const tenantAView = await withAppRole(pool, "tenant_a", "researcher", async (client) => {
        const visible = await client.query<{ id: string }>(`SELECT id FROM ${table} ORDER BY id`);
        const updated = await client.query<{ id: string }>(
          `UPDATE ${table} SET tenant_id = tenant_id WHERE id = ANY($1::text[]) RETURNING id`,
          [tableCase.tenantBIds],
        );
        const deleted = await client.query<{ id: string }>(
          `DELETE FROM ${table} WHERE id = ANY($1::text[]) RETURNING id`,
          [tableCase.tenantBIds],
        );
        return {
          visible: visible.rows.map((row) => row.id),
          updated: updated.rows.map((row) => row.id),
          deleted: deleted.rows.map((row) => row.id),
        };
      });

      expect(tenantAView.visible, `${tableCase.table} visible ids`).toEqual([...tableCase.tenantAIds].sort());
      expect(tenantAView.updated, `${tableCase.table} cross-tenant updates`).toEqual([]);
      expect(tenantAView.deleted, `${tableCase.table} cross-tenant deletes`).toEqual([]);

      const adminView = await withAppRole(pool, "tenant_a", "ops_admin", async (client) => {
        const visible = await client.query<{ id: string }>(
          `SELECT id FROM ${table} WHERE id = ANY($1::text[]) ORDER BY id`,
          [[...tableCase.tenantAIds, ...tableCase.tenantBIds]],
        );
        return visible.rows.map((row) => row.id);
      });
      expect(adminView, `${tableCase.table} ops_admin visibility`).toEqual(
        [...tableCase.tenantAIds, ...tableCase.tenantBIds].sort(),
      );
    }
  });

  it("keeps withTenant app.tenant_id scoped to each transaction on a one-connection pool", async () => {
    const oneConnectionPool = new Pool({ connectionString: databaseUrl, max: 1 });
    (globalThis as { __SPECFORGE_POOL__?: Pool }).__SPECFORGE_POOL__ = oneConnectionPool;
    vi.resetModules();
    const { currentDb, withTenant } = await import("../../src/generated/db.js");

    const tenantSeen = await Promise.all(
      Array.from({ length: 8 }, (_, index) => {
        const tenantId = index % 2 === 0 ? "tenant_a" : "tenant_b";
        return withTenant(tenantId, "researcher", async () => {
          const result = await currentDb().execute(sql<{ tenant_id: string }>`
            SELECT current_setting('app.tenant_id', true) AS tenant_id
          `);
          return result.rows[0]?.tenant_id;
        });
      }),
    );
    expect(tenantSeen).toEqual(["tenant_a", "tenant_b", "tenant_a", "tenant_b", "tenant_a", "tenant_b", "tenant_a", "tenant_b"]);

    const afterTransactions = await oneConnectionPool.query<{ tenant_id: string | null }>(
      "SELECT nullif(current_setting('app.tenant_id', true), '') AS tenant_id",
    );
    expect(afterTransactions.rows[0]?.tenant_id).toBeNull();
    await oneConnectionPool.end();
  });
});

describe.skipIf(realPostgresUrl)("real Postgres tenant RLS proof", () => {
  it("is skipped unless REAL_POSTGRES_DATABASE_URL is provided", () => {
    expect(realPostgresUrl).toBeUndefined();
  });
});
