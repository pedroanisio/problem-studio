// The agent-facing skill (`.claude/skills/frame-problem-solving/`) is executed
// here, not just spell-checked.
//
// `test/architecture/skill-frame-drift.test.ts` proves the skill names only
// identifiers the server emits. That is necessary and was not sufficient: on
// 2026-12-09 every identifier in the skill was real, and an agent following it
// still could not refute a claim (`RFT` is refused without `lifecyclePhase:
// "SUP"`), could not promote a derived claim (a justification set promotes
// nothing), and could not close a session (the skill named `verdict` and
// `terminationReason` and none of their values). A document can be made
// entirely of true words and still describe a path that does not exist.
//
// So this suite holds the skill to two further standards:
//
//   1. CONTRACT — every request the skill shows in a ```http block is checked
//      against the served OpenAPI document: the route exists, every field is one
//      the operation accepts, every required field is present, every enum value
//      is legal. A renamed field fails here, not in an agent's session.
//
//   2. BEHAVIOUR — every recipe and every refusal sequence the skill promises is
//      run against the real write path and asserted on `code`, `law`,
//      `violations[].rule` and `remediation.action` — the same fields the skill
//      tells an agent to branch on.
//
// When an assertion in part 2 has to change, the skill's matching section has
// to change with it. That coupling is the point.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

const SKILL_DIR = ".claude/skills/frame-problem-solving";
const iso = "2026-01-01T00:00:00.000Z";

beforeEach(() => __resetRateLimit());

/** SKILL.md plus every reference file it loads on demand. */
function skillFiles(): Array<{ file: string; text: string }> {
  const files = [path.join(SKILL_DIR, "SKILL.md")];
  const refs = path.join(SKILL_DIR, "references");
  for (const entry of readdirSync(refs)) if (entry.endsWith(".md")) files.push(path.join(refs, entry));
  return files.map((file) => ({ file, text: readFileSync(file, "utf8") }));
}

interface DocumentedRequest {
  file: string;
  method: string;
  path: string;
  body?: unknown;
}

/**
 * A ```http block holds one or more requests separated by blank lines. Each is
 * a `METHOD /path` line, optional `Header: value` lines, then an optional JSON
 * body. Bodies are real JSON so they can be checked rather than admired;
 * `"<placeholder>"` strings stand for values only the caller knows.
 */
function documentedRequests(): DocumentedRequest[] {
  const out: DocumentedRequest[] = [];
  for (const { file, text } of skillFiles()) {
    for (const block of text.matchAll(/```http\n([\s\S]*?)```/g)) {
      for (const chunk of block[1].split(/\n\s*\n/)) {
        const lines = chunk.split("\n").filter((l) => l.trim() !== "");
        if (lines.length === 0) continue;
        const first = /^(GET|POST|PATCH|DELETE)\s+(\/\S*)$/.exec(lines[0].trim());
        if (!first) throw new Error(`${file}: an http block must open with "METHOD /path", got: ${lines[0]}`);
        const rest = lines.slice(1).filter((l) => !/^[A-Za-z-]+:\s/.test(l.trim()));
        const request: DocumentedRequest = { file, method: first[1], path: first[2].split("?")[0] };
        if (rest.length) {
          try {
            request.body = JSON.parse(rest.join("\n"));
          } catch (error) {
            throw new Error(`${file}: body of ${first[1]} ${first[2]} is not valid JSON — ${(error as Error).message}`);
          }
        }
        out.push(request);
      }
    }
  }
  return out;
}

type Schema = Record<string, any>;

function contractChecker(doc: Schema) {
  const resolve = (schema: Schema | undefined): Schema => {
    let s = schema ?? {};
    while (s.$ref) s = doc.components.schemas[String(s.$ref).split("/").pop() as string];
    return s;
  };
  const isPlaceholder = (v: unknown) => typeof v === "string" && /^<.*>$/.test(v);

  function check(value: unknown, schema: Schema | undefined, at: string, errors: string[]): void {
    const s = resolve(schema);
    const alternatives = s.anyOf ?? s.oneOf;
    if (alternatives) {
      const attempts = (alternatives as Schema[]).map((alt) => {
        const errs: string[] = [];
        check(value, alt, at, errs);
        return errs;
      });
      if (!attempts.some((errs) => errs.length === 0)) errors.push(...attempts[0]);
      return;
    }
    if (isPlaceholder(value)) return;
    if (s.enum && !s.enum.includes(value)) {
      errors.push(`${at}: ${JSON.stringify(value)} is not one of ${JSON.stringify(s.enum)}`);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item, i) => {
        check(item, s.items, `${at}[${i}]`, errors);
      });
      return;
    }
    if (value !== null && typeof value === "object") {
      const properties = s.properties as Record<string, Schema> | undefined;
      if (!properties) return; // a free-form object (e.g. `environment`)
      for (const key of Object.keys(value)) {
        if (!(key in properties)) errors.push(`${at}/${key}: not a field this operation accepts`);
        else check((value as Record<string, unknown>)[key], properties[key], `${at}/${key}`, errors);
      }
      for (const required of (s.required as string[] | undefined) ?? []) {
        if (!(required in value)) errors.push(`${at}/${required}: required, and the skill omits it`);
      }
    }
  }

  return (request: DocumentedRequest): string[] => {
    const where = `${request.method} ${request.path} (${path.basename(request.file)})`;
    const operation = doc.paths?.[request.path]?.[request.method.toLowerCase()];
    if (!operation) return [`${where}: no such operation in the served OpenAPI document`];
    if (request.body === undefined) return [];
    const schema = operation.requestBody?.content?.["application/json"]?.schema;
    if (!schema) return [`${where}: the skill sends a body and the operation declares none`];
    const errors: string[] = [];
    check(request.body, schema, "", errors);
    return errors.map((e) => `${where}${e}`);
  };
}

async function world(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub });
  const headers = { authorization: `Bearer ${jwt}` };
  const send = async (method: "GET" | "POST" | "PATCH", url: string, payload?: unknown) => {
    const res = await app.inject({ method, url, headers, payload });
    return { status: res.statusCode as number, body: res.json() as any, raw: res.body as string };
  };
  const P = (await send("POST", "/problems", { title: `skill ${sub}`, domain: "meta", target: "t" })).body.id as string;
  const A = (await send("POST", "/agents", { name: `skill-agent-${sub}`, type: "ai_model" })).body.id as string;
  const session = async () =>
    (await send("POST", "/frame-sessions", { problemId: P, agentId: A, formalizationLevel: "FL-2", startedAt: iso })).body
      .id as string;
  const claim = async (statement: string, falsifier: string, extra: Record<string, unknown> = {}) => {
    const res = await send("POST", "/claims", {
      problemId: P, agentId: A, statement, domainContext: "number theory", kind: "empirical", falsifier, ...extra,
    });
    expect(res.status, res.raw).toBe(201);
    return res.body;
  };
  const evidence = (claimId: string, extra: Record<string, unknown> = {}) =>
    send("POST", "/evidence", {
      problemId: P, claimId, supports: true, kind: "derivation", evidenceType: "E:PRF",
      addedByAgentId: A, addedAt: iso, note: "n", ...extra,
    });
  const verification = (claimId: string) =>
    send("POST", "/verifications", {
      claimId, verifiedByAgentId: A, verifiedAt: iso, verificationMethod: "independent recheck",
      result: true, confidenceFromVerification: "verified",
    });
  const patchClaim = (id: string, body: Record<string, unknown>) =>
    send("PATCH", `/claims/${id}`, { changedByAgentId: A, ...body });
  /** The canonical four writes. Returns the evidence id. */
  const prove = async (id: string, evidenceType = "E:PRF") => {
    const ev = await evidence(id, { evidenceType });
    expect(ev.status, ev.raw).toBe(201);
    expect((await verification(id)).status).toBe(201);
    const done = await patchClaim(id, { qualityStatus: "VRF" });
    expect(done.status, done.raw).toBe(200);
    return ev.body.id as string;
  };
  const dispose = (frameSessionId: string, claimId: string, disposition = "accepted") =>
    send("POST", "/session-assessments", { frameSessionId, claimId, disposition, rationale: "reviewed" });
  return { send, P, A, session, claim, evidence, verification, patchClaim, prove, dispose };
}

/** The fields the skill tells an agent to branch on. */
function refusal(res: { status: number; body: any; raw: string }) {
  expect(res.status, res.raw).toBeGreaterThanOrEqual(400);
  return {
    status: res.status,
    code: res.body.code,
    law: res.body.law,
    rules: (res.body.violations ?? []).map((v: { rule: string }) => v.rule),
    action: res.body.remediation?.action,
    remediation: res.body.remediation,
    violations: res.body.violations ?? [],
  };
}

describe("the FRAME skill's documented requests match the served contract", () => {
  let doc: Schema;
  beforeAll(async () => {
    const { app } = await getRouteHarness();
    doc = (await app.inject({ method: "GET", url: "/openapi.json" })).json();
  });

  it("shows its requests in checkable http blocks", () => {
    const requests = documentedRequests();
    expect(requests.length, "the skill must document its calls as ```http blocks").toBeGreaterThan(25);
    expect(requests.filter((r) => r.body !== undefined).length).toBeGreaterThan(15);
  });

  it("names only operations, fields and enum values the API accepts", () => {
    const check = contractChecker(doc);
    const errors = documentedRequests().flatMap(check);
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

describe("the FRAME skill's recipes run as written", () => {
  it("PROVE — evidence, then a verification, then the status; early attempts name the missing step", async () => {
    const w = await world("prove");
    const c = await w.claim("17 is prime", "a divisor d of 17 with 1 < d < 17");
    // A new claim is recorded, not believed: it arrives asserted.
    expect(c).toMatchObject({ qualityStatus: "ASR", lifecyclePhase: "ACT" });

    expect(refusal(await w.patchClaim(c.id, { qualityStatus: "VRF" }))).toMatchObject({
      status: 422, code: "ER:VAL", law: "C2", rules: ["claim-evidence-law"], action: "add_evidence",
    });
    expect((await w.evidence(c.id)).body).toMatchObject({ strength: "witnessed", lifecycle: "valid" });
    expect(refusal(await w.patchClaim(c.id, { qualityStatus: "VRF" }))).toMatchObject({
      law: "C2", rules: ["claim-verification-record"], action: "record_verification",
    });
    expect((await w.verification(c.id)).status).toBe(201);
    const proved = await w.patchClaim(c.id, { qualityStatus: "VRF" });
    expect(proved.status, proved.raw).toBe(200);
    expect(proved.body).toMatchObject({ qualityStatus: "VRF", lifecycleStatus: "proven" });
  });

  it("a status change must name who made it", async () => {
    const w = await world("provenance");
    const c = await w.claim("19 is prime", "a divisor d of 19 with 1 < d < 19");
    const res = await w.send("PATCH", `/claims/${c.id}`, { qualityStatus: "CNJ" });
    expect(refusal(res)).toMatchObject({
      status: 422, law: "ADR-0003:transition-provenance", rules: ["transition-provenance-required"],
    });
  });

  it("REFUTE — counter-evidence, then RFT and SUP in ONE write; RFT alone is an illegal state", async () => {
    const w = await world("refute");
    const c = await w.claim("91 is prime", "a divisor d of 91 with 1 < d < 91");

    expect(refusal(await w.patchClaim(c.id, { qualityStatus: "RFT" }))).toMatchObject({
      status: 422, law: "ADR-0003:claim-state-legality", rules: ["claim-state-legality"], action: "correct_field",
    });
    expect(refusal(await w.patchClaim(c.id, { qualityStatus: "RFT", lifecyclePhase: "SUP" }))).toMatchObject({
      law: "C2", rules: ["claim-evidence-law"], action: "add_evidence",
      remediation: { acceptableEvidenceTypes: ["E:CTR"] },
    });
    const counter = await w.evidence(c.id, { supports: false, kind: "witness", evidenceType: "E:CTR", note: "7 × 13 = 91" });
    expect(counter.status, counter.raw).toBe(201);
    const refuted = await w.patchClaim(c.id, { qualityStatus: "RFT", lifecyclePhase: "SUP" });
    expect(refuted.status, refuted.raw).toBe(200);
    expect(refuted.body).toMatchObject({ qualityStatus: "RFT", lifecyclePhase: "SUP", lifecycleStatus: "refuted" });

    // Terminal: the correction of a refutation is a new claim.
    expect(refusal(await w.patchClaim(c.id, { qualityStatus: "OPN" }))).toMatchObject({
      law: "ADR-0003:claim-transition-matrix", rules: ["claim-transition-matrix"], action: "abandon",
    });
  });

  it("an uncertified negative is reported by the sweep until it carries a certificate", async () => {
    const w = await world("certificate");
    const bare = await w.claim("some odd n < 10 is perfect", "an exhaustive check of odd n < 10 finding none");
    const certified = await w.claim("some odd n < 20 is perfect", "an exhaustive check of odd n < 20 finding none");
    const bareEvidence = await w.evidence(bare.id, { supports: false, kind: "enumeration", evidenceType: "E:CTR" });
    const certifiedEvidence = await w.evidence(certified.id, {
      supports: false, kind: "enumeration", evidenceType: "E:CTR",
      certificateRef: "covering log: every odd n < 20", certificateManifestRoot: "e".repeat(64),
    });
    expect(certifiedEvidence.status, certifiedEvidence.raw).toBe(201);

    const report = (await w.send("POST", `/problems/${w.P}/sweep`, {})).body;
    expect(report.uncertifiedNegatives).toEqual([bareEvidence.body.id]);
  });

  it("DERIVE — a justification set promotes nothing; the claim's own E:DRV evidence does", async () => {
    const w = await world("derive");
    const fs = await w.session();
    const premise = await w.claim("17 is prime", "a divisor d of 17 with 1 < d < 17");
    await w.prove(premise.id);
    const goal = await w.claim("17 has exactly two positive divisors", "a third positive divisor of 17");

    expect((await w.dispose(fs, premise.id)).status).toBe(201);
    const set = await w.send("POST", "/justification-sets", {
      problemId: w.P, claimId: goal.id, members: [premise.id], frameSessionId: fs,
    });
    expect(set.status, set.raw).toBe(201);

    // The set records WHY; it is not evidence, and the gate says so.
    expect(refusal(await w.patchClaim(goal.id, { qualityStatus: "DRV" }))).toMatchObject({
      law: "C2", rules: ["claim-evidence-law"], action: "add_evidence",
    });
    expect((await w.evidence(goal.id, { evidenceType: "E:DRV", note: "from the premise, by definition" })).status).toBe(201);
    const derived = await w.patchClaim(goal.id, { qualityStatus: "DRV" });
    expect(derived.status, derived.raw).toBe(200);
    expect(derived.body.qualityStatus).toBe("DRV");
    // VRF additionally needs a recorded verification — derivation alone stops at DRV.
    expect(refusal(await w.patchClaim(goal.id, { qualityStatus: "VRF" }))).toMatchObject({
      rules: ["claim-verification-record"], action: "record_verification",
    });
  });

  it("VOID — needs a note, is terminal, and demotes at the NEXT SWEEP, not at the write", async () => {
    const w = await world("void");
    const fs = await w.session();
    const premise = await w.claim("23 is prime", "a divisor d of 23 with 1 < d < 23");
    const evidenceId = await w.prove(premise.id);
    const goal = await w.claim("23 has exactly two positive divisors", "a third positive divisor of 23");
    await w.dispose(fs, premise.id);
    await w.send("POST", "/justification-sets", { problemId: w.P, claimId: goal.id, members: [premise.id], frameSessionId: fs });
    await w.evidence(goal.id, { evidenceType: "E:DRV" });
    expect((await w.patchClaim(goal.id, { qualityStatus: "DRV" })).status).toBe(200);

    expect(refusal(await w.send("PATCH", `/evidence/${evidenceId}`, { lifecycle: "voided" }))).toMatchObject({
      law: "ADR-0011:evidence-lifecycle", rules: ["evidence-void-note-required"], action: "correct_field",
    });
    const voided = await w.send("PATCH", `/evidence/${evidenceId}`, {
      lifecycle: "voided", voidNote: "harness bug: off-by-one in the divisor loop, found on rerun",
    });
    expect(voided.status, voided.raw).toBe(200);
    expect(refusal(await w.send("PATCH", `/evidence/${evidenceId}`, { lifecycle: "valid" }))).toMatchObject({
      rules: ["evidence-void-terminal"], action: "abandon",
    });

    // Still VRF: voiding marks the claim dirty, the sweep is what demotes it.
    expect((await w.send("GET", `/claims/${premise.id}`)).body).toMatchObject({ qualityStatus: "VRF", dirty: true });

    const sweep = (await w.send("POST", `/problems/${w.P}/sweep`, { frameSessionId: fs })).body;
    expect(sweep.demotions).toEqual([{ claimId: premise.id, from: "VRF", to: "OPN", causes: [evidenceId] }]);
    // `contested` is the demoted claims, reopened in the sweeping session.
    expect(sweep.contested).toEqual([premise.id]);
    // The dependent is untouched: its premise is unsupported, not refuted, and
    // the default pass only collapses sets that reach a refuted/superseded claim.
    expect((await w.send("GET", `/claims/${goal.id}`)).body.qualityStatus).toBe("DRV");

    // The weakest-link cap is opt-in: DRV needs every member of some set at VRF or DRV.
    const capped = (await w.send("POST", `/problems/${w.P}/sweep`, { frameSessionId: fs, weakestLink: true })).body;
    expect(capped.demotions).toEqual([{ claimId: goal.id, from: "DRV", to: "OPN", causes: [premise.id] }]);
  });

  it("a refuted premise collapses its dependents on the DEFAULT sweep", async () => {
    const w = await world("collapse");
    const fs = await w.session();
    const premise = await w.claim("37 is composite", "an exhaustive trial division of 37 finding no divisor");
    const goal = await w.claim("37 has a divisor between 2 and 6", "a check of 2..6 finding none divides 37");
    await w.dispose(fs, premise.id);
    await w.send("POST", "/justification-sets", { problemId: w.P, claimId: goal.id, members: [premise.id], frameSessionId: fs });
    await w.evidence(goal.id, { evidenceType: "E:DRV" });
    expect((await w.patchClaim(goal.id, { qualityStatus: "DRV" })).status).toBe(200);

    await w.evidence(premise.id, { supports: false, kind: "enumeration", evidenceType: "E:CTR", note: "none of 2..6 divides 37" });
    expect((await w.patchClaim(premise.id, { qualityStatus: "RFT", lifecyclePhase: "SUP" })).status).toBe(200);

    const sweep = (await w.send("POST", `/problems/${w.P}/sweep`, { frameSessionId: fs })).body;
    expect(sweep.demotions).toEqual([{ claimId: goal.id, from: "DRV", to: "OPN", causes: [premise.id] }]);
    expect(sweep.contested).toEqual([goal.id]);
  });

  it("SUPERSEDE — a proved claim is never rewritten downward; it is replaced", async () => {
    const w = await world("supersede");
    const old = await w.claim("F returns 42 for X at commit abc123", "a run at abc123 returning another value");
    await w.prove(old.id, "E:CMP");
    expect(refusal(await w.patchClaim(old.id, { qualityStatus: "ASR" }))).toMatchObject({
      law: "ADR-0003:claim-transition-matrix", action: "supersede_instead", remediation: { claimId: old.id },
    });
    const successor = await w.claim("F returns 43 for X at commit def456", "a run at def456 returning another value");
    const superseded = await w.patchClaim(old.id, {
      lifecyclePhase: "SUP", supersededBy: successor.id, supersessionReason: "context replaced: def456",
    });
    expect(superseded.status, superseded.raw).toBe(200);
    // The old claim keeps its proof — it was never false about abc123.
    expect(superseded.body).toMatchObject({ qualityStatus: "VRF", lifecyclePhase: "SUP", lifecycleStatus: "superseded" });
  });

  it("CITE — a citation is unread until receipted, and cited evidence is graded `cited`", async () => {
    const w = await world("cite");
    const c = await w.claim("a^p ≡ a (mod p) for prime p", "a prime p and an integer a with a^p ≢ a (mod p)");
    const work = (await w.send("POST", "/works", { kind: "book", title: "An Introduction to the Theory of Numbers", language: "en" })).body;
    const citation = await w.send("POST", "/citations", {
      problemId: w.P, citingClaimId: c.id, citedWorkId: work.id, kind: "supports",
    });
    expect(citation.status, citation.raw).toBe(201);
    expect((await w.send("POST", `/problems/${w.P}/sweep`, {})).body.unreadCitations).toBe(1);
    expect((await w.send("PATCH", `/citations/${citation.body.id}`, { readAt: iso })).status).toBe(200);
    expect((await w.send("POST", `/problems/${w.P}/sweep`, {})).body.unreadCitations).toBe(0);

    const ref = await w.evidence(c.id, { kind: "citation", evidenceType: "E:REF", workId: work.id, locator: "Theorem 71" });
    expect(ref.body.strength).toBe("cited");
    expect((await w.patchClaim(c.id, { qualityStatus: "RCL" })).status).toBe(200);
  });

  it("a claim that declares minStrength refuses weaker support", async () => {
    const w = await world("strength");
    const c = await w.claim("the bound is tight", "an instance beating the bound", { minStrength: "witnessed" });
    expect((await w.evidence(c.id, { kind: "computation", evidenceType: "E:CMP" })).body.strength).toBe("checked");
    await w.verification(c.id);
    expect(refusal(await w.patchClaim(c.id, { qualityStatus: "VRF" }))).toMatchObject({
      law: "ADR-0011:evidence-strength", rules: ["min-strength-not-met"], action: "raise_strength",
      remediation: { minStrength: "witnessed" },
    });
  });

  it("`measured` evidence must bind its environment", async () => {
    const w = await world("measured");
    const c = await w.claim("the search finishes in under a minute", "a run exceeding a minute on the bound host");
    expect(refusal(await w.evidence(c.id, { kind: "computation", evidenceType: "E:CMP", strength: "measured" }))).toMatchObject({
      law: "ADR-0011:evidence-strength", rules: ["evidence-strength-environment"], action: "correct_field",
    });
    const bound = await w.evidence(c.id, {
      kind: "computation", evidenceType: "E:CMP", strength: "measured", environment: { host: "ci-runner-4", budget: "60s" },
    });
    expect(bound.status, bound.raw).toBe(201);
  });

  it("CONTRADICT — quarantines both sides, blocks premises, and resolving moves NO status", async () => {
    const w = await world("contradict");
    const fs = await w.session();
    const x = await w.claim("every term is at most 10", "a term exceeding 10");
    await w.prove(x.id);
    const y = await w.claim("some term equals 12", "an exhaustive listing whose maximum is below 12");
    const goal = await w.claim("the sum of the first 3 terms is at most 30", "three leading terms summing above 30");
    await w.dispose(fs, x.id);

    const edge = await w.send("POST", "/claim-relationships", {
      problemId: w.P, fromClaimId: y.id, toClaimId: x.id, type: "contradicts",
    });
    expect(edge.status, edge.raw).toBe(201);
    expect((await w.send("GET", `/claims/${x.id}`)).body.quarantined).toBe(true);
    expect((await w.send("GET", `/claims/${y.id}`)).body.quarantined).toBe(true);

    const lean = () =>
      w.send("POST", "/justification-sets", { problemId: w.P, claimId: goal.id, members: [x.id], frameSessionId: fs });
    expect(refusal(await lean())).toMatchObject({
      law: "VISION:contradiction", rules: ["conflict-quarantine"], action: "resolve_conflict",
    });

    const resolved = await w.send("POST", `/claim-relationships/${edge.body.id}/resolve-conflict`, {
      resolution: "scope-repair", note: "x was established for the first 100 terms only",
    });
    expect(resolved.status, resolved.raw).toBe(200);
    // Resolution lifts the quarantine and records the outcome. It refutes,
    // supersedes and rescopes NOTHING — those are the agent's own next writes.
    expect((await w.send("GET", `/claims/${x.id}`)).body).toMatchObject({ quarantined: false, qualityStatus: "VRF" });
    expect((await w.send("GET", `/claims/${y.id}`)).body).toMatchObject({ quarantined: false, qualityStatus: "ASR" });
    expect((await lean()).status).toBe(201);

    expect(
      refusal(await w.send("POST", `/claim-relationships/${edge.body.id}/resolve-conflict`, { resolution: "refutation" })),
    ).toMatchObject({ law: "VISION:contradiction", rules: ["conflict-already-resolved"], action: "abandon" });
  });

  it("LEAN — no session, an unreviewed premise and a contested premise are three different refusals", async () => {
    const w = await world("lean");
    const fs = await w.session();
    const premise = await w.claim("lemma A holds", "a counterexample to lemma A");
    const goal = await w.claim("theorem B holds", "a counterexample to theorem B");
    const edge = (extra: Record<string, unknown>) =>
      w.send("POST", "/claim-relationships", {
        problemId: w.P, fromClaimId: goal.id, toClaimId: premise.id, type: "depends_on", ...extra,
      });

    const undeclared = refusal(await edge({}));
    expect(undeclared).toMatchObject({ law: "VISION:methodic-doubt", rules: ["session-required"], action: "dispose_claim" });
    expect(undeclared.remediation.frameSessionId).toBeUndefined();

    const unreviewed = refusal(await edge({ frameSessionId: fs }));
    expect(unreviewed).toMatchObject({ rules: ["use-forces-disposition"], action: "dispose_claim" });
    expect(unreviewed.remediation).toMatchObject({ frameSessionId: fs, claimIds: [premise.id], disposition: "accepted" });

    // `contested` is a disposition, and it is not `accepted`.
    const contested = await w.dispose(fs, premise.id, "contested");
    expect(contested.status).toBe(201);
    expect(refusal(await edge({ frameSessionId: fs })).rules).toEqual(["use-forces-disposition"]);

    // One assessment per (session, claim): changing your mind is a PATCH.
    const again = refusal(await w.dispose(fs, premise.id, "accepted"));
    expect(again).toMatchObject({ status: 409, code: "ER:DUP", action: "use_existing" });
    expect(again.remediation.id).toBe(contested.body.id);
    const changed = await w.send("PATCH", `/session-assessments/${contested.body.id}`, {
      disposition: "accepted", rationale: "re-read step 3; it holds",
    });
    expect(changed.status, changed.raw).toBe(200);

    const written = await edge({ frameSessionId: fs });
    expect(written.status, written.raw).toBe(201);
    expect(written.body.frameSessionId).toBe(fs);
  });

  it("a justification cycle cannot be written", async () => {
    const w = await world("cycle");
    const fs = await w.session();
    const a = await w.claim("claim a", "a counterexample to a");
    const b = await w.claim("claim b", "a counterexample to b");
    await w.dispose(fs, a.id);
    await w.dispose(fs, b.id);
    const set = (claimId: string, member: string) =>
      w.send("POST", "/justification-sets", { problemId: w.P, claimId, members: [member], frameSessionId: fs });
    expect((await set(b.id, a.id)).status).toBe(201);
    expect(refusal(await set(a.id, b.id))).toMatchObject({ law: "C5", rules: ["justification-acyclic"], action: "abandon" });
  });

  it("recording the same claim twice returns the existing one", async () => {
    const w = await world("duplicate");
    const first = await w.claim("29 is prime", "a divisor d of 29 with 1 < d < 29");
    const second = await w.send("POST", "/claims", {
      problemId: w.P, agentId: w.A, statement: "29 is prime", domainContext: "number theory",
      kind: "empirical", falsifier: "a divisor d of 29 with 1 < d < 29",
    });
    expect(refusal(second)).toMatchObject({ status: 409, code: "ER:DUP", action: "use_existing", remediation: { id: first.id } });
  });

  it("a falsifier that restates its claim is refused at admission", async () => {
    const w = await world("falsifier");
    const res = await w.send("POST", "/claims", {
      problemId: w.P, agentId: w.A, statement: "31 is prime", domainContext: "number theory",
      kind: "empirical", falsifier: "31 is prime",
    });
    expect(refusal(res)).toMatchObject({
      status: 422, law: "ADR-0011:falsifier-admission", rules: ["falsifier-admission"], action: "correct_field",
    });
  });

  it("ATTEMPT — a trial that discharges a direction moves both frontier views; a failure must carry an insight", async () => {
    const w = await world("attempt");
    const fs = await w.session();
    const construction = (
      await w.send("POST", "/constructions", {
        problemId: w.P, name: "sieve", inputSpec: "n", outputSpec: "the primes up to n", method: "sieve of Eratosthenes", coverage: "n ≤ 100",
      })
    ).body;
    const direction = await w.send("POST", "/directions", {
      problemId: w.P, directionId: "D-sieve", constructionId: construction.id, status: "FR:UNT", label: "sieve up to 100",
    });
    expect(direction.status, direction.raw).toBe(201);

    const trial = (extra: Record<string, unknown>) =>
      w.send("POST", "/trials", {
        problemId: w.P, agentId: w.A, frameSessionId: fs, timestamp: iso,
        strategy: { type: "ST:SEA", description: "exhaustive trial division", basis: "SB:HEU", novelty: "NV:NEW" },
        execution: {
          stepsCompleted: 1, stepsTotal: 1, haltedReason: "HR:CMP",
          steps: [{ index: 0, action: "enumerate candidates", status: "DRV", evidence: "E:CMP" }],
        },
        ...extra,
      });

    // Failure is information: a TO:FAL trial must say how it failed and what it taught.
    const failedBare = await trial({ outcome: "TO:FAL" });
    expect(failedBare.status, failedBare.raw).toBe(422);
    const failed = await trial({
      outcome: "TO:FAL",
      failureMode: { code: "FM:CPX", fault: "Strategy", detail: "orbit count grows as n^4" },
      insights: [{
        id: "I-1", type: "IN:BND", scope: "IS:FAM", confidence: "E:CMP",
        statement: "no candidate exists below 100", actionable: true,
      }],
    });
    expect(failed.status, failed.raw).toBe(201);

    const solved = await trial({
      outcome: "TO:SOL", discharges: "D-sieve",
      canaries: [
        { name: "accepts 13", direction: "accept", passed: true },
        { name: "rejects 15", direction: "reject", passed: true },
      ],
    });
    expect(solved.status, solved.raw).toBe(201);

    const frontier = (await w.send("GET", `/problems/${w.P}/frontier`)).body;
    expect(frontier.directionFrontier).toEqual([
      expect.objectContaining({ directionId: "D-sieve", status: "FR:SOL", storedStatus: "FR:UNT", drift: true }),
    ]);
    expect(frontier.frontier).toEqual([expect.objectContaining({ strategy: construction.id, status: "FR:SOL" })]);

    // Evidence that names its run is not reported as unlinked.
    const c = await w.claim("there are 25 primes below 100", "a recount giving another total");
    await w.evidence(c.id, { kind: "computation", evidenceType: "E:CMP", trialId: solved.body.id });
    const sweep = (await w.send("POST", `/problems/${w.P}/sweep`, { frameSessionId: fs })).body;
    expect(sweep.unlinkedExecutionEvidence).toEqual([]);
    // The solved trial's two-direction battery is complete and reported nowhere;
    // the failed trial recorded none, and the sweep says so.
    expect(sweep.canaryBatteries).toEqual({ absent: [failed.body.id], incomplete: [], failing: [] });
  });

  it("CLOSE — refused across a VRF×CTD claim, then recorded with a verdict, a reason and a handoff", async () => {
    const w = await world("close");
    const fs = await w.session();
    const c = await w.claim("the map is 4-colourable", "a planar map needing five colours");
    await w.prove(c.id);
    expect((await w.patchClaim(c.id, { lifecyclePhase: "CTD" })).status).toBe(200);

    const close = { verdict: "V:UNA", terminationReason: "TM-5", changeCondition: "a certificate for the negative case" };
    expect(refusal(await w.send("PATCH", `/frame-sessions/${fs}`, close))).toMatchObject({
      status: 422, law: "FRAME:session-boundary", rules: ["session-boundary-stability"],
    });
    expect((await w.patchClaim(c.id, { lifecyclePhase: "ACT" })).status).toBe(200);

    const resumption = await w.send("POST", "/resumptions", {
      problemId: w.P, nextAction: "extend the search to n ≤ 1000",
      promising: ["D-sieve"], dead: [], untried: ["D-reduction"], doNotRepeat: ["hand enumeration"],
    });
    expect(resumption.status, resumption.raw).toBe(201);

    const closed = await w.send("PATCH", `/frame-sessions/${fs}`, close);
    expect(closed.status, closed.raw).toBe(200);
    expect(closed.body).toMatchObject({ verdict: "V:UNA", terminationReason: "TM-5" });

    // The next session picks the handoff up by id.
    const next = await w.send("POST", "/frame-sessions", {
      problemId: w.P, agentId: w.A, formalizationLevel: "FL-2", startedAt: iso, resumptionId: resumption.body.id,
    });
    expect(next.status, next.raw).toBe(201);
    expect(next.body.resumptionId).toBe(resumption.body.id);
  });

  it("the PROBLEM verdict is gated separately from the session's", async () => {
    const w = await world("verdict");
    expect(refusal(await w.send("PATCH", `/problems/${w.P}`, { problemVerdict: "V:SOL", verdictConfidence: 1 }))).toMatchObject({
      status: 422, law: "FRAME:problem-verdict", action: "correct_field",
    });
  });

  it("an obstruction is a barrier or a bypass, never both", async () => {
    const w = await world("obstruction");
    const construction = (
      await w.send("POST", "/constructions", {
        problemId: w.P, name: "circulant core", inputSpec: "order n", outputSpec: "H(n)", method: "circulant search", coverage: "n ≤ 100",
      })
    ).body;
    const obstruction = (extra: Record<string, unknown>) =>
      w.send("POST", "/obstructions", {
        problemId: w.P, kind: "Computational", description: "orbit count grows as n^4",
        formalStatement: "cost(n) = Θ(n^4)", severity: "Partial", blocks: [construction.id], ...extra,
      });
    const barrier = await obstruction({});
    expect(barrier.status, barrier.raw).toBe(201);
    // A Partial barrier blocks the construction it names; a Blocking one kills it.
    expect((await w.send("GET", `/problems/${w.P}/frontier`)).body.frontier).toEqual([
      expect.objectContaining({ strategy: construction.id, status: "FR:BLK", basis: [barrier.body.id] }),
    ]);
    expect(refusal(await obstruction({ severity: "Bypass" }))).toMatchObject({
      status: 422, law: "ADR-0008:grounded-obstruction-triage", rules: ["obstruction-triage"],
    });
  });

  it("a second session announcing the same work is told who holds it — and may write anyway", async () => {
    const w = await world("lease");
    const mine = await w.session();
    const theirs = await w.session();
    const c = await w.claim("the search space is finite", "an infinite family of candidates");
    const lease = (frameSessionId: string) =>
      w.send("POST", "/leases", {
        problemId: w.P, subjectType: "claim", subjectId: c.id, frameSessionId, ttlSeconds: 600, note: "level-7 search",
      });
    expect((await lease(mine)).status).toBe(201);
    expect(refusal(await lease(theirs))).toMatchObject({
      status: 409, code: "ER:LSE", rules: ["lease-held"], action: "wait_retry", remediation: { retryAfter: 600 },
    });
    // Advisory: the claim is still writable by the session that was refused the lease.
    expect((await w.patchClaim(c.id, { qualityStatus: "CNJ" })).status).toBe(200);
  });
});

// The skill's "What the gates do not check" section is a list of things the API
// ACCEPTS. Each is pinned here for one reason: the day a gate closes one of
// these gaps, this suite fails and the skill is corrected, instead of going on
// warning agents about a hole that no longer exists.
describe("what the FRAME skill says the gates do not check", () => {
  it("a cited-only claim reaches VRF once a verification row exists", async () => {
    const w = await world("cited-vrf");
    const c = await w.claim("the four colour theorem holds", "a planar map needing five colours");
    await w.evidence(c.id, { kind: "citation", evidenceType: "E:REF", locator: "p. 1" });
    await w.verification(c.id);
    expect((await w.patchClaim(c.id, { qualityStatus: "VRF" })).status).toBe(200);
  });

  it("RCL is accepted with no citation at all", async () => {
    const w = await world("bare-rcl");
    const c = await w.claim("the Riemann zeta function has a pole at 1", "a finite value of zeta at 1");
    expect((await w.patchClaim(c.id, { qualityStatus: "RCL" })).status).toBe(200);
  });

  it("E:CMP evidence is admitted without naming a run — only the sweep reports it", async () => {
    const w = await world("unlinked");
    const c = await w.claim("there are 168 primes below 1000", "a recount giving another total");
    const ev = await w.evidence(c.id, { kind: "computation", evidenceType: "E:CMP" });
    expect(ev.status).toBe(201);
    expect((await w.send("POST", `/problems/${w.P}/sweep`, {})).body.unlinkedExecutionEvidence).toEqual([ev.body.id]);
  });

  it("a session may close V:SOL having proved nothing, across a quarantine, and still be written to", async () => {
    const w = await world("ungated-close");
    const fs = await w.session();
    const x = await w.claim("the limit is 2", "a computed limit other than 2");
    const y = await w.claim("the limit is 3", "a computed limit other than 3");
    await w.send("POST", "/claim-relationships", { problemId: w.P, fromClaimId: x.id, toClaimId: y.id, type: "contradicts" });
    expect((await w.send("GET", `/claims/${x.id}`)).body.quarantined).toBe(true);

    const closed = await w.send("PATCH", `/frame-sessions/${fs}`, { verdict: "V:SOL", terminationReason: "TM-1" });
    expect(closed.status, closed.raw).toBe(200);
    // The problem's own verdict did not follow: that one IS gated.
    expect((await w.send("GET", `/problems/${w.P}`)).body.problemVerdict).toBe("V:UNA");
    expect((await w.dispose(fs, x.id, "contested")).status).toBe(201);
  });
});
