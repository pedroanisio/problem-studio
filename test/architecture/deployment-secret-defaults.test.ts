// The committed stack must not be takeover-able by default.
//
// Until this guard, docker-compose.yml fell back to a committed
// AUTH_ACCESS_TOKEN_SECRET (it mints ops_admin bearers, ADR-0025) and a
// committed PII key, and published the API, Fuseki and Postgres on every
// interface. Each property below is one of those defaults, asserted from the
// files themselves so a later edit cannot quietly restore it.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { PUBLIC_AUTH_SECRETS, PUBLIC_PII_KEYS } from "../../src/application/auth/deployment-secrets.js";

const compose = readFileSync("docker-compose.yml", "utf8");
const server = readFileSync("src/generated/server.ts", "utf8");

describe("deployment secret defaults", () => {
  it("docker-compose.yml publishes every port on loopback only", () => {
    const mappings = [...compose.matchAll(/^\s*-\s*["']?([\d.:]+)["']?\s*$/gm)].map((m) => m[1] as string);
    expect(mappings.length).toBeGreaterThan(0);
    for (const mapping of mappings) expect(mapping).toMatch(/^127\.0\.0\.1:\d+:\d+$/);
  });

  it("docker-compose.yml carries no fallback for the signing secret or the PII key", () => {
    expect(compose).toMatch(/AUTH_ACCESS_TOKEN_SECRET: \$\{AUTH_ACCESS_TOKEN_SECRET:\?/);
    expect(compose).toMatch(/PII_ENCRYPTION_KEY_BASE64: \$\{PII_ENCRYPTION_KEY_BASE64:\?/);
    for (const value of [...PUBLIC_AUTH_SECRETS, ...PUBLIC_PII_KEYS]) expect(compose).not.toContain(value);
  });

  it("the server checks its secrets before migrating or listening", () => {
    const guard = server.indexOf("assertDeploymentSecrets(process.env)");
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(server.indexOf("await migrate("));
    expect(guard).toBeLessThan(server.indexOf("app.listen("));
  });
});
