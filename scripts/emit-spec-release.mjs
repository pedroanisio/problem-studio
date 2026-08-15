#!/usr/bin/env node
// Emit the spec release artifact the SDK pins against — ADR-0032.
//
// ── THE GAP THIS CLOSES ─────────────────────────────────────────────────────
//
// `frame-sdk` pins this service's contract in `sdk-spec/spec.meta.json`
// (specVersion + sourceRef + sourceSha256) and has a tripwire that fails when
// the pin lags the server's latest release tag. That tripwire worked locally
// and SKIPPED in the SDK's own CI, because there is no `../problem-studio/.git`
// there — the guard was absent exactly where an unattended lag would happen.
//
// The other half of that finding lives here: NOTHING in this repository's
// release path signalled the SDK at all. A backend release was a manual prompt
// to re-pin, and manual prompts are the mechanism drift uses.
//
// So a release now publishes the spec and a manifest in the SDK's own shape.
// The SDK's CI can then read the latest release over the network instead of the
// filesystem, and the tripwire runs everywhere.
//
// ── WHAT THIS ASSERTS BEFORE IT WRITES ──────────────────────────────────────
//
// A release artifact that disagrees with its own tag is worse than none: it
// makes a false statement authoritative. So the tag, package.json and the
// spec's `info.version` must all name the same version, and the check happens
// at emit time, where it stops the release.
//
// Usage:
//   node scripts/emit-spec-release.mjs --spec=openapi.json --ref=v9.8.0 --out=dist/spec-release
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/** Same digest the SDK computes over the fetched body (tools/spec-sync/sync.ts). */
export function sha256(body) {
  return createHash("sha256").update(body).digest("hex");
}

/**
 * The manifest, or the reasons it must not be written.
 *
 * Pure so the rules are testable without a release: `{ manifest }` on success,
 * `{ problems }` when the three statements of the version disagree.
 */
export function buildSpecRelease({ specBody, sourceRef, packageVersion, date }) {
  const problems = [];

  let spec;
  try {
    spec = JSON.parse(specBody);
  } catch (error) {
    return { problems: [`the spec is not valid JSON (${String(error.message).split("\n")[0]})`] };
  }

  const specVersion = String(spec?.info?.version ?? "");
  if (specVersion === "") problems.push("the spec declares no info.version — nothing could pin it");
  if (specVersion !== packageVersion) {
    problems.push(
      `the spec says ${specVersion || "<none>"} and package.json says ${packageVersion}. Publishing this `
        + `would pin consumers to a contract that names a version it is not.`,
    );
  }
  if (!/^v\d+\.\d+\.\d+$/.test(sourceRef)) {
    problems.push(`the release ref "${sourceRef}" is not a vX.Y.Z release tag`);
  } else if (sourceRef !== `v${packageVersion}`) {
    problems.push(
      `the release ref "${sourceRef}" does not name package.json's version (expected v${packageVersion}). `
        + `The SDK's freshness tripwire compares its pin against the LATEST tag, so a tag that lies about `
        + `its version makes every later comparison wrong.`,
    );
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) problems.push(`the pinned date "${date}" is not YYYY-MM-DD`);

  if (problems.length > 0) return { problems };

  // Field order matches the SDK's writer so a re-pin is a no-op diff.
  return {
    manifest: {
      specVersion,
      sourceRef,
      pinnedDate: date,
      sourceSha256: sha256(specBody),
    },
  };
}

function arg(name, fallback) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit === undefined ? fallback : hit.slice(name.length + 3);
}

function main() {
  const specPath = arg("spec", "openapi.json");
  const outDir = arg("out", path.join("dist", "spec-release"));
  const sourceRef = arg("ref", "");
  const date = arg("date", new Date().toISOString().slice(0, 10));
  const packageVersion = JSON.parse(readFileSync("package.json", "utf8")).version;

  const specBody = readFileSync(specPath, "utf8");
  const { manifest, problems } = buildSpecRelease({ specBody, sourceRef, packageVersion, date });
  if (problems !== undefined) {
    console.error("[spec-release] refusing to emit:");
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
  }

  mkdirSync(outDir, { recursive: true });
  // Byte-identical copy: the SDK's sha is computed over the body it fetches, so
  // a re-serialization here would make the published digest unverifiable.
  writeFileSync(path.join(outDir, "openapi.json"), specBody);
  writeFileSync(path.join(outDir, "spec.meta.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(
    `[spec-release] ${outDir}/openapi.json + spec.meta.json — ${manifest.specVersion} @ ${manifest.sourceRef} `
      + `(sha ${manifest.sourceSha256.slice(0, 12)}…)`,
  );
}

if (import.meta.url === `file://${process.argv[1]}`) main();
