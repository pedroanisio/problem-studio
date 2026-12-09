// scripts/init-env.mjs — the `make env` initializer that replaced the
// committed compose defaults. Pure function under test; no file I/O.
import { describe, expect, it } from "vitest";

import { PUBLIC_AUTH_SECRETS, PUBLIC_PII_KEYS } from "../../src/application/auth/deployment-secrets.js";
import * as initEnv from "../../scripts/init-env.mjs";

const completeEnv = initEnv.completeEnv as (
  text: string,
  random?: (n: number) => Buffer,
) => { text: string; changed: string[] };

const deterministic = (n: number) => Buffer.alloc(n, 1);

function envValue(text: string, key: string): string | undefined {
  const line = text.split("\n").find((l) => l.startsWith(`${key}=`));
  return line?.slice(key.length + 1);
}

describe("init-env completeEnv", () => {
  it("mirrors the published-value lists the server refuses", () => {
    expect(initEnv.PUBLIC_AUTH_SECRETS).toEqual(PUBLIC_AUTH_SECRETS);
    expect(initEnv.PUBLIC_PII_KEYS).toEqual(PUBLIC_PII_KEYS);
  });

  it("fills empty secrets from .env.example and keeps the former PII default decrypt-only", () => {
    const example = "PORT=8080\nAUTH_ACCESS_TOKEN_SECRET= # secret\nPII_ENCRYPTION_KEY_BASE64= # secret\nPII_ENCRYPTION_PREVIOUS_KEYS_BASE64= # secret\n";
    const { text, changed } = completeEnv(example, deterministic);

    expect(changed).toEqual([
      "AUTH_ACCESS_TOKEN_SECRET",
      "PII_ENCRYPTION_KEY_BASE64",
      "PII_ENCRYPTION_PREVIOUS_KEYS_BASE64",
    ]);
    expect(envValue(text, "AUTH_ACCESS_TOKEN_SECRET")).toBe(Buffer.alloc(48, 1).toString("base64url"));
    expect(Buffer.from(envValue(text, "PII_ENCRYPTION_KEY_BASE64") ?? "", "base64")).toHaveLength(32);
    expect(envValue(text, "PII_ENCRYPTION_PREVIOUS_KEYS_BASE64")).toBe(PUBLIC_PII_KEYS.join(","));
    expect(envValue(text, "PORT")).toBe("8080");
    expect(text.endsWith("\n")).toBe(true);
  });

  it("never touches secrets the operator already set", () => {
    const own = "AUTH_ACCESS_TOKEN_SECRET=my-own-very-long-secret-value-0123456789\nPII_ENCRYPTION_KEY_BASE64=" +
      Buffer.alloc(32, 5).toString("base64") + "\n";
    const { text, changed } = completeEnv(own, deterministic);
    expect(changed).toEqual([]);
    expect(text).toBe(own);
  });

  it("replaces published values and appends keys missing from the file", () => {
    const stale = `AUTH_ACCESS_TOKEN_SECRET=${PUBLIC_AUTH_SECRETS[0]}\nPII_ENCRYPTION_KEY_BASE64=${PUBLIC_PII_KEYS[0]}\n`;
    const { text, changed } = completeEnv(stale, deterministic);
    expect(changed).toContain("AUTH_ACCESS_TOKEN_SECRET");
    expect(envValue(text, "AUTH_ACCESS_TOKEN_SECRET")).not.toBe(PUBLIC_AUTH_SECRETS[0]);
    expect(envValue(text, "PII_ENCRYPTION_KEY_BASE64")).not.toBe(PUBLIC_PII_KEYS[0]);
    expect(envValue(text, "PII_ENCRYPTION_PREVIOUS_KEYS_BASE64")).toBe(PUBLIC_PII_KEYS[0]);
  });

  it("is idempotent: a second run changes nothing", () => {
    const first = completeEnv("AUTH_ACCESS_TOKEN_SECRET=\n", deterministic).text;
    const second = completeEnv(first, deterministic);
    expect(second.changed).toEqual([]);
    expect(second.text).toBe(first);
  });

  it("does not duplicate a former key already listed as previous", () => {
    const text = `PII_ENCRYPTION_KEY_BASE64=\nPII_ENCRYPTION_PREVIOUS_KEYS_BASE64=${PUBLIC_PII_KEYS[0]}\n`;
    const out = completeEnv(text, deterministic);
    expect(out.changed).toEqual(["AUTH_ACCESS_TOKEN_SECRET", "PII_ENCRYPTION_KEY_BASE64"]);
    expect(envValue(out.text, "PII_ENCRYPTION_PREVIOUS_KEYS_BASE64")).toBe(PUBLIC_PII_KEYS[0]);
  });
});
