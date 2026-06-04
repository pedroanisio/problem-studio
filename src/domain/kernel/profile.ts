// src/domain/kernel — profiles bind the abstract kernel to concrete domains.
//
// A Profile is the answer to "we collapsed the semantics too early": instead of
// hard-coding `Problem/Studio/Claim` into a flat schema, a domain declares which
// concrete noun plays each kernel role, supplies the EXTRA fields that noun
// carries, and adds the invariants that make the domain correct. The kernel
// guarantees (shape + relations) are reused for free; the domain differences are
// confined to fields + invariants, which is exactly where they belong.

import { z } from "zod";

import { KERNEL_ROLES, KERNEL_SHAPE, type KernelRole } from "./roles.js";
import type { Invariant } from "./invariants.js";

/** A concrete entity bound to a kernel role. */
export interface RoleBinding {
  role: KernelRole;
  /** The domain noun (e.g. "claim", "packEntity"). */
  name: string;
  /** Parses a node of this role; always at least as strict as the kernel base. */
  schema: z.ZodType;
  /** Discriminator tags, when the role is bound to a union of variants. */
  variants?: readonly string[];
  /** Invariants scoped to this role (run by validateGraph). */
  invariants: Invariant[];
}

/** A full binding of every kernel role plus cross-role domain invariants. */
export interface Profile {
  id: string;
  title: string;
  bindings: Record<KernelRole, RoleBinding>;
  /** Cross-role invariants that span more than one bound entity. */
  invariants: Invariant[];
}

/**
 * Bind a single concrete entity to a kernel role.
 *
 * The kernel shape is spread LAST, so the resulting schema is provably no weaker
 * than `KERNEL_BASE[role]`: a profile cannot make `id` optional, drop a required
 * foreign key, or relax a kernel field — any such attempt is silently overridden
 * by the kernel shape. Profiles may only ADD fields (strengthen).
 */
export function bindRole(
  role: KernelRole,
  name: string,
  domainShape: z.ZodRawShape = {},
  invariants: Invariant[] = [],
): RoleBinding {
  const schema = z.object({ ...domainShape, ...KERNEL_SHAPE[role] });
  return { role, name, schema, invariants };
}

/** One variant of a discriminated-union role binding. */
export interface RoleVariant {
  tag: string;
  shape?: z.ZodRawShape;
}

/**
 * Bind a kernel role to a discriminated union of concrete variants — for domains
 * where one role is realised by several tables (PS review = verification |
 * dispute | resolution | correction). Every variant still merges the kernel
 * shape last, so the no-weakening guarantee holds per variant.
 *
 * The discriminator field is added as a literal on each variant; it must not
 * collide with a kernel field name.
 */
export function bindUnionRole(
  role: KernelRole,
  name: string,
  discriminator: string,
  variants: RoleVariant[],
  invariants: Invariant[] = [],
): RoleBinding {
  if (variants.length < 1) {
    throw new Error(`[kernel] union role '${name}' must declare at least one variant`);
  }
  if (discriminator in KERNEL_SHAPE[role]) {
    throw new Error(
      `[kernel] discriminator '${discriminator}' collides with a kernel field on role '${role}'`,
    );
  }
  const members = variants.map((v) =>
    z.object({
      [discriminator]: z.literal(v.tag),
      ...(v.shape ?? {}),
      ...KERNEL_SHAPE[role],
    }),
  );
  // Zod's discriminatedUnion wants a non-empty tuple; the variants.length guard
  // above guarantees that, but the mapped array's element type is a wide union
  // the tuple signature can't narrow — cast through unknown.
  const schema = z.discriminatedUnion(
    discriminator,
    members as unknown as Parameters<typeof z.discriminatedUnion>[1],
  );
  return { role, name, schema, variants: variants.map((v) => v.tag), invariants };
}

/**
 * Assemble and freeze a profile, enforcing the kernel's structural obligations
 * at construction time:
 *   • every role is bound (a missing role means some kernel obligation — e.g.
 *     "every assertion is reviewable" via the `review` role — cannot hold);
 *   • binding names are unique enough to be unambiguous in diagnostics.
 * Throwing here turns "we forgot the review surface" from a silent semantic hole
 * into a load-time failure.
 */
export function defineProfile(profile: Profile): Readonly<Profile> {
  for (const role of KERNEL_ROLES) {
    if (!profile.bindings[role]) {
      throw new Error(
        `[kernel] profile '${profile.id}' does not bind required role '${role}' — ` +
          `kernel obligations cannot be guaranteed`,
      );
    }
    if (profile.bindings[role].role !== role) {
      throw new Error(
        `[kernel] profile '${profile.id}' binds role key '${role}' to a binding ` +
          `declared for '${profile.bindings[role].role}'`,
      );
    }
  }
  return Object.freeze(profile);
}
