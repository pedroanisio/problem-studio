import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

/**
 * Guard for the environment/wiring soundness checker (`make doctor`).
 *
 * Every assertion below is negative-first: a guard that only ever runs against a
 * healthy repo proves nothing about whether it can detect the defect it claims
 * to detect. Each check gets a synthetic root where the defect is real, so a
 * regression that neuters the check fails here rather than passing silently.
 */

const GUARD = "../../scripts/check-environment.mjs";
const roots: string[] = [];

function scratchRoot(name: string): string {
  const root = path.join(tmpdir(), `problem-studio-env-${name}-${process.hrtime.bigint()}`);
  mkdirSync(root, { recursive: true });
  roots.push(root);
  return root;
}

afterEach(() => {
  while (roots.length > 0) rmSync(roots.pop() as string, { recursive: true, force: true });
});

describe("environment soundness guard", () => {
  it("is exposed as a package verification script and a make target", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { scripts?: Record<string, string> };
    expect(pkg.scripts?.["check:env"]).toBe("node scripts/check-environment.mjs");

    const makefile = readFileSync("Makefile", "utf8");
    expect(makefile).toMatch(/^doctor:\n\t\$\(NPM\) run check:env$/m);
  });

  it("passes against this repository", async () => {
    const { checkEnvironment } = await import(GUARD);
    const report = checkEnvironment(process.cwd());

    const failed = report.checks.filter((check: { ok: boolean }) => !check.ok);
    expect(failed, failed.map((c: { name: string; detail: string }) => `${c.name}: ${c.detail}`).join("\n")).toEqual([]);
    expect(report.ok).toBe(true);
  });

  it("covers every soundness dimension the doctor claims to cover", async () => {
    const { checkEnvironment } = await import(GUARD);
    const report = checkEnvironment(process.cwd());

    expect(report.checks.map((check: { name: string }) => check.name)).toEqual([
      "node-engine-declared",
      "runtime-majors-agree",
      "lockfile-in-sync",
      "dependencies-installed",
      "env-reads-declared",
      "env-declarations-used",
      "env-example-holds-no-secrets",
      "dotenv-hygiene",
      "verify-mirrors-ci",
      "make-scripts-exist",
      "make-help-honest",
      "readmes-reference-disclaimer",
      "optional-tooling",
    ]);
  });

  it("treats optional tooling as informational, never fatal", async () => {
    const { checkOptionalTooling } = await import(GUARD);
    const check = checkOptionalTooling();

    expect(check.severity).toBe("info");
    expect(check.ok).toBe(true);
    expect(check.detail).toContain("git:");
  });

  describe("toolchain", () => {
    it("rejects a missing engines.node declaration", async () => {
      const { checkNodeEngine } = await import(GUARD);
      const root = scratchRoot("engines");
      writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "x" }));

      expect(checkNodeEngine(root)).toMatchObject({ ok: false, name: "node-engine-declared" });
    });

    it("rejects a running Node below the declared floor", async () => {
      const { checkNodeEngine } = await import(GUARD);
      const root = scratchRoot("engines-floor");
      writeFileSync(path.join(root, "package.json"), JSON.stringify({ engines: { node: ">=22" } }));

      expect(checkNodeEngine(root, "v18.20.0")).toMatchObject({ ok: false });
      expect(checkNodeEngine(root, "v22.1.0")).toMatchObject({ ok: true });
    });

    it("rejects a running Node above a declared ceiling", async () => {
      const { checkNodeEngine } = await import(GUARD);
      const root = scratchRoot("engines-ceiling");
      writeFileSync(path.join(root, "package.json"), JSON.stringify({ engines: { node: ">=22 <24" } }));

      expect(checkNodeEngine(root, "v24.14.0")).toMatchObject({ ok: false });
      expect(checkNodeEngine(root, "v23.0.0")).toMatchObject({ ok: true });
    });

    it("detects a Node major split between the shipped image and CI", async () => {
      const { checkRuntimeMajorsAgree } = await import(GUARD);
      const root = scratchRoot("majors");
      mkdirSync(path.join(root, ".github", "workflows"), { recursive: true });
      writeFileSync(path.join(root, "package.json"), JSON.stringify({ engines: { node: ">=22" } }));
      writeFileSync(path.join(root, "Dockerfile"), "FROM node:22-alpine AS build\n");
      writeFileSync(path.join(root, ".github/workflows/ci.yml"), 'node-version: "24"\n');

      expect(checkRuntimeMajorsAgree(root)).toMatchObject({ ok: false, name: "runtime-majors-agree" });

      writeFileSync(path.join(root, ".github/workflows/ci.yml"), 'node-version: "22"\n');
      expect(checkRuntimeMajorsAgree(root)).toMatchObject({ ok: true });
    });

    it("detects a shipped image older than the declared engines floor", async () => {
      const { checkRuntimeMajorsAgree } = await import(GUARD);
      const root = scratchRoot("majors-floor");
      mkdirSync(path.join(root, ".github", "workflows"), { recursive: true });
      writeFileSync(path.join(root, "package.json"), JSON.stringify({ engines: { node: ">=22" } }));
      writeFileSync(path.join(root, "Dockerfile"), "FROM node:20-alpine\n");
      writeFileSync(path.join(root, ".github/workflows/ci.yml"), 'node-version: "20"\n');

      expect(checkRuntimeMajorsAgree(root)).toMatchObject({ ok: false });
    });
  });

  describe("dependencies", () => {
    const lockRoot = (name: string, pkg: unknown, lock: unknown) => {
      const root = scratchRoot(name);
      writeFileSync(path.join(root, "package.json"), JSON.stringify(pkg));
      writeFileSync(path.join(root, "package-lock.json"), JSON.stringify(lock));
      return root;
    };

    it("detects a dependency range edited without reinstalling", async () => {
      const { checkLockfileInSync } = await import(GUARD);
      const root = lockRoot(
        "lock-range",
        { version: "1.0.0", dependencies: { zod: "^4.1.12" } },
        { version: "1.0.0", packages: { "": { version: "1.0.0", dependencies: { zod: "^3.0.0" } } } },
      );

      expect(checkLockfileInSync(root)).toMatchObject({ ok: false, name: "lockfile-in-sync" });
    });

    it("detects a version bump the lockfile never picked up", async () => {
      const { checkLockfileInSync } = await import(GUARD);
      const root = lockRoot(
        "lock-version",
        { version: "3.1.1", dependencies: {} },
        { version: "3.0.1", packages: { "": { version: "3.0.1", dependencies: {} } } },
      );

      expect(checkLockfileInSync(root)).toMatchObject({ ok: false });
    });

    it("detects a locked dependency that package.json no longer declares", async () => {
      const { checkLockfileInSync } = await import(GUARD);
      const root = lockRoot(
        "lock-orphan",
        { version: "1.0.0", dependencies: {} },
        { version: "1.0.0", packages: { "": { version: "1.0.0", dependencies: { zod: "^4.1.12" } } } },
      );

      expect(checkLockfileInSync(root)).toMatchObject({ ok: false });
    });

    it("detects an uninstalled dependency", async () => {
      const { checkDependenciesInstalled } = await import(GUARD);
      const root = scratchRoot("installed");
      writeFileSync(path.join(root, "package.json"), JSON.stringify({ dependencies: { zod: "^4.1.12" } }));
      mkdirSync(path.join(root, "node_modules"), { recursive: true });

      expect(checkDependenciesInstalled(root)).toMatchObject({ ok: false, name: "dependencies-installed" });
    });
  });

  describe("environment contract", () => {
    function envRoot(name: string, envExample: string, srcFile = "export const noop = true;") {
      const root = scratchRoot(name);
      mkdirSync(path.join(root, "src", "generated"), { recursive: true });
      writeFileSync(path.join(root, ".env.example"), envExample);
      writeFileSync(path.join(root, "src", "generated", "config.ts"), srcFile);
      return root;
    }

    it("detects an env var the code reads but .env.example never declares", async () => {
      const { checkEnvReadsDeclared } = await import(GUARD);
      const root = envRoot("env-undeclared", "PORT=8080\n", "export const u = process.env.UNDECLARED_URL;");

      const check = checkEnvReadsDeclared(root);
      expect(check.ok).toBe(false);
      expect(check.detail).toContain("UNDECLARED_URL");
    });

    it("accepts dynamic reads written as process.env['NAME']", async () => {
      const { checkEnvReadsDeclared } = await import(GUARD);
      const root = envRoot("env-dynamic", "PORT=8080\n", 'export const p = process.env["PORT"];');

      expect(checkEnvReadsDeclared(root)).toMatchObject({ ok: true });
    });

    it("detects a declared knob that configures nothing", async () => {
      const { checkEnvDeclarationsUsed } = await import(GUARD);
      const root = envRoot("env-phantom", "PORT=8080\nPHANTOM_KNOB=1\n", "export const p = process.env.PORT;");

      const check = checkEnvDeclarationsUsed(root);
      expect(check.ok).toBe(false);
      expect(check.detail).toContain("PHANTOM_KNOB");
      expect(check.detail).not.toContain("PORT");
    });

    it("counts infrastructure references as real usage", async () => {
      const { checkEnvDeclarationsUsed } = await import(GUARD);
      const root = envRoot("env-compose", "FUSEKI_URL=\n");
      writeFileSync(path.join(root, "docker-compose.yml"), "services:\n  app:\n    environment:\n      FUSEKI_URL: http://fuseki:3030\n");

      expect(checkEnvDeclarationsUsed(root)).toMatchObject({ ok: true });
    });

    it("detects a credential value committed in .env.example", async () => {
      const { checkEnvExampleHoldsNoSecrets } = await import(GUARD);
      const root = envRoot("env-secret-value", "FUSEKI_PASSWORD=hunter2 # secret — admin password\n");

      const check = checkEnvExampleHoldsNoSecrets(root);
      expect(check.ok).toBe(false);
      expect(check.detail).toContain("FUSEKI_PASSWORD");
    });

    it("detects a credential-shaped key that is not marked secret", async () => {
      const { checkEnvExampleHoldsNoSecrets } = await import(GUARD);
      const root = envRoot("env-unmarked", "PII_ENCRYPTION_KEY_BASE64= # 32-byte AES-GCM key\n");

      const check = checkEnvExampleHoldsNoSecrets(root);
      expect(check.ok).toBe(false);
      expect(check.detail).toContain("credential-shaped");
    });

    it("accepts a non-credential key with a value", async () => {
      const { checkEnvExampleHoldsNoSecrets } = await import(GUARD);
      const root = envRoot("env-plain", "PORT=8080\nLOG_LEVEL=info\n");

      expect(checkEnvExampleHoldsNoSecrets(root)).toMatchObject({ ok: true });
    });

    it("parses KEY=VALUE with trailing comments and reports malformed lines", async () => {
      const { parseEnvFile } = await import(GUARD);
      const parsed = parseEnvFile("# lead\nPORT=8080 # the port\nEMPTY=\nBROKEN\n");

      expect(parsed).toEqual([
        { key: "PORT", value: "8080", comment: "the port", raw: "PORT=8080 # the port", line: 2 },
        { key: "EMPTY", value: "", comment: "", raw: "EMPTY=", line: 3 },
        { key: undefined, raw: "BROKEN", line: 4 },
      ]);
    });

    it("passes when no local .env exists (the CI case)", async () => {
      const { checkDotenvHygiene } = await import(GUARD);
      const root = scratchRoot("dotenv-absent");

      expect(checkDotenvHygiene(root)).toMatchObject({ ok: true });
    });

    it("detects a tracked .env", async () => {
      const { checkDotenvHygiene } = await import(GUARD);
      const root = scratchRoot("dotenv-tracked");
      const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "ignore" });
      git("init", "-q");
      git("config", "user.email", "guard@test.local");
      git("config", "user.name", "guard");
      writeFileSync(path.join(root, ".env"), "DATABASE_URL=postgres://user:pw@host/db\n");
      git("add", ".env");
      git("commit", "-qm", "leak");

      const check = checkDotenvHygiene(root);
      expect(check.ok).toBe(false);
      expect(check.detail).toContain("TRACKED");
    });

    it("detects an unparseable .env line", async () => {
      const { checkDotenvHygiene } = await import(GUARD);
      const root = scratchRoot("dotenv-malformed");
      writeFileSync(path.join(root, ".env"), "PORT=8080\nNOT_AN_ASSIGNMENT\n");

      const check = checkDotenvHygiene(root);
      expect(check.ok).toBe(false);
      expect(check.detail).toContain("unparseable");
    });
  });

  describe("repo wiring", () => {
    function makeRoot(name: string, makefile: string, ci: string) {
      const root = scratchRoot(name);
      mkdirSync(path.join(root, ".github", "workflows"), { recursive: true });
      writeFileSync(path.join(root, "Makefile"), makefile);
      writeFileSync(path.join(root, ".github/workflows/ci.yml"), ci);
      return root;
    }

    it("extracts npm script invocations from shell text", async () => {
      const { npmScriptsIn } = await import(GUARD);
      const found = npmScriptsIn("npm ci\nnpm run check:frame-owl\nnpm test\nnpm run build\n");

      expect([...found].sort()).toEqual(["build", "check:frame-owl", "test"]);
    });

    it("detects a CI gate that `make verify` cannot reproduce", async () => {
      const { checkVerifyMirrorsCi } = await import(GUARD);
      const root = makeRoot(
        "mirror-ci-only",
        "verify:\n\tnpm run build\n",
        "steps:\n  - run: npm ci\n  - run: npm run build\n  - run: npm run lint\n",
      );

      const check = checkVerifyMirrorsCi(root);
      expect(check.ok).toBe(false);
      expect(check.detail).toContain("CI gates missing from `make verify`: lint");
    });

    it("detects a local gate CI does not run", async () => {
      const { checkVerifyMirrorsCi } = await import(GUARD);
      const root = makeRoot(
        "mirror-local-only",
        "verify:\n\tnpm run build\n\tnpm run lint\n",
        "steps:\n  - run: npm ci\n  - run: npm run build\n",
      );

      const check = checkVerifyMirrorsCi(root);
      expect(check.ok).toBe(false);
      expect(check.detail).toContain("`make verify` gates CI does not run: lint");
    });

    it("resolves gates through the $(NPM) variable and prerequisite chain", async () => {
      const { checkVerifyMirrorsCi } = await import(GUARD);
      const root = makeRoot(
        "mirror-indirect",
        "NPM ?= npm\nverify: build lint\n\t@echo done\nbuild:\n\t$(NPM) run build\nlint:\n\t$(NPM) run lint\n",
        "steps:\n  - run: npm ci\n  - run: npm run build\n  - run: npm run lint\n",
      );

      expect(checkVerifyMirrorsCi(root)).toMatchObject({ ok: true });
    });

    it("detects a Makefile target calling a deleted npm script", async () => {
      const { checkMakeScriptsExist } = await import(GUARD);
      const root = scratchRoot("make-scripts");
      writeFileSync(path.join(root, "Makefile"), "NPM ?= npm\ncheck:\n\t$(NPM) run check:deleted\n");
      writeFileSync(path.join(root, "package.json"), JSON.stringify({ scripts: { build: "tsc" } }));

      const check = checkMakeScriptsExist(root);
      expect(check.ok).toBe(false);
      expect(check.detail).toContain("check:deleted");
    });

    it("detects an undocumented target, a phantom help entry, and a non-phony target", async () => {
      const { checkMakeHelpHonest } = await import(GUARD);

      const undocumented = scratchRoot("help-undocumented");
      writeFileSync(path.join(undocumented, "Makefile"), ".PHONY: build secret\n## build: compile\nbuild:\n\t@true\nsecret:\n\t@true\n");
      expect(checkMakeHelpHonest(undocumented).detail).toContain("absent from `make help`: secret");

      const phantom = scratchRoot("help-phantom");
      writeFileSync(path.join(phantom, "Makefile"), ".PHONY: build\n## build: compile\n## ghost: not a real target\nbuild:\n\t@true\n");
      expect(checkMakeHelpHonest(phantom).detail).toContain("non-existent targets: ghost");

      const notPhony = scratchRoot("help-phony");
      writeFileSync(path.join(notPhony, "Makefile"), ".PHONY: build\n## build: compile\nbuild:\n\t@true\n## dist: package\ndist:\n\t@true\n");
      expect(checkMakeHelpHonest(notPhony).detail).toContain("missing from .PHONY: dist");
    });

    it("exempts underscore-prefixed internal targets from documentation", async () => {
      const { checkMakeHelpHonest } = await import(GUARD);
      const root = scratchRoot("help-internal");
      writeFileSync(path.join(root, "Makefile"), ".PHONY: build _rm\n## build: compile\nbuild:\n\t@true\n_rm:\n\t@true\n");

      expect(checkMakeHelpHonest(root)).toMatchObject({ ok: true });
    });

    it("detects a README missing the mandated DISCLAIMER.md reference", async () => {
      const { checkReadmesReferenceDisclaimer } = await import(GUARD);
      const root = scratchRoot("disclaimer");
      mkdirSync(path.join(root, "docs"), { recursive: true });
      writeFileSync(path.join(root, "README.md"), "# Root\n\nSee [DISCLAIMER.md](./DISCLAIMER.md).\n");
      writeFileSync(path.join(root, "docs", "README.md"), "# Docs\n\nNo disclaimer here.\n");

      const check = checkReadmesReferenceDisclaimer(root);
      expect(check.ok).toBe(false);
      expect(check.detail).toContain(path.join("docs", "README.md"));
    });
  });
});
