import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FORBIDDEN_PROVIDER_PACKAGES = [
  "openai",
  "@anthropic-ai/sdk",
  "anthropic",
  "langchain",
  "@langchain/",
  "llamaindex",
  "@xenova/transformers",
  "transformers",
  "cohere-ai",
  "@google/generative-ai",
  "groq-sdk",
  "mistralai",
  "ollama",
  "replicate",
  "ai",
];

const ALLOWED_MODEL_HOOK_ENV = new Set(["CANONICAL_EXTRACTOR_URL", "OWL_REASONER_URL"]);
const MODEL_ENV_RE = /process\.env\.([A-Z0-9_]+)/g;
const IMPORT_RE = /\b(?:import\s+(?:[^'"]+\s+from\s+)?|export\s+[^'"]+\s+from\s+|require\s*\(|import\s*\()\s*["']([^"']+)["']/g;
const EXTERNAL_SERVICES_DIR = "src/external-services";

function listFiles(dir, predicate, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (entry === "node_modules" || entry === "dist" || entry === "coverage" || entry === ".git") continue;
      listFiles(full, predicate, out);
    } else if (predicate(full)) {
      out.push(full);
    }
  }
  return out;
}

function packageForbidden(name) {
  return FORBIDDEN_PROVIDER_PACKAGES.some((forbidden) => {
    if (forbidden.endsWith("/")) return name.startsWith(forbidden);
    return name === forbidden;
  });
}

function importPackage(specifier) {
  if (specifier.startsWith(".") || specifier.startsWith("/") || specifier.startsWith("node:")) return undefined;
  if (specifier.startsWith("@")) return specifier.split("/").slice(0, 2).join("/");
  return specifier.split("/")[0];
}

function checkDependencies(root) {
  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}), ...(pkg.optionalDependencies ?? {}) };
  const forbidden = Object.keys(deps).filter(packageForbidden);
  return {
    name: "no-provider-sdk-dependencies",
    ok: forbidden.length === 0,
    detail: forbidden.length === 0 ? "package.json contains no embedded LLM/provider SDK dependencies" : `forbidden dependencies: ${forbidden.join(", ")}`,
  };
}

function checkImports(root) {
  const files = listFiles(path.join(root, "src"), (file) => file.endsWith(".ts"));
  const violations = [];
  for (const file of files) {
    const rel = path.relative(root, file);
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(IMPORT_RE)) {
      const pkg = importPackage(match[1]);
      if (pkg && packageForbidden(pkg)) violations.push(`${rel}: ${match[1]}`);
    }
  }
  return {
    name: "no-provider-sdk-imports",
    ok: violations.length === 0,
    detail: violations.length === 0 ? "src imports no embedded LLM/provider SDK packages" : `forbidden imports: ${violations.join(", ")}`,
  };
}

function checkEnvHooks(root) {
  const files = listFiles(path.join(root, "src"), (file) => file.endsWith(".ts"));
  const violations = [];
  for (const file of files) {
    const rel = path.relative(root, file);
    if (rel === EXTERNAL_SERVICES_DIR || rel.startsWith(`${EXTERNAL_SERVICES_DIR}${path.sep}`)) continue;
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(MODEL_ENV_RE)) {
      const envName = match[1];
      const isModelHook =
        envName.includes("EXTRACTOR") ||
        envName.includes("REASONER") ||
        envName.includes("OPENAI") ||
        envName.includes("ANTHROPIC") ||
        envName.includes("LLM") ||
        envName.includes("MODEL");
      if (isModelHook && !ALLOWED_MODEL_HOOK_ENV.has(envName)) violations.push(`${rel}: ${envName}`);
    }
  }
  return {
    name: "only-url-hooks",
    ok: violations.length === 0,
    detail:
      violations.length === 0
        ? "main backend model/service integration is configured only through CANONICAL_EXTRACTOR_URL and OWL_REASONER_URL"
        : `unexpected model hook env vars: ${violations.join(", ")}`,
  };
}

function checkExternalServicesNotMounted(root) {
  const buildApp = readFileSync(path.join(root, "src/generated/buildApp.ts"), "utf8");
  const forbidden = ["../external-services", "../../external-services", "buildCanonicalExtractorService", "buildOwlReasonerService"];
  const violations = forbidden.filter((needle) => buildApp.includes(needle));
  return {
    name: "external-services-not-mounted",
    ok: violations.length === 0,
    detail:
      violations.length === 0
        ? "external extractor/reasoner service builders are standalone and not mounted in the main backend app"
        : `main backend mounts external service code: ${violations.join(", ")}`,
  };
}

export function checkNlpArchitecture(root = process.cwd()) {
  const checks = [checkDependencies(root), checkImports(root), checkEnvHooks(root), checkExternalServicesNotMounted(root)];
  return { ok: checks.every((check) => check.ok), checks };
}

function printHuman(report) {
  for (const check of report.checks) {
    console.log(`${check.ok ? "✓" : "✗"} ${check.name}: ${check.detail}`);
  }
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : undefined;
if (invokedPath === fileURLToPath(import.meta.url)) {
  const report = checkNlpArchitecture(process.cwd());
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    printHuman(report);
  }
  if (!report.ok) process.exitCode = 1;
}
