// Per-tenant source-system config (doc_ray, scrapper) → SourceResolverOptions.
// The tenant model-config surface stores per-tenant external endpoints with the
// secret kept as an ENV VAR NAME (the API never stores or returns the secret;
// same discipline as the external-reasoning services). An ENABLED tenant row
// wins over the process-wide env hooks; absence (or enabled=false) falls back
// to env, so single-tenant deployments keep working with zero config rows.
//   - doc_ray  → the managed MCP surface: endpointUrl -> docRayMcpUrl,
//     env[apiKeyEnvVar] -> docRayMcpToken (Bearer; ADR-0005 DOC_RAY_MCP_*).
//     The GraphQL self-host hook (DOC_RAY_URL) stays env-only.
//   - scrapper → endpointUrl -> scrapperUrl; when apiKeyEnvVar is set the
//     resolved secret travels on authHeaderName (default: authorization as a
//     Bearer) — declared config is honored, never silently ignored.
import { and, eq, inArray } from "drizzle-orm";

import { currentDb } from "../../generated/db.js";
import { tenantModelConfigs } from "../../generated/db/schema.js";
import type { SourceResolverOptions } from "../../infrastructure/source-resolver.js";

const ANY = (v: unknown): any => v as any;

interface SourceConfigRow {
  service: string;
  endpointUrl: string;
  apiKeyEnvVar: string | null;
  authHeaderName: string | null;
}

function secretHeader(row: SourceConfigRow): Record<string, string> {
  if (!row.apiKeyEnvVar) return {};
  const secret = process.env[row.apiKeyEnvVar];
  if (!secret) return {};
  const headerName = row.authHeaderName?.trim() || "authorization";
  return headerName.toLowerCase() === "authorization" ? { [headerName]: `Bearer ${secret}` } : { [headerName]: secret };
}

/**
 * Load the tenant's enabled source-system configs and express them as
 * source-resolver overrides. Runs inside the request's tenant transaction.
 */
export async function tenantSourceOptions(tenantId: string): Promise<SourceResolverOptions> {
  const rows = (await ANY(currentDb())
    .select({
      service: tenantModelConfigs.service,
      endpointUrl: tenantModelConfigs.endpointUrl,
      apiKeyEnvVar: tenantModelConfigs.apiKeyEnvVar,
      authHeaderName: tenantModelConfigs.authHeaderName,
    })
    .from(tenantModelConfigs)
    .where(
      and(
        eq(tenantModelConfigs.tenantId, tenantId),
        eq(tenantModelConfigs.enabled, true),
        inArray(tenantModelConfigs.service, ["doc_ray", "scrapper"]),
      ),
    )) as SourceConfigRow[];

  const options: SourceResolverOptions = {};
  for (const row of rows) {
    if (row.service === "doc_ray") {
      options.docRayMcpUrl = row.endpointUrl;
      const secret = row.apiKeyEnvVar ? process.env[row.apiKeyEnvVar] : undefined;
      if (secret) options.docRayMcpToken = secret;
    } else if (row.service === "scrapper") {
      options.scrapperUrl = row.endpointUrl;
      const headers = secretHeader(row);
      if (Object.keys(headers).length > 0) options.scrapperHeaders = headers;
    }
  }
  return options;
}
