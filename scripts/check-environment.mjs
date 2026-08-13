// Environment / wiring soundness guard — the preflight `verify` cannot perform
// on itself. Zero deps; run by `npm run check:env` (`make doctor`) and CI.
//
// `verify` proves the CODE is correct. This guard proves the things `verify`
// silently ASSUMES are true, each of which fails quietly rather than loudly:
//
//   toolchain     the Node that builds here is the Node that ships (Dockerfile
//                 == CI == engines). A major-version split is invisible until a
//                 runtime API differs in production.
//   dependencies  package-lock.json is the exact lock of package.json, and it is
//                 actually installed. A hand-edited package.json passes every
//                 test on a stale node_modules.
//   env contract  every var the code READS is declared in .env.example, and every
//                 var declared there is READ. The first direction is an undefined
//                 knob in production; the second is a documented knob that
//                 configures nothing (src/generated/config.ts carries a comment
//                 about exactly this, discovered by hand — this mechanizes it).
//   secrets       no credential value is committed in .env.example, and the real
//                 .env is untracked and ignored.
//   repo wiring   `make verify` mirrors .github/workflows/ci.yml step for step,
//                 derived from `make -n verify` rather than hand-mirrored; every
//                 npm script the Makefile calls exists; `make help` lists every
//                 target and .PHONY covers them.
//   disclaimer    CLAUDE.md's mandate that every README reference DISCLAIMER.md,
//                 which no other guard enforced.
//
// Every check is deterministic and derived from the files themselves. There is no
// hand-maintained list of expected values in here — a list would be one more
// mirror to rot, which is the failure class this guard exists to close.
//
// Checks are `error` (fatal) or `info` (reported, never fatal — optional local
// tooling whose absence only limits which targets are runnable).

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "coverage",
  ".venv",
  ".venv-studio",
  "__pycache__",
  ".doc-quarantine",
  "backups",
]);

/** Recursively collect files under `dir` whose name matches `test`. */
function filesUnder(dir, test) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(full, test));
    else if (test(entry.name)) out.push(full);
  }
  return out;
}

function read(root, rel) {
  const full = path.join(root, rel);
  return existsSync(full) ? readFileSync(full, "utf8") : undefined;
}

function readJson(root, rel) {
  const raw = read(root, rel);
  return raw === undefined ? undefined : JSON.parse(raw);
}

function ok(name, detail) {
  return { name, ok: true, severity: "error", detail };
}

function fail(name, detail) {
  return { name, ok: false, severity: "error", detail };
}

function info(name, detail) {
  return { name, ok: true, severity: "info", detail };
}

/** `>=22` / `>=22 <25` / `22.x` -> the minimum major it admits, or undefined. */
function minMajor(range) {
  const match = /(\d+)/.exec(range ?? "");
  return match ? Number(match[1]) : undefined;
}

function satisfiesMajorFloor(version, range) {
  const floor = minMajor(range);
  const actual = minMajor(version);
  if (floor === undefined || actual === undefined) return false;
  const ceiling = /<\s*(\d+)/.exec(range ?? "");
  if (ceiling && actual >= Number(ceiling[1])) return false;
  return actual >= floor;
}

// ---------------------------------------------------------------------------
// Toolchain
// ---------------------------------------------------------------------------

/**
 * package.json declares the supported Node range and the running interpreter is
 * inside it. Without `engines`, nothing in the repo states which Node it needs,
 * so no other check has a source of truth to compare against.
 */
export function checkNodeEngine(root, nodeVersion = process.version) {
  const pkg = readJson(root, "package.json");
  const range = pkg?.engines?.node;
  if (!range) {
    return fail(
      "node-engine-declared",
      "package.json declares no engines.node — the supported Node range is unstated, so nothing can verify the local, CI, and image runtimes agree",
    );
  }
  if (!satisfiesMajorFloor(nodeVersion, range)) {
    return fail(
      "node-engine-declared",
      `running Node ${nodeVersion} is outside the declared engines.node range "${range}"`,
    );
  }
  return ok("node-engine-declared", `engines.node "${range}" is declared and satisfied by ${nodeVersion}`);
}

/**
 * The Node major in the Dockerfile (what ships), in ci.yml (what proves it), and
 * the engines floor (what the repo claims) are the same number. A split here is
 * the classic "works in CI, breaks in the image" defect, and it is silent.
 */
export function checkRuntimeMajorsAgree(root) {
  const dockerfile = read(root, "Dockerfile");
  const workflow = read(root, ".github/workflows/ci.yml");
  const engines = readJson(root, "package.json")?.engines?.node;

  if (dockerfile === undefined || workflow === undefined) {
    return fail("runtime-majors-agree", "Dockerfile or .github/workflows/ci.yml is missing — the shipped runtime cannot be compared to the tested one");
  }

  const imageMajors = [...dockerfile.matchAll(/FROM\s+node:(\d+)/g)].map((m) => Number(m[1]));
  const ciMajors = [...workflow.matchAll(/node-version:\s*["']?(\d+)/g)].map((m) => Number(m[1]));

  if (imageMajors.length === 0) return fail("runtime-majors-agree", "Dockerfile pins no `FROM node:<major>` base image");
  if (ciMajors.length === 0) return fail("runtime-majors-agree", "ci.yml pins no `node-version:` for setup-node");

  const all = new Set([...imageMajors, ...ciMajors]);
  if (all.size !== 1) {
    return fail(
      "runtime-majors-agree",
      `Node major disagrees across the toolchain: Dockerfile ${[...new Set(imageMajors)].join("/")}, ci.yml ${[...new Set(ciMajors)].join("/")}`,
    );
  }

  const pinned = [...all][0];
  const floor = minMajor(engines);
  if (floor !== undefined && pinned < floor) {
    return fail(
      "runtime-majors-agree",
      `Dockerfile and ci.yml pin Node ${pinned}, below the engines.node floor "${engines}"`,
    );
  }
  return ok("runtime-majors-agree", `Dockerfile and ci.yml both pin Node ${pinned}, within engines.node "${engines}"`);
}

// ---------------------------------------------------------------------------
// Dependencies
// ---------------------------------------------------------------------------

/**
 * package-lock.json's root entry is the exact lock of package.json's declared
 * ranges. npm rewrites this on install, so a mismatch means package.json was
 * edited without installing — `npm ci` in CI then resolves a different tree than
 * the one every local test ran against.
 */
export function checkLockfileInSync(root) {
  const pkg = readJson(root, "package.json");
  const lock = readJson(root, "package-lock.json");
  if (!pkg) return fail("lockfile-in-sync", "package.json is missing");
  if (!lock) return fail("lockfile-in-sync", "package-lock.json is missing — `npm ci` cannot run reproducibly");

  const rootEntry = lock.packages?.[""];
  if (!rootEntry) return fail("lockfile-in-sync", `package-lock.json (lockfileVersion ${lock.lockfileVersion}) has no root package entry to compare`);

  const drift = [];
  for (const field of ["dependencies", "devDependencies"]) {
    const declared = pkg[field] ?? {};
    const locked = rootEntry[field] ?? {};
    for (const [name, range] of Object.entries(declared)) {
      if (!(name in locked)) drift.push(`${field}.${name} declared but absent from the lockfile`);
      else if (locked[name] !== range) drift.push(`${field}.${name} is "${range}" in package.json but "${locked[name]}" in the lockfile`);
    }
    for (const name of Object.keys(locked)) {
      if (!(name in declared)) drift.push(`${field}.${name} is locked but no longer declared in package.json`);
    }
  }
  if (lock.version !== undefined && pkg.version !== undefined && lock.version !== pkg.version) {
    drift.push(`version is "${pkg.version}" in package.json but "${lock.version}" in the lockfile`);
  }

  return drift.length === 0
    ? ok("lockfile-in-sync", `package-lock.json locks all ${Object.keys(pkg.dependencies ?? {}).length + Object.keys(pkg.devDependencies ?? {}).length} declared dependencies`)
    : fail("lockfile-in-sync", `run \`npm install\` — ${drift.join("; ")}`);
}

/** Every declared dependency is actually unpacked in node_modules. */
export function checkDependenciesInstalled(root) {
  const pkg = readJson(root, "package.json");
  if (!pkg) return fail("dependencies-installed", "package.json is missing");
  if (!existsSync(path.join(root, "node_modules"))) {
    return fail("dependencies-installed", "node_modules is absent — run `make install`");
  }
  const declared = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
  const missing = Object.keys(declared).filter((name) => !existsSync(path.join(root, "node_modules", name, "package.json")));
  return missing.length === 0
    ? ok("dependencies-installed", `all ${Object.keys(declared).length} declared dependencies are installed`)
    : fail("dependencies-installed", `run \`npm ci\` — not installed: ${missing.join(", ")}`);
}

// ---------------------------------------------------------------------------
// Environment contract
// ---------------------------------------------------------------------------

/** Parse `.env`-style text into [{ key, value, comment, line }]. */
export function parseEnvFile(text) {
  const out = [];
  text.split("\n").forEach((raw, index) => {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) return;
    const eq = line.indexOf("=");
    if (eq === -1) {
      out.push({ key: undefined, raw: line, line: index + 1 });
      return;
    }
    const key = line.slice(0, eq).trim();
    const rest = line.slice(eq + 1);
    const hash = rest.indexOf("#");
    out.push({
      key,
      value: (hash === -1 ? rest : rest.slice(0, hash)).trim(),
      comment: hash === -1 ? "" : rest.slice(hash + 1).trim(),
      raw: line,
      line: index + 1,
    });
  });
  return out;
}

/** Env vars read via `process.env.X` / `process.env["X"]` under a directory. */
export function envReads(root, dir) {
  const names = new Set();
  for (const file of filesUnder(path.join(root, dir), (n) => /\.(ts|tsx|mjs|js)$/.test(n))) {
    const source = readFileSync(file, "utf8");
    for (const m of source.matchAll(/process\.env\.([A-Z_][A-Z0-9_]*)/g)) names.add(m[1]);
    for (const m of source.matchAll(/process\.env\[\s*["']([A-Z_][A-Z0-9_]*)["']\s*\]/g)) names.add(m[1]);
  }
  return names;
}

function envExampleEntries(root) {
  const text = read(root, ".env.example");
  return text === undefined ? undefined : parseEnvFile(text).filter((e) => e.key);
}

/**
 * Every var the application reads is declared in .env.example. An undeclared read
 * is a knob nobody deploying this knows exists; it arrives as `undefined` and the
 * failure surfaces as behaviour, not as a config error.
 */
export function checkEnvReadsDeclared(root) {
  const entries = envExampleEntries(root);
  if (!entries) return fail("env-reads-declared", ".env.example is missing — the environment contract is undocumented");
  const declared = new Set(entries.map((e) => e.key));
  const undeclared = [...envReads(root, "src")].filter((name) => !declared.has(name)).sort();
  return undeclared.length === 0
    ? ok("env-reads-declared", `every env var read in src/ is declared in .env.example (${declared.size} declared)`)
    : fail("env-reads-declared", `read by src/ but undeclared in .env.example: ${undeclared.join(", ")}`);
}

/**
 * Every var .env.example declares is referenced by code or infrastructure. A
 * declared-but-unread var is a knob that configures nothing: operators set it,
 * observe no effect, and lose trust in the whole file.
 */
export function checkEnvDeclarationsUsed(root) {
  const entries = envExampleEntries(root);
  if (!entries) return fail("env-declarations-used", ".env.example is missing — the environment contract is undocumented");

  const haystacks = [
    ...filesUnder(path.join(root, "src"), (n) => /\.(ts|tsx|mjs|js)$/.test(n)),
    ...filesUnder(path.join(root, "scripts"), (n) => /\.(ts|mjs|js|py|sh)$/.test(n)),
    ...filesUnder(path.join(root, "test"), (n) => /\.(ts|mjs|js)$/.test(n)),
    ...filesUnder(path.join(root, ".github"), (n) => /\.ya?ml$/.test(n)),
    path.join(root, "Dockerfile"),
    ...readdirSync(root).filter((n) => /^docker-compose.*\.ya?ml$/.test(n)).map((n) => path.join(root, n)),
  ].filter((file) => existsSync(file));

  const corpus = haystacks.map((file) => readFileSync(file, "utf8")).join("\n");
  const unused = entries
    .map((e) => e.key)
    .filter((key) => !new RegExp(`\\b${key}\\b`).test(corpus))
    .sort();

  return unused.length === 0
    ? ok("env-declarations-used", `all ${entries.length} .env.example keys are referenced by code or infrastructure`)
    : fail("env-declarations-used", `declared in .env.example but referenced nowhere in src/, scripts/, test/, Dockerfile, compose, or CI: ${unused.join(", ")}`);
}

/**
 * .env.example carries no credential values, and every credential-shaped key is
 * marked `# secret` so the redaction rule is legible to whoever fills it in.
 */
export function checkEnvExampleHoldsNoSecrets(root) {
  const entries = envExampleEntries(root);
  if (!entries) return fail("env-example-holds-no-secrets", ".env.example is missing");

  const isCredential = (key) => /(PASSWORD|SECRET|TOKEN|CREDENTIAL)/.test(key) || /_KEY(_[A-Z0-9]+)?$/.test(key);
  const problems = [];
  for (const entry of entries) {
    const marked = /\bsecret\b/i.test(entry.comment ?? "");
    if (marked && entry.value !== "") {
      problems.push(`${entry.key} (line ${entry.line}) is marked secret but carries a value`);
    }
    if (!marked && isCredential(entry.key)) {
      problems.push(`${entry.key} (line ${entry.line}) is credential-shaped but not marked \`# secret\``);
    }
  }
  return problems.length === 0
    ? ok("env-example-holds-no-secrets", "every credential key in .env.example is marked `# secret` and left empty")
    : fail("env-example-holds-no-secrets", problems.join("; "));
}

/**
 * The real .env is ignored, untracked, and parseable. Tracking it publishes every
 * credential on this box; an unparseable line is silently dropped by the loader.
 */
export function checkDotenvHygiene(root) {
  if (!existsSync(path.join(root, ".env"))) {
    return ok("dotenv-hygiene", "no local .env present (nothing to leak)");
  }
  const problems = [];
  const git = (args) => {
    try {
      return { status: 0, out: execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }) };
    } catch (error) {
      return { status: error.status ?? 1, out: "" };
    }
  };
  if (git(["rev-parse", "--git-dir"]).status === 0) {
    if (git(["ls-files", "--error-unmatch", ".env"]).status === 0) {
      problems.push(".env is TRACKED by git — every secret in it is committed");
    }
    if (git(["check-ignore", "-q", ".env"]).status !== 0) {
      problems.push(".env is not covered by .gitignore — one `git add -A` commits it");
    }
  }
  const malformed = parseEnvFile(readFileSync(path.join(root, ".env"), "utf8")).filter((e) => !e.key);
  if (malformed.length > 0) {
    problems.push(`unparseable line(s) ${malformed.map((e) => e.line).join(", ")} (expected KEY=VALUE)`);
  }
  return problems.length === 0
    ? ok("dotenv-hygiene", ".env is present, parseable, gitignored, and untracked")
    : fail("dotenv-hygiene", problems.join("; "));
}

// ---------------------------------------------------------------------------
// Repo wiring
// ---------------------------------------------------------------------------

/** npm scripts a make recipe invokes, resolved by `make -n` (not by parsing $(NPM)). */
function scriptsInMakeTarget(root, target) {
  const out = execFileSync("make", ["-n", target], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return npmScriptsIn(out);
}

/** npm script names invoked by `npm run X` / `npm test` in a blob of shell. */
export function npmScriptsIn(text) {
  const names = new Set();
  for (const m of text.matchAll(/\bnpm\s+run\s+([\w:.-]+)/g)) names.add(m[1]);
  for (const m of text.matchAll(/\bnpm\s+(test|start)\b(?!\s*:)/g)) names.add(m[1]);
  return names;
}

/**
 * `make verify` runs exactly the npm scripts ci.yml runs. The Makefile claims to
 * mirror CI "step for step"; this derives both sides mechanically so the claim
 * cannot rot. A CI-only gate is one nobody can reproduce locally; a local-only
 * gate is one CI will not block on.
 */
export function checkVerifyMirrorsCi(root) {
  const workflow = read(root, ".github/workflows/ci.yml");
  if (workflow === undefined) return fail("verify-mirrors-ci", ".github/workflows/ci.yml is missing");
  if (!existsSync(path.join(root, "Makefile"))) return fail("verify-mirrors-ci", "Makefile is missing");

  const ciScripts = npmScriptsIn(workflow);
  let makeScripts;
  try {
    makeScripts = scriptsInMakeTarget(root, "verify");
  } catch (error) {
    return fail("verify-mirrors-ci", `\`make -n verify\` failed: ${String(error.message).trim().split("\n")[0]}`);
  }

  const ciOnly = [...ciScripts].filter((s) => !makeScripts.has(s)).sort();
  const makeOnly = [...makeScripts].filter((s) => !ciScripts.has(s)).sort();
  const problems = [];
  if (ciOnly.length > 0) problems.push(`CI gates missing from \`make verify\`: ${ciOnly.join(", ")}`);
  if (makeOnly.length > 0) problems.push(`\`make verify\` gates CI does not run: ${makeOnly.join(", ")}`);

  return problems.length === 0
    ? ok("verify-mirrors-ci", `\`make verify\` and ci.yml run the same ${ciScripts.size} gates`)
    : fail("verify-mirrors-ci", problems.join("; "));
}

/** Every npm script the Makefile calls exists — a dead call fails only on invocation. */
export function checkMakeScriptsExist(root) {
  const makefile = read(root, "Makefile");
  const pkg = readJson(root, "package.json");
  if (makefile === undefined) return fail("make-scripts-exist", "Makefile is missing");
  if (!pkg) return fail("make-scripts-exist", "package.json is missing");

  const defined = new Set(Object.keys(pkg.scripts ?? {}));
  const called = [...npmScriptsIn(makefile.replaceAll("$(NPM)", "npm"))];
  const missing = called.filter((name) => !defined.has(name)).sort();
  return missing.length === 0
    ? ok("make-scripts-exist", `all ${called.length} npm scripts invoked by the Makefile are defined in package.json`)
    : fail("make-scripts-exist", `Makefile invokes undefined npm script(s): ${missing.join(", ")}`);
}

/**
 * `make help` is complete and .PHONY covers every target. An undocumented target
 * is invisible; a non-phony one silently no-ops the day a file shares its name.
 * Targets prefixed `_` are internal by convention and exempt from documentation.
 */
export function checkMakeHelpHonest(root) {
  const makefile = read(root, "Makefile");
  if (makefile === undefined) return fail("make-help-honest", "Makefile is missing");

  const documented = new Set([...makefile.matchAll(/^##\s*([\w.-]+):/gm)].map((m) => m[1]));
  const rules = new Set(
    [...makefile.matchAll(/^([a-zA-Z_][\w.-]*)\s*:(?!=)/gm)].map((m) => m[1]).filter((name) => name !== "PHONY"),
  );
  const phonyBlock = /^\.PHONY:((?:[^\n\\]*\\\n)*[^\n]*)/m.exec(makefile);
  const phony = new Set((phonyBlock?.[1] ?? "").replace(/\\\n/g, " ").split(/\s+/).filter(Boolean));

  const problems = [];
  const undocumented = [...rules].filter((r) => !r.startsWith("_") && !documented.has(r)).sort();
  const phantom = [...documented].filter((d) => !rules.has(d)).sort();
  const notPhony = [...rules].filter((r) => !phony.has(r)).sort();
  if (undocumented.length > 0) problems.push(`targets absent from \`make help\`: ${undocumented.join(", ")}`);
  if (phantom.length > 0) problems.push(`\`make help\` documents non-existent targets: ${phantom.join(", ")}`);
  if (notPhony.length > 0) problems.push(`targets missing from .PHONY: ${notPhony.join(", ")}`);

  return problems.length === 0
    ? ok("make-help-honest", `all ${rules.size} Makefile targets are declared .PHONY and listed by \`make help\``)
    : fail("make-help-honest", problems.join("; "));
}

/** CLAUDE.md mandate: every README references DISCLAIMER.md. No other guard enforced it. */
export function checkReadmesReferenceDisclaimer(root) {
  const readmes = filesUnder(root, (n) => n === "README.md");
  if (readmes.length === 0) return fail("readmes-reference-disclaimer", "no README.md found");
  const missing = readmes
    .filter((file) => !readFileSync(file, "utf8").includes("DISCLAIMER.md"))
    .map((file) => path.relative(root, file))
    .sort();
  return missing.length === 0
    ? ok("readmes-reference-disclaimer", `all ${readmes.length} README files reference DISCLAIMER.md (CLAUDE.md mandate)`)
    : fail("readmes-reference-disclaimer", `README files missing the required DISCLAIMER.md reference: ${missing.join(", ")}`);
}

// ---------------------------------------------------------------------------
// Optional tooling — reported, never fatal.
// ---------------------------------------------------------------------------

function toolVersion(command, args) {
  try {
    return execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().split("\n")[0];
  } catch {
    return undefined;
  }
}

/**
 * Tooling `verify` does not need but individual targets do. Absence limits which
 * targets are runnable on this box; it does not make the checkout unsound, so
 * this never fails the guard.
 */
export function checkOptionalTooling() {
  const probes = [
    { name: "git", args: ["--version"], targets: "clean-audit, dotenv-hygiene" },
    { name: "docker", args: ["compose", "version"], targets: "docker-*, test-postgres-rls stack" },
    { name: "python3", args: ["--version"], targets: "scripts/generate_erd.py, scripts/seed_problems.py" },
    { name: "psql", args: ["--version"], targets: "manual Postgres inspection" },
  ];
  const results = probes.map((probe) => {
    const version = toolVersion(probe.name, probe.args);
    return `${probe.name}: ${version ?? `absent (limits ${probe.targets})`}`;
  });
  return info("optional-tooling", results.join(" | "));
}

// ---------------------------------------------------------------------------

export function checkEnvironment(root = process.cwd()) {
  const checks = [
    checkNodeEngine(root),
    checkRuntimeMajorsAgree(root),
    checkLockfileInSync(root),
    checkDependenciesInstalled(root),
    checkEnvReadsDeclared(root),
    checkEnvDeclarationsUsed(root),
    checkEnvExampleHoldsNoSecrets(root),
    checkDotenvHygiene(root),
    checkVerifyMirrorsCi(root),
    checkMakeScriptsExist(root),
    checkMakeHelpHonest(root),
    checkReadmesReferenceDisclaimer(root),
    checkOptionalTooling(),
  ];
  return { ok: checks.every((check) => check.ok || check.severity === "info"), checks };
}

function printHuman(report) {
  for (const check of report.checks) {
    const mark = check.severity === "info" ? "·" : check.ok ? "✓" : "✗";
    console.log(`${mark} ${check.name}: ${check.detail}`);
  }
  const failed = report.checks.filter((check) => !check.ok);
  console.log(
    failed.length === 0
      ? "\nenvironment sound — toolchain, dependencies, env contract, and repo wiring all agree"
      : `\n${failed.length} soundness check(s) failed — fix these before trusting \`make verify\``,
  );
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : undefined;
if (invokedPath === fileURLToPath(import.meta.url)) {
  const report = checkEnvironment(process.cwd());
  if (process.argv.includes("--json")) console.log(JSON.stringify(report, null, 2));
  else printHuman(report);
  if (!report.ok) process.exitCode = 1;
}
