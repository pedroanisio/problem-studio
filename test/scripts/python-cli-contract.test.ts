import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// The two stdlib-only Python CLIs (scripts/create_problem.py,
// scripts/seed_problems.py) publish an exit-code contract in scripts/README.md:
//
//     0 success · 1 server/HTTP error · 2 bad CLI input
//
// Nothing in the TypeScript test suite executed those scripts, so the contract
// could drift silently — and it did: every `raise SystemExit("error: ...")`
// path exited 1 (Python's default for a message-carrying SystemExit) while the
// documented value for bad CLI input is 2. These tests run the real
// interpreter and assert the real process status, so the contract is enforced
// by execution rather than by prose.
//
// Every case below is offline by construction: each one fails before any
// socket is opened, so the suite stays deterministic and isolated.

const REPO_ROOT = process.cwd();
const CREATE = "scripts/create_problem.py";
const SEED = "scripts/seed_problems.py";

const EXIT_OK = 0;
const EXIT_BAD_INPUT = 2;

interface PythonRun {
  status: number;
  stdout: string;
  stderr: string;
}

/**
 * Run one of the CLIs with a scrubbed environment.
 *
 * `API_BASE_URL`, `AUTH_ACCESS_TOKEN_SECRET` and `API_KEY` are removed so the
 * result never depends on the operator's shell (a credential in the ambient
 * environment would change which branch the CLI takes).
 */
function runPython(script: string, args: string[]): PythonRun {
  const env = { ...process.env };
  delete env.API_BASE_URL;
  delete env.AUTH_ACCESS_TOKEN_SECRET;
  delete env.API_KEY;

  const result = spawnSync("python3", [script, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    env,
  });

  if (result.error) throw result.error;
  if (result.status === null) throw new Error(`${script} terminated by signal ${result.signal}`);
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

let workdir: string;

beforeAll(() => {
  workdir = mkdtempSync(join(tmpdir(), "problem-studio-cli-"));
});

afterAll(() => {
  rmSync(workdir, { recursive: true, force: true });
});

function fixture(name: string, contents: string): string {
  const path = join(workdir, name);
  writeFileSync(path, contents, "utf8");
  return path;
}

describe("create_problem.py exit-code contract", () => {
  const badInputCases: Array<[string, string[]]> = [
    ["unknown --template for --scaffold", ["--scaffold", "--template", "definitely-not-a-template"]],
    ["malformed inline JSON for a JSON field", ["--context", "notjson"]],
    ["unreadable @file for a JSON field", ["--title", "T", "--domain", "D", "--target", "G", "--context", "@/nonexistent/ctx.json"]],
    ["--from-json body that is not an object", ["--from-json", "[]"]],
    ["missing required fields", []],
  ];

  for (const [label, args] of badInputCases) {
    it(`exits ${EXIT_BAD_INPUT} on bad CLI input: ${label}`, () => {
      const run = runPython(CREATE, args);
      expect(run.status, `stderr: ${run.stderr}`).toBe(EXIT_BAD_INPUT);
      expect(run.stderr).toContain("error:");
    });
  }

  it(`exits ${EXIT_BAD_INPUT} when no credential is available`, () => {
    const run = runPython(CREATE, ["--title", "T", "--domain", "D", "--target", "G"]);
    expect(run.status, `stderr: ${run.stderr}`).toBe(EXIT_BAD_INPUT);
    expect(run.stderr).toContain("no credential");
  });

  it(`exits ${EXIT_BAD_INPUT} on an unknown flag (argparse's own usage error)`, () => {
    const run = runPython(CREATE, ["--no-such-flag"]);
    expect(run.status).toBe(EXIT_BAD_INPUT);
  });

  it(`exits ${EXIT_OK} on the offline success paths`, () => {
    expect(runPython(CREATE, ["--list-templates"]).status).toBe(EXIT_OK);
    expect(runPython(CREATE, ["--scaffold", "--template", "blank"]).status).toBe(EXIT_OK);
    expect(runPython(CREATE, ["--dry-run", "--title", "T", "--domain", "D", "--target", "G"]).status).toBe(EXIT_OK);
  });
});

describe("seed_problems.py exit-code contract", () => {
  it(`exits ${EXIT_BAD_INPUT} when the seeds file cannot be read`, () => {
    const run = runPython(SEED, ["--seeds", "/nonexistent/seeds.json"]);
    expect(run.status, `stderr: ${run.stderr}`).toBe(EXIT_BAD_INPUT);
    expect(run.stderr).toContain("error:");
  });

  it(`exits ${EXIT_BAD_INPUT} on every malformed seeds document`, () => {
    const cases: Array<[string, string]> = [
      ["not valid JSON", "notjson"],
      ["a JSON scalar", '"hello"'],
      ["an empty problems array", '{"problems": []}'],
      ["a non-object row", '{"problems": [1]}'],
    ];
    for (const [label, contents] of cases) {
      const path = fixture(`seeds-${label.replace(/\W+/g, "-")}.json`, contents);
      const run = runPython(SEED, ["--seeds", path]);
      expect(run.status, `${label} — stderr: ${run.stderr}`).toBe(EXIT_BAD_INPUT);
      expect(run.stderr).toContain("error:");
    }
  });

  it(`exits ${EXIT_BAD_INPUT} when no credential is available`, () => {
    const run = runPython(SEED, []);
    expect(run.status, `stderr: ${run.stderr}`).toBe(EXIT_BAD_INPUT);
    expect(run.stderr).toContain("no credential");
  });

  it(`exits ${EXIT_OK} on --dry-run over the bundled corpus`, () => {
    const run = runPython(SEED, ["--dry-run"]);
    expect(run.status, `stderr: ${run.stderr}`).toBe(EXIT_OK);
    expect(run.stdout).toContain("DRY RUN");
  });
});

describe("Python CLI default base URL tracks the published Docker port", () => {
  // docker-compose.yml publishes "<host>:<container>". The Python CLIs are
  // documented against the Docker stack, so their DEFAULT_BASE_URL must use the
  // HOST port — not the container port, and not the `npm run dev` port.
  function publishedHostPort(): string {
    const compose = readFileSync("docker-compose.yml", "utf8");
    // The mapping may carry a bind address ("127.0.0.1:8086:8080"); the host
    // port is the one before the container port either way.
    const mapping = compose.match(/problem_studio:[\s\S]*?ports:\s*\n\s*-\s*"(?:\d{1,3}(?:\.\d{1,3}){3}:)?(\d+):(\d+)"/);
    expect(mapping, "docker-compose.yml must publish a host port for problem_studio").toBeTruthy();
    return (mapping as RegExpMatchArray)[1];
  }

  function defaultBaseUrl(script: string): string {
    const source = readFileSync(script, "utf8");
    const match = source.match(/^DEFAULT_BASE_URL\s*=\s*"([^"]+)"/m);
    expect(match, `${script} must define DEFAULT_BASE_URL`).toBeTruthy();
    return (match as RegExpMatchArray)[1];
  }

  it("uses the compose host port in both CLIs", () => {
    const port = publishedHostPort();
    expect(defaultBaseUrl(CREATE)).toBe(`http://localhost:${port}`);
    expect(defaultBaseUrl(SEED)).toBe(`http://localhost:${port}`);
  });

  it("documents the Docker port and the dev-server port distinctly in scripts/README.md", () => {
    const port = publishedHostPort();
    const readme = readFileSync("scripts/README.md", "utf8");
    const devPort = readFileSync("src/generated/server.ts", "utf8").match(/process\.env\.PORT\s*\|\|\s*(\d+)/)?.[1];

    expect(devPort, "server.ts must define a default port").toBeTruthy();
    expect(readme).toContain(`http://localhost:${port}/healthz`);
    expect(readme).toContain(`npm run dev`);
    // The doc must name both ports, so a reader can tell the Docker stack from
    // the local dev server instead of guessing.
    expect(readme).toContain(`:${devPort}`);
    expect(readme).toContain(`:${port}`);
  });
});
