import { describe, expect, it } from "vitest";

import {
  MIN_AUTH_SECRET_LENGTH,
  PUBLIC_AUTH_SECRETS,
  PUBLIC_PII_KEYS,
  UnsafeDeploymentSecretsError,
  assertDeploymentSecrets,
  deploymentSecretProblems,
} from "../../src/application/auth/deployment-secrets.js";

const STRONG_SECRET = "s".repeat(MIN_AUTH_SECRET_LENGTH);
const GOOD_PII_KEY = Buffer.alloc(32, 9).toString("base64");
const PUBLIC_SECRET = PUBLIC_AUTH_SECRETS[0] as string;
const PUBLIC_PII_KEY = PUBLIC_PII_KEYS[0] as string;

describe("deploymentSecretProblems", () => {
  it("accepts a strong secret and a well-formed PII key in production", () => {
    expect(
      deploymentSecretProblems({
        NODE_ENV: "production",
        AUTH_ACCESS_TOKEN_SECRET: STRONG_SECRET,
        PII_ENCRYPTION_KEY_BASE64: GOOD_PII_KEY,
      }),
    ).toEqual([]);
  });

  it("does not require secrets that are not set (JWKS-only and PII-less deployments boot)", () => {
    expect(deploymentSecretProblems({ NODE_ENV: "production" })).toEqual([]);
  });

  it("refuses the formerly committed signing secret in every environment", () => {
    for (const NODE_ENV of ["production", "development", undefined]) {
      const problems = deploymentSecretProblems({ NODE_ENV, AUTH_ACCESS_TOKEN_SECRET: PUBLIC_SECRET });
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(/AUTH_ACCESS_TOKEN_SECRET is a value published in this repository/);
    }
  });

  it("refuses a short signing secret in production only", () => {
    const short = "x".repeat(MIN_AUTH_SECRET_LENGTH - 1);
    expect(deploymentSecretProblems({ NODE_ENV: "production", AUTH_ACCESS_TOKEN_SECRET: short })[0]).toMatch(
      /31 characters/,
    );
    expect(deploymentSecretProblems({ NODE_ENV: "test", AUTH_ACCESS_TOKEN_SECRET: short })).toEqual([]);
  });

  it("refuses the formerly committed PII key as the current key in every environment", () => {
    for (const NODE_ENV of ["production", "development"]) {
      const problems = deploymentSecretProblems({ NODE_ENV, PII_ENCRYPTION_KEY_BASE64: PUBLIC_PII_KEY });
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(/PII_ENCRYPTION_PREVIOUS_KEYS_BASE64/);
    }
  });

  it("accepts the formerly committed PII key as a decrypt-only previous key", () => {
    expect(
      deploymentSecretProblems({
        NODE_ENV: "production",
        PII_ENCRYPTION_KEY_BASE64: GOOD_PII_KEY,
        PII_ENCRYPTION_PREVIOUS_KEYS_BASE64: ` ${PUBLIC_PII_KEY} ,`,
      }),
    ).toEqual([]);
  });

  it("refuses a malformed current PII key in production and malformed previous keys always", () => {
    expect(
      deploymentSecretProblems({ NODE_ENV: "production", PII_ENCRYPTION_KEY_BASE64: "dG9vLXNob3J0" })[0],
    ).toMatch(/exactly 32 bytes/);
    expect(deploymentSecretProblems({ NODE_ENV: "test", PII_ENCRYPTION_KEY_BASE64: "dG9vLXNob3J0" })).toEqual([]);
    expect(
      deploymentSecretProblems({ PII_ENCRYPTION_PREVIOUS_KEYS_BASE64: `${GOOD_PII_KEY},dG9vLXNob3J0,YWJj` })[0],
    ).toMatch(/2 entries that do not decode to 32 bytes/);
  });

  it("reports every problem at once, not only the first", () => {
    expect(
      deploymentSecretProblems({
        AUTH_ACCESS_TOKEN_SECRET: PUBLIC_SECRET,
        PII_ENCRYPTION_KEY_BASE64: PUBLIC_PII_KEY,
        PII_ENCRYPTION_PREVIOUS_KEYS_BASE64: "YWJj",
      }),
    ).toHaveLength(3);
  });
});

describe("assertDeploymentSecrets", () => {
  it("throws a typed error carrying every problem", () => {
    let caught: unknown;
    try {
      assertDeploymentSecrets({ AUTH_ACCESS_TOKEN_SECRET: PUBLIC_SECRET });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(UnsafeDeploymentSecretsError);
    expect((caught as UnsafeDeploymentSecretsError).problems).toHaveLength(1);
    expect((caught as Error).message).toMatch(/^refusing to start: 1 unsafe deployment secret/);
  });

  it("returns normally when the environment is safe", () => {
    expect(() => assertDeploymentSecrets({ AUTH_ACCESS_TOKEN_SECRET: STRONG_SECRET })).not.toThrow();
  });
});
