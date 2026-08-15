// Finding #4 of the drift-risk map, server half: a release that signals the SDK.
//
// `frame-sdk` pins this service's contract by tag and sha, and its freshness
// tripwire compares that pin against the server's latest release. The tripwire
// skipped in the SDK's CI (no sibling checkout there) — fixed on that side — but
// the compounding half was here: nothing in this repository's release path
// produced anything for the SDK to read. A backend release was a manual prompt
// to re-pin, and a manual prompt is not a guard.
//
// `.github/workflows/release.yml` now publishes the served spec and a manifest
// in the SDK's own shape on every `v*` tag. This asserts the emitter's rules and
// that the workflow stays wired to it — a release job that quietly stops
// attaching the artifact would put the SDK back to guessing.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { buildSpecRelease, sha256 } from "../../scripts/emit-spec-release.mjs";

const WORKFLOW = ".github/workflows/release.yml";
const SPEC_BODY = JSON.stringify({ openapi: "3.1.0", info: { title: "t", version: "9.8.0" }, paths: {} });
const SOUND = { specBody: SPEC_BODY, sourceRef: "v9.8.0", packageVersion: "9.8.0", date: "2026-08-15" };

describe("the spec-release emitter's rules bite", () => {
  it("emits a manifest in the shape the SDK pins", () => {
    const { manifest, problems } = buildSpecRelease(SOUND);
    expect(problems).toBeUndefined();
    // Field order matters: the SDK writes them this way, so a re-pin against
    // this artifact should be a no-op diff rather than a reshuffle.
    expect(Object.keys(manifest)).toEqual(["specVersion", "sourceRef", "pinnedDate", "sourceSha256"]);
    expect(manifest.specVersion).toBe("9.8.0");
    expect(manifest.sourceRef).toBe("v9.8.0");
    expect(manifest.sourceSha256).toBe(sha256(SPEC_BODY));
  });

  it("REFUSES a tag that does not name the version it publishes", () => {
    // The failure this exists for: tagging v9.8.0 from a tree still at 9.7.0
    // makes the SDK's latest-tag comparison authoritative and wrong.
    const { problems } = buildSpecRelease({ ...SOUND, sourceRef: "v9.7.0" });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("does not name package.json's version");
  });

  it("refuses a spec whose info.version disagrees with package.json", () => {
    const stale = JSON.stringify({ info: { version: "9.7.0" } });
    const { problems } = buildSpecRelease({ ...SOUND, specBody: stale });
    expect(problems?.some((p) => p.includes("names a version it is not"))).toBe(true);
  });

  it("refuses a ref that is not a release tag", () => {
    const { problems } = buildSpecRelease({ ...SOUND, sourceRef: "main" });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("is not a vX.Y.Z release tag");
  });

  it("refuses a spec with no version at all", () => {
    const { problems } = buildSpecRelease({ ...SOUND, specBody: JSON.stringify({ info: {} }) });
    expect(problems?.some((p) => p.includes("declares no info.version"))).toBe(true);
  });

  it("refuses unparseable JSON rather than publishing it", () => {
    const { problems } = buildSpecRelease({ ...SOUND, specBody: "{not json" });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("not valid JSON");
  });

  it("refuses a malformed pinned date", () => {
    const { problems } = buildSpecRelease({ ...SOUND, date: "15/08/2026" });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("not YYYY-MM-DD");
  });

  it("digests the body byte-for-byte, the way the SDK does", () => {
    // The SDK computes sha256 over the body it FETCHED. Re-serializing here
    // would produce a digest nobody can reproduce from the published file.
    expect(sha256("abc")).toBe(sha256("abc"));
    expect(sha256(SPEC_BODY)).not.toBe(sha256(`${SPEC_BODY} `));
  });
});

describe("the release workflow stays wired to the emitter", () => {
  const workflow = readFileSync(WORKFLOW, "utf8");

  it("fires on release tags", () => {
    expect(workflow).toMatch(/tags:\s*\["v\*"\]/);
  });

  it("captures the SERVED spec, not the static module", () => {
    // Application modules inject their paths at registration; reading
    // openapi.ts off disk would publish a contract missing every injected route.
    expect(workflow).toContain("/openapi.json");
    expect(workflow).toContain("npm start");
  });

  it("emits the artifact through the guarded script", () => {
    expect(workflow).toContain("scripts/emit-spec-release.mjs");
    // Split so this file carries no `${{ … }}` literal of its own: the workflow
    // must pass the TAG it was triggered by, not a hardcoded version.
    expect(workflow).toMatch(/--ref=\$\{\{\s*github\.ref_name\s*\}\}/);
  });

  it("attaches both files the SDK needs", () => {
    expect(workflow).toContain("dist/spec-release/openapi.json");
    expect(workflow).toContain("dist/spec-release/spec.meta.json");
  });

  it("tells the reader how to re-pin", () => {
    // The release body is where a human learns the SDK needs bumping. It is
    // documentation, so it rots — pinned here so it rots loudly.
    expect(workflow).toContain("tools/spec-sync/sync.ts");
    expect(workflow).toMatch(/--source-ref=\$\{\{\s*github\.ref_name\s*\}\}/);
  });
});
