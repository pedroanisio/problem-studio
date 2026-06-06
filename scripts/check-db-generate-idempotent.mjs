import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const ZERO_UUID = "00000000-0000-0000-0000-000000000000";
const repoRoot = process.cwd();
const drizzleDir = path.join(repoRoot, "drizzle");
const metaDir = path.join(drizzleDir, "meta");
const journalPath = path.join(metaDir, "_journal.json");

function fail(message) {
  console.error(`[check:db-generate] ${message}`);
  process.exit(1);
}

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function directoryDigest(dir) {
  const hash = createHash("sha256");
  for (const name of readdirSync(dir).sort()) {
    const file = path.join(dir, name);
    hash.update(name);
    hash.update(readFileSync(file));
  }
  return hash.digest("hex");
}

function validateSnapshotChain() {
  const journal = readJson(journalPath);
  const journalByIdx = new Map((journal.entries ?? []).map((entry) => [entry.idx, entry]));
  const latest = journal.entries?.at(-1);
  if (!latest) fail("Drizzle journal has no entries");

  const snapshotFiles = readdirSync(metaDir)
    .filter((name) => /^\d{4}_snapshot\.json$/.test(name))
    .sort();
  if (!snapshotFiles.length) fail("Drizzle metadata has no snapshots");

  for (const snapshotFile of snapshotFiles) {
    const idx = Number(snapshotFile.slice(0, 4));
    if (!journalByIdx.has(idx)) {
      fail(`${snapshotFile} has no matching Drizzle journal entry`);
    }
  }

  const latestSnapshotName = `${String(latest.idx).padStart(4, "0")}_snapshot.json`;
  if (!existsSync(path.join(metaDir, latestSnapshotName))) {
    fail(`latest Drizzle journal entry ${latest.idx} is missing ${latestSnapshotName}`);
  }

  const ids = new Set();
  let previousId = ZERO_UUID;

  for (const snapshotName of snapshotFiles) {
    const snapshotPath = path.join(metaDir, snapshotName);
    const snapshot = readJson(snapshotPath);
    if (typeof snapshot.id !== "string" || snapshot.id.length === 0) {
      fail(`${snapshotName} has no snapshot id`);
    }
    if (ids.has(snapshot.id)) {
      fail(`${snapshotName} reuses snapshot id ${snapshot.id}`);
    }
    if (snapshot.prevId !== previousId) {
      fail(`${snapshotName} prevId ${snapshot.prevId} does not point to previous snapshot ${previousId}`);
    }
    ids.add(snapshot.id);
    previousId = snapshot.id;
  }
}

function runDrizzleGenerateInCopy() {
  const tempOut = mkdtempSync(path.join(tmpdir(), "problem-studio-drizzle-idempotency-"));
  const tempMeta = path.join(tempOut, "meta");
  cpSync(metaDir, tempMeta, { recursive: true });

  const relativeOut = path.relative(repoRoot, tempOut);
  const drizzleKitBin = path.join(repoRoot, "node_modules", "drizzle-kit", "bin.cjs");
  const before = new Set(readdirSync(tempOut));
  const beforeMetaDigest = directoryDigest(tempMeta);

  // Equivalent to: drizzle-kit generate --schema ./src/generated/db/schema.ts --out <temp> --dialect postgresql
  const result = spawnSync(process.execPath, [
    drizzleKitBin,
    "generate",
    "--schema",
    "./src/generated/db/schema.ts",
    "--out",
    relativeOut,
    "--dialect",
    "postgresql",
    "--prefix",
    "index",
    "--name",
    "idempotency_probe",
  ], {
    cwd: repoRoot,
    encoding: "utf8",
  });

  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  if (result.status !== 0) {
    rmSync(tempOut, { recursive: true, force: true });
    fail(`drizzle-kit generate failed against copied metadata:\n${output.trim()}`);
  }

  const after = readdirSync(tempOut).filter((name) => !before.has(name));
  const generatedSql = after.filter((name) => name.endsWith(".sql"));
  const afterMetaDigest = directoryDigest(tempMeta);
  rmSync(tempOut, { recursive: true, force: true });

  if (generatedSql.length > 0 || beforeMetaDigest !== afterMetaDigest) {
    fail(`db:generate is not idempotent; generated ${generatedSql.join(", ") || "metadata changes"}`);
  }
}

validateSnapshotChain();
runDrizzleGenerateInCopy();
console.log("[check:db-generate] Drizzle snapshot chain is valid and db:generate is idempotent.");
