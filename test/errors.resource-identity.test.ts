import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { Errors } from "../src/application/errors/factories.js";
import { handleError } from "../src/generated/problem.js";

/**
 * Batch C — a 404 must say WHICH id was not found.
 *
 * The CRUD factory raised `${entity.name} not found` with no id, no JSON
 * Pointer and no violations, and `create_or_fix_id` — unlike its sibling
 * `create_referent` — carried no fields at all. On a route addressing three
 * resources (problemId + frameSessionId + claimId) the agent could not tell
 * which one was wrong, so "create it or correct the path id" was unactionable.
 *
 * The repository already had the right shape in `frame/sweep.ts`; this makes it
 * uniform, and required by the type checker so it cannot regress.
 */

function fakeReply() {
  const state: { status?: number; headers: Record<string, string>; body?: any } = { headers: {} };
  const reply = {
    code(s: number) {
      state.status = s;
      return reply;
    },
    header(n: string, v: string) {
      state.headers[n.toLowerCase()] = v;
      return reply;
    },
    send(b: unknown) {
      state.body = b;
      return reply;
    },
  };
  return { reply: reply as any, state };
}

function envelopeFor(err: unknown) {
  const { reply, state } = fakeReply();
  handleError({ id: "req-c" } as any, reply, err);
  return state;
}

describe("C — resource 404s carry the identity that failed", () => {
  it("names the resource and the id in detail, violations and remediation", () => {
    const state = envelopeFor(Errors.notFound({ resource: "Claim", id: "claim:abc" }));

    expect(state.status).toBe(404);
    expect(state.body.code).toBe("ER:NFD");
    expect(state.body.detail).toBe("Claim 'claim:abc' not found");
    expect(state.body.violations).toEqual([
      { path: "/id", value: "claim:abc", rule: "resource-exists", expected: "Claim" },
    ]);
    expect(state.body.remediation).toEqual({
      action: "create_or_fix_id",
      resource: "Claim",
      id: "claim:abc",
    });
  });

  it("points at the parameter that was wrong when a route has several ids", () => {
    const state = envelopeFor(Errors.notFound({ resource: "FrameSession", id: "fs:1", path: "/frameSessionId" }));

    expect(state.body.violations[0].path).toBe("/frameSessionId");
    expect(state.body.violations[0].expected).toBe("FrameSession");
  });

  it("keeps the enclosing scope for a nested resource", () => {
    const state = envelopeFor(
      Errors.notFound({ resource: "ApiKey", id: "key:1", path: "/keyId", within: { resource: "Tenant", id: "t:1" } }),
    );

    expect(state.body.detail).toBe("ApiKey 'key:1' not found for Tenant 't:1'");
    expect(state.body.remediation).toMatchObject({ action: "create_or_fix_id", resource: "ApiKey", id: "key:1" });
  });

  it("has a distinct factory for a route that does not exist (not a resource)", () => {
    const state = envelopeFor(Errors.routeNotFound({ method: "GET", path: "/nope" }));

    expect(state.status).toBe(404);
    expect(state.body.code).toBe("ER:NFD");
    expect(state.body.detail).toBe("GET /nope not found");
    // No resource exists to create, so the agent is not told to create one.
    expect(state.body.remediation).toEqual({ action: "abandon" });
    expect(state.body.violations).toBeUndefined();
  });

  it("leaves no anonymous `<Entity> not found` string in the application layer", () => {
    const files: string[] = [];
    (function walk(dir: string) {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (full.endsWith(".ts")) files.push(full);
      }
    })("src");

    const offenders: string[] = [];
    for (const file of files) {
      readFileSync(file, "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (/Errors\.notFound\(\s*[`"']/.test(line)) offenders.push(`${file}:${i + 1}`);
        });
    }

    expect(offenders, `notFound() must take {resource, id}, not a bare string:\n${offenders.join("\n")}`).toEqual([]);
  });
});
