// src/domain/kernel — the verification layer.
//
/**
 * ⚠ ARCHITECTURAL CONTRACT (PALS's LAW) — INPUT IS UNVERIFIED BY DEFAULT
 *
 * A knowledge graph is assembled from untrusted sources (LLM extraction, user
 * input, cross-system imports). LLMs statistically produce errors: omissions,
 * hallucinations, partial completions, schema violations, dangling references.
 * These are properties of the model class, not exceptional conditions.
 *
 * `validateGraph` is the mandatory verification surface for the kernel. Any
 * caller that persists or acts on a graph WITHOUT routing it through
 * `validateGraph` (and checking `ok`) is introducing an architectural omission —
 * not a code bug downstream. Treat all graph input as untrusted.
 */

import type { KnowledgeGraph } from "./roles.js";
import { KERNEL_RELATIONS, KERNEL_ROLES, type GraphNode, type KernelRole } from "./roles.js";
import type { Profile } from "./profile.js";

export type Severity = "error" | "warning";

export interface InvariantViolation {
  invariantId: string;
  severity: Severity;
  role?: KernelRole;
  nodeId?: string;
  message: string;
}

/**
 * A graph-level rule. Kernel obligations and profile-specific rules share this
 * shape, so `validateGraph` runs them through one uniform loop.
 */
export interface Invariant {
  id: string;
  severity: Severity;
  description: string;
  evaluate(graph: KnowledgeGraph, profile: Profile): InvariantViolation[];
}

// ── Small helpers for invariant authors ──────────────────────────────────────

/** All nodes of a given role. */
export function nodesOf(graph: KnowledgeGraph, role: KernelRole): GraphNode[] {
  return graph.filter((n) => n.role === role);
}

/** Index every node by id (last write wins on duplicate ids — see dup check). */
export function indexById(graph: KnowledgeGraph): Map<string, GraphNode> {
  const map = new Map<string, GraphNode>();
  for (const n of graph) map.set(n.id, n);
  return map;
}

// ── Kernel obligation: referential integrity ─────────────────────────────────
// Every reference declared in KERNEL_RELATIONS must resolve to a present node of
// an allowed role. This is the kernel's foreign-key layer.

const referentialIntegrity: Invariant = {
  id: "kernel.referential_integrity",
  severity: "error",
  description: "Every kernel reference resolves to a present node of an allowed role.",
  evaluate(graph) {
    const byId = indexById(graph);
    const violations: InvariantViolation[] = [];

    for (const node of graph) {
      const relations = KERNEL_RELATIONS.filter((r) => r.from === node.role);
      for (const rel of relations) {
        const raw = node[rel.field];

        if (raw === undefined || raw === null) {
          if (rel.required) {
            violations.push({
              invariantId: this.id,
              severity: "error",
              role: node.role,
              nodeId: node.id,
              message: `${node.role} '${node.id}' is missing required reference '${rel.field}'`,
            });
          }
          continue;
        }

        const ids = rel.array ? (Array.isArray(raw) ? (raw as string[]) : [String(raw)]) : [String(raw)];

        // Resolve the allowed target role(s): a roleSelector narrows `to` to the
        // single role named by another field's value.
        let allowed: KernelRole[] = rel.to;
        if (rel.roleSelector) {
          const selected = node[rel.roleSelector];
          if (typeof selected === "string" && (rel.to as string[]).includes(selected)) {
            allowed = [selected as KernelRole];
          }
        }

        for (const targetId of ids) {
          const target = byId.get(targetId);
          if (!target) {
            violations.push({
              invariantId: this.id,
              severity: "error",
              role: node.role,
              nodeId: node.id,
              message: `${node.role} '${node.id}'.${rel.field} → '${targetId}' does not resolve to any node`,
            });
            continue;
          }
          if (!allowed.includes(target.role)) {
            violations.push({
              invariantId: this.id,
              severity: "error",
              role: node.role,
              nodeId: node.id,
              message: `${node.role} '${node.id}'.${rel.field} → '${targetId}' resolves to role '${target.role}', expected one of [${allowed.join(", ")}]`,
            });
          }
        }
      }
    }
    return violations;
  },
};

// ── Kernel obligation O1: every assertion carries provenance ─────────────────
// The defining promise of the kernel: nothing asserted floats free of a source.

const provenanceCoverage: Invariant = {
  id: "kernel.provenance_coverage",
  severity: "error",
  description: "Every assertion is referenced by at least one provenance edge.",
  evaluate(graph) {
    const provenance = nodesOf(graph, "provenance");
    const covered = new Set(provenance.map((p) => String(p.assertionId)));
    return nodesOf(graph, "assertion")
      .filter((a) => !covered.has(a.id))
      .map((a) => ({
        invariantId: this.id,
        severity: "error" as const,
        role: "assertion" as const,
        nodeId: a.id,
        message: `assertion '${a.id}' has no provenance — it must trace to a source (kernel obligation O1)`,
      }));
  },
};

// ── Kernel obligation: unique ids ─────────────────────────────────────────────

const uniqueIds: Invariant = {
  id: "kernel.unique_ids",
  severity: "error",
  description: "Node ids are unique across the graph.",
  evaluate(graph) {
    const seen = new Map<string, number>();
    for (const n of graph) seen.set(n.id, (seen.get(n.id) ?? 0) + 1);
    return [...seen.entries()]
      .filter(([, count]) => count > 1)
      .map(([id, count]) => ({
        invariantId: this.id,
        severity: "error" as const,
        nodeId: id,
        message: `id '${id}' is used by ${count} nodes`,
      }));
  },
};

/** The invariants the kernel enforces for every profile, unconditionally. */
export const KERNEL_INVARIANTS: Invariant[] = [
  uniqueIds,
  referentialIntegrity,
  provenanceCoverage,
];

// ── Verification entry point ─────────────────────────────────────────────────

export interface ValidationReport {
  /** True iff no error-severity structural failures or invariant violations. */
  ok: boolean;
  /** Per-node schema parse failures (always error severity). */
  structural: InvariantViolation[];
  /** Kernel + profile invariant violations (error or warning). */
  invariants: InvariantViolation[];
  /** Count of nodes inspected. */
  checked: number;
}

/**
 * Verify a knowledge graph against a profile. Two passes:
 *   1. STRUCTURAL — each node is parsed by its role's profile schema. A node
 *      whose role has no binding, or that fails its schema, is a structural
 *      error. This is where the kernel's "no-weakening" guarantee pays off: the
 *      schema is always at least as strict as the kernel base.
 *   2. INVARIANTS — kernel obligations, then profile-level cross-role rules,
 *      then each binding's role-scoped rules.
 *
 * See the PALS's-law contract at the top of this file: this function is the
 * verification layer, not optional post-processing.
 */
export function validateGraph(profile: Profile, graph: KnowledgeGraph): ValidationReport {
  const structural: InvariantViolation[] = [];

  for (const node of graph) {
    if (!KERNEL_ROLES.includes(node.role)) {
      structural.push({
        invariantId: "kernel.unknown_role",
        severity: "error",
        nodeId: node.id,
        message: `node '${node.id}' declares unknown role '${node.role}'`,
      });
      continue;
    }
    const binding = profile.bindings[node.role];
    const result = binding.schema.safeParse(node);
    if (!result.success) {
      for (const issue of result.error.issues) {
        const path = issue.path.length ? issue.path.join(".") : "(root)";
        structural.push({
          invariantId: "kernel.schema",
          severity: "error",
          role: node.role,
          nodeId: node.id,
          message: `${binding.name}.${path}: ${issue.message}`,
        });
      }
    }
  }

  const invariants: InvariantViolation[] = [];
  const roleInvariants = Object.values(profile.bindings).flatMap((b) => b.invariants);
  for (const inv of [...KERNEL_INVARIANTS, ...profile.invariants, ...roleInvariants]) {
    invariants.push(...inv.evaluate(graph, profile));
  }

  const hasError =
    structural.some((v) => v.severity === "error") || invariants.some((v) => v.severity === "error");

  return { ok: !hasError, structural, invariants, checked: graph.length };
}
