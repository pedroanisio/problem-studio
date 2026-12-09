/**
 * Live end-to-end assertion for ADR-0005 resolvable evidence.
 *
 * Runs against a DEPLOYED studio (default http://127.0.0.1:8086) whose
 * environment has real source-system hooks (DOC_RAY_MCP_URL/DOC_RAY_MCP_TOKEN
 * or DOC_RAY_URL, and SCRAPPER_URL). Everything it touches is real: it
 * provisions a tenant + API key through the admin control plane, creates
 * Problem → Work → Quotation rows, then drives POST /quotations/{id}/resolve
 * against the live doc-ray and scrapper services and asserts the full
 * Verification-Law contract: match verdicts, span digests, quotation stamps,
 * and the minted GT-4 gate records.
 *
 * Legs:
 *   1. doc-ray   — quotation body = a verbatim sentence from a real document;
 *                  expects match=true and a GT-4 gate record.
 *   2. scrapper  — quotation body = verbatim text from a real capture;
 *                  expects match=true and a GT-4 gate record.
 *   3. mismatch  — quotation body absent from the doc-ray span;
 *                  expects match=false recorded as honestly as a match.
 *
 * Configuration (env):
 *   STUDIO_URL                 target studio (default http://127.0.0.1:8086)
 *   AUTH_ACCESS_TOKEN_SECRET   HMAC secret for the ops token (default: the
 *                              docker-compose local-dev default)
 *   E2E_DOCRAY_DOCUMENT_ID     doc-ray document id
 *   E2E_DOCRAY_FROM/TO         ordinal range (defaults 10..12)
 *   E2E_DOCRAY_QUOTE           verbatim sentence expected inside that span
 *   E2E_SCRAPPER_CONTENT_ID    scrapper content id
 *   E2E_SCRAPPER_QUOTE         verbatim text expected inside that capture
 *
 * Exit code contract: 0 = every assertion held; 1 = an assertion failed;
 * 2 = environment/setup failure (target unreachable, provisioning failed).
 */
import { createHmac } from "node:crypto";

const STUDIO_URL = (process.env["STUDIO_URL"] ?? "http://127.0.0.1:8086").replace(/\/$/, "");
// No fallback: a committed default is public, and the server refuses to boot
// with one. Load the secret `make env` generated:  set -a; . ./.env; set +a
const AUTH_SECRET = process.env["AUTH_ACCESS_TOKEN_SECRET"] ?? "";
if (!AUTH_SECRET) {
  console.error("AUTH_ACCESS_TOKEN_SECRET is not set. Load it from .env first:  set -a; . ./.env; set +a");
  process.exit(2);
}

const DOCRAY_DOCUMENT_ID = process.env["E2E_DOCRAY_DOCUMENT_ID"] ?? "1de98afd-8033-419a-8bb9-497118b8d0d3";
const DOCRAY_FROM = Number(process.env["E2E_DOCRAY_FROM"] ?? 10);
const DOCRAY_TO = Number(process.env["E2E_DOCRAY_TO"] ?? 12);
const DOCRAY_QUOTE =
  process.env["E2E_DOCRAY_QUOTE"] ??
  "The end goal of this obsession is discovering a new, more simple, more perfect, more timeless form of expression.";
const SCRAPPER_CONTENT_ID = process.env["E2E_SCRAPPER_CONTENT_ID"] ?? "5682";
const SCRAPPER_QUOTE =
  process.env["E2E_SCRAPPER_QUOTE"] ??
  "This domain is for use in documentation examples without needing permission.";

let failures = 0;
function check(label: string, ok: boolean, detail?: unknown): void {
  if (ok) {
    console.log(`  ✓ ${label}`);
  } else {
    failures += 1;
    console.error(`  ✗ ${label}${detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`);
  }
}

function opsToken(): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: "e2e-live-resolve",
      role: "ops_admin",
      exp: Math.floor(Date.now() / 1000) + 15 * 60,
    }),
  ).toString("base64url");
  const sig = createHmac("sha256", AUTH_SECRET).update(`local.${payload}`).digest("hex");
  return `local.${payload}.${sig}`;
}

interface Ctx {
  headers: Record<string, string>;
}

async function request(
  method: string,
  path: string,
  ctx: Ctx,
  body?: unknown,
): Promise<{ status: number; json: any }> {
  // Only claim a JSON content-type when there is a body — Fastify 400s an
  // empty body under an application/json content-type.
  const response = await fetch(`${STUDIO_URL}${path}`, {
    method,
    headers: body === undefined ? ctx.headers : { "content-type": "application/json", ...ctx.headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await response.text();
  let json: any = null;
  try {
    json = text === "" ? null : JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: response.status, json };
}

async function must(
  method: string,
  path: string,
  ctx: Ctx,
  body: unknown,
  expected: number,
): Promise<any> {
  const { status, json } = await request(method, path, ctx, body);
  if (status !== expected) {
    console.error(`SETUP FAILURE: ${method} ${path} → HTTP ${status} (expected ${expected})`);
    console.error(JSON.stringify(json).slice(0, 600));
    process.exit(2);
  }
  return json;
}

async function resolveLeg(
  name: string,
  tenant: Ctx,
  quotationId: string,
  expectMatch: boolean,
  expectedRefPrefix: string,
): Promise<void> {
  console.log(`\nLeg: ${name}`);
  const { status, json } = await request("POST", `/quotations/${quotationId}/resolve`, tenant);
  check("resolve returns 200", status === 200, { status, body: json });
  if (status !== 200) return;
  check("match verdict", json.match === expectMatch, json);
  check("quotationId echoes", json.quotationId === quotationId);
  check("digest is a sha256 hex", /^[0-9a-f]{64}$/.test(String(json.digest)));
  check("resolvedAt is an ISO timestamp", !Number.isNaN(Date.parse(String(json.resolvedAt))));
  check("gateRecordId minted", typeof json.gateRecordId === "string" && json.gateRecordId.length > 0);

  // The quotation must carry the server-set stamp (and, per the v3.1.0
  // serialization contract, no null-valued keys).
  const quotation = await must("GET", `/quotations/${quotationId}`, tenant, undefined, 200);
  check("quotation.resolvedMatch stamped", quotation.resolvedMatch === expectMatch, quotation.resolvedMatch);
  check("quotation.resolvedDigest = response digest", quotation.resolvedDigest === json.digest);
  check("no null-valued keys on the quotation read", Object.values(quotation).every((v) => v !== null));

  // The GT-4 gate record is the Verification-Law artifact: gate ⊥ tool axes.
  const gate = await must("GET", `/gate-records/${json.gateRecordId}`, tenant, undefined, 200);
  check("gate = GT-4", gate.gate === "GT-4", gate.gate);
  check("tool = TL:STO", gate.tool === "TL:STO", gate.tool);
  check("producesEvidence = E:REF", gate.producesEvidence === "E:REF", gate.producesEvidence);
  check(
    `gate query cites the span ref (${expectedRefPrefix}…)`,
    typeof gate.query === "string" && gate.query.startsWith(expectedRefPrefix),
    gate.query,
  );
  // The gate result stores an abbreviated span digest (first 12 hex chars) —
  // the full digest lives on the quotation stamp asserted above.
  check(
    `gate result records ${expectMatch ? "match" : "mismatch"} + span digest prefix`,
    typeof gate.result === "string" &&
      gate.result.startsWith(expectMatch ? "match" : "mismatch") &&
      gate.result.includes(String(json.digest).slice(0, 12)),
    gate.result,
  );
}

async function main(): Promise<void> {
  console.log(`Target: ${STUDIO_URL}`);

  // 0. The target must be the live composed studio.
  const health = await fetch(`${STUDIO_URL}/openapi.json`, { signal: AbortSignal.timeout(5_000) }).catch(
    () => null,
  );
  if (!health || !health.ok) {
    console.error(`SETUP FAILURE: ${STUDIO_URL}/openapi.json unreachable — is the composed stack up?`);
    process.exit(2);
  }
  const spec = (await health.json()) as { info?: { version?: string } };
  console.log(`Studio API version: ${spec.info?.version ?? "unknown"}`);

  // 1. Provision a fresh tenant + API key through the real admin control plane.
  const ops: Ctx = { headers: { authorization: `Bearer ${opsToken()}` } };
  const tenantId = `e2e-resolve-${Date.now()}`;
  await must("POST", "/admin/tenants", ops, { id: tenantId, name: `E2E resolve ${tenantId}` }, 201);
  const issued = await must("POST", `/admin/tenants/${tenantId}/api-keys`, ops, { label: "e2e-live-resolve" }, 201);
  if (typeof issued.key !== "string") {
    console.error("SETUP FAILURE: api-key issuance returned no raw key");
    process.exit(2);
  }
  const tenant: Ctx = { headers: { "x-api-key": issued.key } };
  console.log(`Tenant provisioned: ${tenantId}`);

  // 2. Real prerequisite rows.
  const problem = await must(
    "POST",
    "/problems",
    tenant,
    {
      title: "E2E: resolvable evidence live loop",
      domain: "meta/integration",
      target: "Prove the quotation→source resolution loop against live doc-ray (MCP) and scrapper (REST).",
    },
    201,
  );
  const docRayWork = await must(
    "POST",
    "/works",
    tenant,
    { kind: "book", title: "Principles of Logo Design (doc-ray corpus)", language: "en" },
    201,
  );
  const scrapperWork = await must(
    "POST",
    "/works",
    tenant,
    { kind: "website", title: "Example Domain (scrapper capture)", language: "en", url: "https://example.com/" },
    201,
  );

  const mkQuotation = (workId: string, body: string, sourceLocator: unknown, note: string) =>
    must(
      "POST",
      "/quotations",
      tenant,
      {
        problemId: problem.id,
        workId,
        locator: note,
        body,
        bodyLanguage: "en",
        sourceLocator,
      },
      201,
    );

  const docRayLocator = {
    system: "doc-ray",
    documentId: DOCRAY_DOCUMENT_ID,
    ordinalStart: DOCRAY_FROM,
    ordinalEnd: DOCRAY_TO,
  };
  const qDocRay = await mkQuotation(docRayWork.id, DOCRAY_QUOTE, docRayLocator, `doc-ray ordinals ${DOCRAY_FROM}-${DOCRAY_TO}`);
  const qScrapper = await mkQuotation(
    scrapperWork.id,
    SCRAPPER_QUOTE,
    { system: "scrapper", captureId: SCRAPPER_CONTENT_ID, url: "https://example.com/" },
    `scrapper content ${SCRAPPER_CONTENT_ID}`,
  );
  const qMismatch = await mkQuotation(
    docRayWork.id,
    "These words were never written in the cited span and must not match.",
    docRayLocator,
    "mismatch control",
  );

  // 3. The three legs.
  await resolveLeg(
    "doc-ray over MCP (match)",
    tenant,
    qDocRay.id,
    true,
    `doc-ray:${DOCRAY_DOCUMENT_ID}#${DOCRAY_FROM}-${DOCRAY_TO}`,
  );
  await resolveLeg("scrapper REST (match)", tenant, qScrapper.id, true, `scrapper:${SCRAPPER_CONTENT_ID}`);
  await resolveLeg(
    "doc-ray over MCP (mismatch control)",
    tenant,
    qMismatch.id,
    false,
    `doc-ray:${DOCRAY_DOCUMENT_ID}#${DOCRAY_FROM}-${DOCRAY_TO}`,
  );

  // 4. Verdict.
  console.log("");
  if (failures > 0) {
    console.error(`E2E FAILED: ${failures} assertion(s) did not hold.`);
    process.exit(1);
  }
  console.log("E2E PASSED: quotation → live source → GT-4 gate record, all legs.");
}

main().catch((error: unknown) => {
  console.error(`SETUP FAILURE: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
});
