// src/domain/kernel — public surface.
//
// The abstract knowledge-work kernel: ten roles, their referential structure,
// a binding mechanism for concrete domains (profiles), and a verification layer.
// See roles.ts for the "why" and the no-weakening guarantee.

export {
  KERNEL_ROLES,
  KERNEL_SHAPE,
  KERNEL_BASE,
  KERNEL_RELATIONS,
  PROVENANCE_RELATIONS,
  kernelRole,
  provenanceRelation,
  type KernelRole,
  type KernelRelation,
  type GraphNode,
  type KnowledgeGraph,
} from "./roles.js";

export {
  bindRole,
  bindUnionRole,
  defineProfile,
  type Profile,
  type RoleBinding,
  type RoleVariant,
} from "./profile.js";

export {
  validateGraph,
  nodesOf,
  indexById,
  KERNEL_INVARIANTS,
  type Invariant,
  type InvariantViolation,
  type Severity,
  type ValidationReport,
} from "./invariants.js";
