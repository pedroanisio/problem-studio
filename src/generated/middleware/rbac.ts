// SPECFORGE:GENERATED
// Source: cross_cutting.authorization
// Spec path: /cross_cutting/authorization
// RBAC enforcement helper

import type { FastifyRequest } from "fastify";
import { DomainError } from "../errors.js";

export type AuthCombinator = "one_of" | "all_of";
export interface AuthPolicy { schemes: string[]; combinator: AuthCombinator }
export const POLICIES: Record<string, AuthPolicy> = {
  "CreateProblem": { schemes: ["bearerAuth"], combinator: "one_of" },
  "VerifyClaim": { schemes: ["bearerAuth"], combinator: "one_of" },
  "GetProblem": { schemes: ["bearerAuth"], combinator: "one_of" },
  "CreateStudio": { schemes: ["bearerAuth"], combinator: "one_of" },
  "CommitSession": { schemes: ["bearerAuth"], combinator: "one_of" },
  "ProposeClaim": { schemes: ["bearerAuth"], combinator: "one_of" },
  "SubmitClaimForVerification": { schemes: ["bearerAuth"], combinator: "one_of" },
  "ContestClaim": { schemes: ["bearerAuth"], combinator: "one_of" },
  "RefuteClaim": { schemes: ["bearerAuth"], combinator: "one_of" },
  "SupersedeClaim": { schemes: ["bearerAuth"], combinator: "one_of" },
  "RetractClaim": { schemes: ["bearerAuth"], combinator: "one_of" },
  "AskQuestion": { schemes: ["bearerAuth"], combinator: "one_of" },
  "ResolveQuestion": { schemes: ["bearerAuth"], combinator: "one_of" },
  "GetClaim": { schemes: ["bearerAuth"], combinator: "one_of" },
  "ListClaimsForProblem": { schemes: ["bearerAuth"], combinator: "one_of" },
  "ListStudiosForProblem": { schemes: ["bearerAuth"], combinator: "one_of" },
  // Spec-extension operations: Fact & Source.
  "CreateFact": { schemes: ["bearerAuth"], combinator: "one_of" },
  "GetFact": { schemes: ["bearerAuth"], combinator: "one_of" },
  "ListFactsForProblem": { schemes: ["bearerAuth"], combinator: "one_of" },
  "CreateSource": { schemes: ["bearerAuth"], combinator: "one_of" },
  "GetSource": { schemes: ["bearerAuth"], combinator: "one_of" },
  "ListSourcesForProblem": { schemes: ["bearerAuth"], combinator: "one_of" },
};

/**
 * Helper for the spec-extension Fact/Source predicates. Mirrors the CEL the
 * generator emits for the analogous Claim operations: writes require
 * researcher|admin; reads also admit viewer.
 */
function __rolesInclude(ctx: Record<string, unknown>, allowed: string[]): boolean {
  const subject = ctx["subject"] as { roles?: unknown } | undefined;
  const roles = Array.isArray(subject?.roles) ? (subject!.roles as unknown[]) : [];
  return allowed.some((r) => roles.includes(r));
}

/**
 * G7: per-operation authorization predicates compiled from CEL.
 * Each function receives the request context and returns boolean. The
 * second `oldCtx?` arg is used by old(...) references — RBAC predicates
 * rarely need it but the signature mirrors the invariants compiler.
 */
export const ROLE_PREDICATES: Record<string, (ctx: Record<string, unknown>, oldCtx?: Record<string, unknown>) => boolean> = {
  // Spec-extension predicates (Fact/Source). Writes: researcher|admin; reads also admit viewer.
  "CreateFact": (ctx) => __rolesInclude(ctx, ["researcher", "admin"]),
  "GetFact": (ctx) => __rolesInclude(ctx, ["viewer", "researcher", "admin"]),
  "ListFactsForProblem": (ctx) => __rolesInclude(ctx, ["viewer", "researcher", "admin"]),
  "CreateSource": (ctx) => __rolesInclude(ctx, ["researcher", "admin"]),
  "GetSource": (ctx) => __rolesInclude(ctx, ["viewer", "researcher", "admin"]),
  "ListSourcesForProblem": (ctx) => __rolesInclude(ctx, ["viewer", "researcher", "admin"]),
  "CreateProblem": function(ctx: Record<string, unknown>, oldCtx?: Record<string, unknown>): boolean {
    void oldCtx;
    function __get(o: any, k: any) { return (o == null) ? undefined : o[k]; }
    function __has(root: any, segs: any) {
      let cur = root;
      for (const s of segs) {
        if (cur == null || typeof cur !== "object" || !(s in cur)) return false;
        cur = cur[s];
      }
      return cur !== undefined;
    }
    function __in(elem: any, col: any) { if (Array.isArray(col)) return col.includes(elem); if (col != null && typeof col === "object") return elem in col; return false; }
    function __size(x: any) { if (x == null) return 0; if (typeof x === "string" || Array.isArray(x)) return x.length; if (typeof x === "object") return Object.keys(x).length; return 0; }
    function __contains(recv: any, t: any) {
      if (typeof recv === "string") return typeof t === "string" && recv.includes(t);
      if (Array.isArray(recv)) return recv.includes(t);
      if (recv && typeof recv === "object") return t in recv;
      return false;
    }
    function __startsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.startsWith(t); }
    function __endsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.endsWith(t); }
    function __matches(s: any, re: any) {
      if (typeof s !== "string" || typeof re !== "string") return false;
      try { return new RegExp(re).test(s); } catch { return false; }
    }
    function __strLower(s: any) { return typeof s === "string" ? s.toLowerCase() : s; }
    function __strUpper(s: any) { return typeof s === "string" ? s.toUpperCase() : s; }
    function __listAll(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return true; // CEL: all over non-list is vacuously true
      for (const x of xs) { if (!pred(x)) return false; }
      return true;
    }
    function __listExists(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      for (const x of xs) { if (pred(x)) return true; }
      return false;
    }
    function __listExistsOne(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      let count = 0;
      for (const x of xs) { if (pred(x)) { count++; if (count > 1) return false; } }
      return count === 1;
    }
    function __listFilter(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return [];
      return xs.filter(pred);
    }
    function __listMap(xs: any, fn: (x: any) => any) {
      if (!Array.isArray(xs)) return [];
      return xs.map(fn);
    }
    return Boolean((__in("researcher", __get(ctx["subject"], "roles")) || __in("admin", __get(ctx["subject"], "roles"))));
  },
  "VerifyClaim": function(ctx: Record<string, unknown>, oldCtx?: Record<string, unknown>): boolean {
    void oldCtx;
    function __get(o: any, k: any) { return (o == null) ? undefined : o[k]; }
    function __has(root: any, segs: any) {
      let cur = root;
      for (const s of segs) {
        if (cur == null || typeof cur !== "object" || !(s in cur)) return false;
        cur = cur[s];
      }
      return cur !== undefined;
    }
    function __in(elem: any, col: any) { if (Array.isArray(col)) return col.includes(elem); if (col != null && typeof col === "object") return elem in col; return false; }
    function __size(x: any) { if (x == null) return 0; if (typeof x === "string" || Array.isArray(x)) return x.length; if (typeof x === "object") return Object.keys(x).length; return 0; }
    function __contains(recv: any, t: any) {
      if (typeof recv === "string") return typeof t === "string" && recv.includes(t);
      if (Array.isArray(recv)) return recv.includes(t);
      if (recv && typeof recv === "object") return t in recv;
      return false;
    }
    function __startsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.startsWith(t); }
    function __endsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.endsWith(t); }
    function __matches(s: any, re: any) {
      if (typeof s !== "string" || typeof re !== "string") return false;
      try { return new RegExp(re).test(s); } catch { return false; }
    }
    function __strLower(s: any) { return typeof s === "string" ? s.toLowerCase() : s; }
    function __strUpper(s: any) { return typeof s === "string" ? s.toUpperCase() : s; }
    function __listAll(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return true; // CEL: all over non-list is vacuously true
      for (const x of xs) { if (!pred(x)) return false; }
      return true;
    }
    function __listExists(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      for (const x of xs) { if (pred(x)) return true; }
      return false;
    }
    function __listExistsOne(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      let count = 0;
      for (const x of xs) { if (pred(x)) { count++; if (count > 1) return false; } }
      return count === 1;
    }
    function __listFilter(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return [];
      return xs.filter(pred);
    }
    function __listMap(xs: any, fn: (x: any) => any) {
      if (!Array.isArray(xs)) return [];
      return xs.map(fn);
    }
    return Boolean((__in("researcher", __get(ctx["subject"], "roles")) || __in("admin", __get(ctx["subject"], "roles"))));
  },
  "GetProblem": function(ctx: Record<string, unknown>, oldCtx?: Record<string, unknown>): boolean {
    void oldCtx;
    function __get(o: any, k: any) { return (o == null) ? undefined : o[k]; }
    function __has(root: any, segs: any) {
      let cur = root;
      for (const s of segs) {
        if (cur == null || typeof cur !== "object" || !(s in cur)) return false;
        cur = cur[s];
      }
      return cur !== undefined;
    }
    function __in(elem: any, col: any) { if (Array.isArray(col)) return col.includes(elem); if (col != null && typeof col === "object") return elem in col; return false; }
    function __size(x: any) { if (x == null) return 0; if (typeof x === "string" || Array.isArray(x)) return x.length; if (typeof x === "object") return Object.keys(x).length; return 0; }
    function __contains(recv: any, t: any) {
      if (typeof recv === "string") return typeof t === "string" && recv.includes(t);
      if (Array.isArray(recv)) return recv.includes(t);
      if (recv && typeof recv === "object") return t in recv;
      return false;
    }
    function __startsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.startsWith(t); }
    function __endsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.endsWith(t); }
    function __matches(s: any, re: any) {
      if (typeof s !== "string" || typeof re !== "string") return false;
      try { return new RegExp(re).test(s); } catch { return false; }
    }
    function __strLower(s: any) { return typeof s === "string" ? s.toLowerCase() : s; }
    function __strUpper(s: any) { return typeof s === "string" ? s.toUpperCase() : s; }
    function __listAll(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return true; // CEL: all over non-list is vacuously true
      for (const x of xs) { if (!pred(x)) return false; }
      return true;
    }
    function __listExists(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      for (const x of xs) { if (pred(x)) return true; }
      return false;
    }
    function __listExistsOne(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      let count = 0;
      for (const x of xs) { if (pred(x)) { count++; if (count > 1) return false; } }
      return count === 1;
    }
    function __listFilter(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return [];
      return xs.filter(pred);
    }
    function __listMap(xs: any, fn: (x: any) => any) {
      if (!Array.isArray(xs)) return [];
      return xs.map(fn);
    }
    return Boolean(((__in("viewer", __get(ctx["subject"], "roles")) || __in("researcher", __get(ctx["subject"], "roles"))) || __in("admin", __get(ctx["subject"], "roles"))));
  },
  "CreateStudio": function(ctx: Record<string, unknown>, oldCtx?: Record<string, unknown>): boolean {
    void oldCtx;
    function __get(o: any, k: any) { return (o == null) ? undefined : o[k]; }
    function __has(root: any, segs: any) {
      let cur = root;
      for (const s of segs) {
        if (cur == null || typeof cur !== "object" || !(s in cur)) return false;
        cur = cur[s];
      }
      return cur !== undefined;
    }
    function __in(elem: any, col: any) { if (Array.isArray(col)) return col.includes(elem); if (col != null && typeof col === "object") return elem in col; return false; }
    function __size(x: any) { if (x == null) return 0; if (typeof x === "string" || Array.isArray(x)) return x.length; if (typeof x === "object") return Object.keys(x).length; return 0; }
    function __contains(recv: any, t: any) {
      if (typeof recv === "string") return typeof t === "string" && recv.includes(t);
      if (Array.isArray(recv)) return recv.includes(t);
      if (recv && typeof recv === "object") return t in recv;
      return false;
    }
    function __startsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.startsWith(t); }
    function __endsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.endsWith(t); }
    function __matches(s: any, re: any) {
      if (typeof s !== "string" || typeof re !== "string") return false;
      try { return new RegExp(re).test(s); } catch { return false; }
    }
    function __strLower(s: any) { return typeof s === "string" ? s.toLowerCase() : s; }
    function __strUpper(s: any) { return typeof s === "string" ? s.toUpperCase() : s; }
    function __listAll(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return true; // CEL: all over non-list is vacuously true
      for (const x of xs) { if (!pred(x)) return false; }
      return true;
    }
    function __listExists(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      for (const x of xs) { if (pred(x)) return true; }
      return false;
    }
    function __listExistsOne(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      let count = 0;
      for (const x of xs) { if (pred(x)) { count++; if (count > 1) return false; } }
      return count === 1;
    }
    function __listFilter(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return [];
      return xs.filter(pred);
    }
    function __listMap(xs: any, fn: (x: any) => any) {
      if (!Array.isArray(xs)) return [];
      return xs.map(fn);
    }
    return Boolean((__in("researcher", __get(ctx["subject"], "roles")) || __in("admin", __get(ctx["subject"], "roles"))));
  },
  "CommitSession": function(ctx: Record<string, unknown>, oldCtx?: Record<string, unknown>): boolean {
    void oldCtx;
    function __get(o: any, k: any) { return (o == null) ? undefined : o[k]; }
    function __has(root: any, segs: any) {
      let cur = root;
      for (const s of segs) {
        if (cur == null || typeof cur !== "object" || !(s in cur)) return false;
        cur = cur[s];
      }
      return cur !== undefined;
    }
    function __in(elem: any, col: any) { if (Array.isArray(col)) return col.includes(elem); if (col != null && typeof col === "object") return elem in col; return false; }
    function __size(x: any) { if (x == null) return 0; if (typeof x === "string" || Array.isArray(x)) return x.length; if (typeof x === "object") return Object.keys(x).length; return 0; }
    function __contains(recv: any, t: any) {
      if (typeof recv === "string") return typeof t === "string" && recv.includes(t);
      if (Array.isArray(recv)) return recv.includes(t);
      if (recv && typeof recv === "object") return t in recv;
      return false;
    }
    function __startsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.startsWith(t); }
    function __endsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.endsWith(t); }
    function __matches(s: any, re: any) {
      if (typeof s !== "string" || typeof re !== "string") return false;
      try { return new RegExp(re).test(s); } catch { return false; }
    }
    function __strLower(s: any) { return typeof s === "string" ? s.toLowerCase() : s; }
    function __strUpper(s: any) { return typeof s === "string" ? s.toUpperCase() : s; }
    function __listAll(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return true; // CEL: all over non-list is vacuously true
      for (const x of xs) { if (!pred(x)) return false; }
      return true;
    }
    function __listExists(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      for (const x of xs) { if (pred(x)) return true; }
      return false;
    }
    function __listExistsOne(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      let count = 0;
      for (const x of xs) { if (pred(x)) { count++; if (count > 1) return false; } }
      return count === 1;
    }
    function __listFilter(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return [];
      return xs.filter(pred);
    }
    function __listMap(xs: any, fn: (x: any) => any) {
      if (!Array.isArray(xs)) return [];
      return xs.map(fn);
    }
    return Boolean((__in("researcher", __get(ctx["subject"], "roles")) || __in("admin", __get(ctx["subject"], "roles"))));
  },
  "ProposeClaim": function(ctx: Record<string, unknown>, oldCtx?: Record<string, unknown>): boolean {
    void oldCtx;
    function __get(o: any, k: any) { return (o == null) ? undefined : o[k]; }
    function __has(root: any, segs: any) {
      let cur = root;
      for (const s of segs) {
        if (cur == null || typeof cur !== "object" || !(s in cur)) return false;
        cur = cur[s];
      }
      return cur !== undefined;
    }
    function __in(elem: any, col: any) { if (Array.isArray(col)) return col.includes(elem); if (col != null && typeof col === "object") return elem in col; return false; }
    function __size(x: any) { if (x == null) return 0; if (typeof x === "string" || Array.isArray(x)) return x.length; if (typeof x === "object") return Object.keys(x).length; return 0; }
    function __contains(recv: any, t: any) {
      if (typeof recv === "string") return typeof t === "string" && recv.includes(t);
      if (Array.isArray(recv)) return recv.includes(t);
      if (recv && typeof recv === "object") return t in recv;
      return false;
    }
    function __startsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.startsWith(t); }
    function __endsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.endsWith(t); }
    function __matches(s: any, re: any) {
      if (typeof s !== "string" || typeof re !== "string") return false;
      try { return new RegExp(re).test(s); } catch { return false; }
    }
    function __strLower(s: any) { return typeof s === "string" ? s.toLowerCase() : s; }
    function __strUpper(s: any) { return typeof s === "string" ? s.toUpperCase() : s; }
    function __listAll(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return true; // CEL: all over non-list is vacuously true
      for (const x of xs) { if (!pred(x)) return false; }
      return true;
    }
    function __listExists(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      for (const x of xs) { if (pred(x)) return true; }
      return false;
    }
    function __listExistsOne(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      let count = 0;
      for (const x of xs) { if (pred(x)) { count++; if (count > 1) return false; } }
      return count === 1;
    }
    function __listFilter(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return [];
      return xs.filter(pred);
    }
    function __listMap(xs: any, fn: (x: any) => any) {
      if (!Array.isArray(xs)) return [];
      return xs.map(fn);
    }
    return Boolean((__in("researcher", __get(ctx["subject"], "roles")) || __in("admin", __get(ctx["subject"], "roles"))));
  },
  "SubmitClaimForVerification": function(ctx: Record<string, unknown>, oldCtx?: Record<string, unknown>): boolean {
    void oldCtx;
    function __get(o: any, k: any) { return (o == null) ? undefined : o[k]; }
    function __has(root: any, segs: any) {
      let cur = root;
      for (const s of segs) {
        if (cur == null || typeof cur !== "object" || !(s in cur)) return false;
        cur = cur[s];
      }
      return cur !== undefined;
    }
    function __in(elem: any, col: any) { if (Array.isArray(col)) return col.includes(elem); if (col != null && typeof col === "object") return elem in col; return false; }
    function __size(x: any) { if (x == null) return 0; if (typeof x === "string" || Array.isArray(x)) return x.length; if (typeof x === "object") return Object.keys(x).length; return 0; }
    function __contains(recv: any, t: any) {
      if (typeof recv === "string") return typeof t === "string" && recv.includes(t);
      if (Array.isArray(recv)) return recv.includes(t);
      if (recv && typeof recv === "object") return t in recv;
      return false;
    }
    function __startsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.startsWith(t); }
    function __endsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.endsWith(t); }
    function __matches(s: any, re: any) {
      if (typeof s !== "string" || typeof re !== "string") return false;
      try { return new RegExp(re).test(s); } catch { return false; }
    }
    function __strLower(s: any) { return typeof s === "string" ? s.toLowerCase() : s; }
    function __strUpper(s: any) { return typeof s === "string" ? s.toUpperCase() : s; }
    function __listAll(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return true; // CEL: all over non-list is vacuously true
      for (const x of xs) { if (!pred(x)) return false; }
      return true;
    }
    function __listExists(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      for (const x of xs) { if (pred(x)) return true; }
      return false;
    }
    function __listExistsOne(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      let count = 0;
      for (const x of xs) { if (pred(x)) { count++; if (count > 1) return false; } }
      return count === 1;
    }
    function __listFilter(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return [];
      return xs.filter(pred);
    }
    function __listMap(xs: any, fn: (x: any) => any) {
      if (!Array.isArray(xs)) return [];
      return xs.map(fn);
    }
    return Boolean((__in("researcher", __get(ctx["subject"], "roles")) || __in("admin", __get(ctx["subject"], "roles"))));
  },
  "ContestClaim": function(ctx: Record<string, unknown>, oldCtx?: Record<string, unknown>): boolean {
    void oldCtx;
    function __get(o: any, k: any) { return (o == null) ? undefined : o[k]; }
    function __has(root: any, segs: any) {
      let cur = root;
      for (const s of segs) {
        if (cur == null || typeof cur !== "object" || !(s in cur)) return false;
        cur = cur[s];
      }
      return cur !== undefined;
    }
    function __in(elem: any, col: any) { if (Array.isArray(col)) return col.includes(elem); if (col != null && typeof col === "object") return elem in col; return false; }
    function __size(x: any) { if (x == null) return 0; if (typeof x === "string" || Array.isArray(x)) return x.length; if (typeof x === "object") return Object.keys(x).length; return 0; }
    function __contains(recv: any, t: any) {
      if (typeof recv === "string") return typeof t === "string" && recv.includes(t);
      if (Array.isArray(recv)) return recv.includes(t);
      if (recv && typeof recv === "object") return t in recv;
      return false;
    }
    function __startsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.startsWith(t); }
    function __endsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.endsWith(t); }
    function __matches(s: any, re: any) {
      if (typeof s !== "string" || typeof re !== "string") return false;
      try { return new RegExp(re).test(s); } catch { return false; }
    }
    function __strLower(s: any) { return typeof s === "string" ? s.toLowerCase() : s; }
    function __strUpper(s: any) { return typeof s === "string" ? s.toUpperCase() : s; }
    function __listAll(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return true; // CEL: all over non-list is vacuously true
      for (const x of xs) { if (!pred(x)) return false; }
      return true;
    }
    function __listExists(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      for (const x of xs) { if (pred(x)) return true; }
      return false;
    }
    function __listExistsOne(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      let count = 0;
      for (const x of xs) { if (pred(x)) { count++; if (count > 1) return false; } }
      return count === 1;
    }
    function __listFilter(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return [];
      return xs.filter(pred);
    }
    function __listMap(xs: any, fn: (x: any) => any) {
      if (!Array.isArray(xs)) return [];
      return xs.map(fn);
    }
    return Boolean((__in("researcher", __get(ctx["subject"], "roles")) || __in("admin", __get(ctx["subject"], "roles"))));
  },
  "RefuteClaim": function(ctx: Record<string, unknown>, oldCtx?: Record<string, unknown>): boolean {
    void oldCtx;
    function __get(o: any, k: any) { return (o == null) ? undefined : o[k]; }
    function __has(root: any, segs: any) {
      let cur = root;
      for (const s of segs) {
        if (cur == null || typeof cur !== "object" || !(s in cur)) return false;
        cur = cur[s];
      }
      return cur !== undefined;
    }
    function __in(elem: any, col: any) { if (Array.isArray(col)) return col.includes(elem); if (col != null && typeof col === "object") return elem in col; return false; }
    function __size(x: any) { if (x == null) return 0; if (typeof x === "string" || Array.isArray(x)) return x.length; if (typeof x === "object") return Object.keys(x).length; return 0; }
    function __contains(recv: any, t: any) {
      if (typeof recv === "string") return typeof t === "string" && recv.includes(t);
      if (Array.isArray(recv)) return recv.includes(t);
      if (recv && typeof recv === "object") return t in recv;
      return false;
    }
    function __startsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.startsWith(t); }
    function __endsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.endsWith(t); }
    function __matches(s: any, re: any) {
      if (typeof s !== "string" || typeof re !== "string") return false;
      try { return new RegExp(re).test(s); } catch { return false; }
    }
    function __strLower(s: any) { return typeof s === "string" ? s.toLowerCase() : s; }
    function __strUpper(s: any) { return typeof s === "string" ? s.toUpperCase() : s; }
    function __listAll(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return true; // CEL: all over non-list is vacuously true
      for (const x of xs) { if (!pred(x)) return false; }
      return true;
    }
    function __listExists(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      for (const x of xs) { if (pred(x)) return true; }
      return false;
    }
    function __listExistsOne(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      let count = 0;
      for (const x of xs) { if (pred(x)) { count++; if (count > 1) return false; } }
      return count === 1;
    }
    function __listFilter(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return [];
      return xs.filter(pred);
    }
    function __listMap(xs: any, fn: (x: any) => any) {
      if (!Array.isArray(xs)) return [];
      return xs.map(fn);
    }
    return Boolean((__in("researcher", __get(ctx["subject"], "roles")) || __in("admin", __get(ctx["subject"], "roles"))));
  },
  "SupersedeClaim": function(ctx: Record<string, unknown>, oldCtx?: Record<string, unknown>): boolean {
    void oldCtx;
    function __get(o: any, k: any) { return (o == null) ? undefined : o[k]; }
    function __has(root: any, segs: any) {
      let cur = root;
      for (const s of segs) {
        if (cur == null || typeof cur !== "object" || !(s in cur)) return false;
        cur = cur[s];
      }
      return cur !== undefined;
    }
    function __in(elem: any, col: any) { if (Array.isArray(col)) return col.includes(elem); if (col != null && typeof col === "object") return elem in col; return false; }
    function __size(x: any) { if (x == null) return 0; if (typeof x === "string" || Array.isArray(x)) return x.length; if (typeof x === "object") return Object.keys(x).length; return 0; }
    function __contains(recv: any, t: any) {
      if (typeof recv === "string") return typeof t === "string" && recv.includes(t);
      if (Array.isArray(recv)) return recv.includes(t);
      if (recv && typeof recv === "object") return t in recv;
      return false;
    }
    function __startsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.startsWith(t); }
    function __endsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.endsWith(t); }
    function __matches(s: any, re: any) {
      if (typeof s !== "string" || typeof re !== "string") return false;
      try { return new RegExp(re).test(s); } catch { return false; }
    }
    function __strLower(s: any) { return typeof s === "string" ? s.toLowerCase() : s; }
    function __strUpper(s: any) { return typeof s === "string" ? s.toUpperCase() : s; }
    function __listAll(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return true; // CEL: all over non-list is vacuously true
      for (const x of xs) { if (!pred(x)) return false; }
      return true;
    }
    function __listExists(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      for (const x of xs) { if (pred(x)) return true; }
      return false;
    }
    function __listExistsOne(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      let count = 0;
      for (const x of xs) { if (pred(x)) { count++; if (count > 1) return false; } }
      return count === 1;
    }
    function __listFilter(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return [];
      return xs.filter(pred);
    }
    function __listMap(xs: any, fn: (x: any) => any) {
      if (!Array.isArray(xs)) return [];
      return xs.map(fn);
    }
    return Boolean((__in("researcher", __get(ctx["subject"], "roles")) || __in("admin", __get(ctx["subject"], "roles"))));
  },
  "RetractClaim": function(ctx: Record<string, unknown>, oldCtx?: Record<string, unknown>): boolean {
    void oldCtx;
    function __get(o: any, k: any) { return (o == null) ? undefined : o[k]; }
    function __has(root: any, segs: any) {
      let cur = root;
      for (const s of segs) {
        if (cur == null || typeof cur !== "object" || !(s in cur)) return false;
        cur = cur[s];
      }
      return cur !== undefined;
    }
    function __in(elem: any, col: any) { if (Array.isArray(col)) return col.includes(elem); if (col != null && typeof col === "object") return elem in col; return false; }
    function __size(x: any) { if (x == null) return 0; if (typeof x === "string" || Array.isArray(x)) return x.length; if (typeof x === "object") return Object.keys(x).length; return 0; }
    function __contains(recv: any, t: any) {
      if (typeof recv === "string") return typeof t === "string" && recv.includes(t);
      if (Array.isArray(recv)) return recv.includes(t);
      if (recv && typeof recv === "object") return t in recv;
      return false;
    }
    function __startsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.startsWith(t); }
    function __endsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.endsWith(t); }
    function __matches(s: any, re: any) {
      if (typeof s !== "string" || typeof re !== "string") return false;
      try { return new RegExp(re).test(s); } catch { return false; }
    }
    function __strLower(s: any) { return typeof s === "string" ? s.toLowerCase() : s; }
    function __strUpper(s: any) { return typeof s === "string" ? s.toUpperCase() : s; }
    function __listAll(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return true; // CEL: all over non-list is vacuously true
      for (const x of xs) { if (!pred(x)) return false; }
      return true;
    }
    function __listExists(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      for (const x of xs) { if (pred(x)) return true; }
      return false;
    }
    function __listExistsOne(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      let count = 0;
      for (const x of xs) { if (pred(x)) { count++; if (count > 1) return false; } }
      return count === 1;
    }
    function __listFilter(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return [];
      return xs.filter(pred);
    }
    function __listMap(xs: any, fn: (x: any) => any) {
      if (!Array.isArray(xs)) return [];
      return xs.map(fn);
    }
    return Boolean((__in("researcher", __get(ctx["subject"], "roles")) || __in("admin", __get(ctx["subject"], "roles"))));
  },
  "AskQuestion": function(ctx: Record<string, unknown>, oldCtx?: Record<string, unknown>): boolean {
    void oldCtx;
    function __get(o: any, k: any) { return (o == null) ? undefined : o[k]; }
    function __has(root: any, segs: any) {
      let cur = root;
      for (const s of segs) {
        if (cur == null || typeof cur !== "object" || !(s in cur)) return false;
        cur = cur[s];
      }
      return cur !== undefined;
    }
    function __in(elem: any, col: any) { if (Array.isArray(col)) return col.includes(elem); if (col != null && typeof col === "object") return elem in col; return false; }
    function __size(x: any) { if (x == null) return 0; if (typeof x === "string" || Array.isArray(x)) return x.length; if (typeof x === "object") return Object.keys(x).length; return 0; }
    function __contains(recv: any, t: any) {
      if (typeof recv === "string") return typeof t === "string" && recv.includes(t);
      if (Array.isArray(recv)) return recv.includes(t);
      if (recv && typeof recv === "object") return t in recv;
      return false;
    }
    function __startsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.startsWith(t); }
    function __endsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.endsWith(t); }
    function __matches(s: any, re: any) {
      if (typeof s !== "string" || typeof re !== "string") return false;
      try { return new RegExp(re).test(s); } catch { return false; }
    }
    function __strLower(s: any) { return typeof s === "string" ? s.toLowerCase() : s; }
    function __strUpper(s: any) { return typeof s === "string" ? s.toUpperCase() : s; }
    function __listAll(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return true; // CEL: all over non-list is vacuously true
      for (const x of xs) { if (!pred(x)) return false; }
      return true;
    }
    function __listExists(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      for (const x of xs) { if (pred(x)) return true; }
      return false;
    }
    function __listExistsOne(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      let count = 0;
      for (const x of xs) { if (pred(x)) { count++; if (count > 1) return false; } }
      return count === 1;
    }
    function __listFilter(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return [];
      return xs.filter(pred);
    }
    function __listMap(xs: any, fn: (x: any) => any) {
      if (!Array.isArray(xs)) return [];
      return xs.map(fn);
    }
    return Boolean((__in("researcher", __get(ctx["subject"], "roles")) || __in("admin", __get(ctx["subject"], "roles"))));
  },
  "ResolveQuestion": function(ctx: Record<string, unknown>, oldCtx?: Record<string, unknown>): boolean {
    void oldCtx;
    function __get(o: any, k: any) { return (o == null) ? undefined : o[k]; }
    function __has(root: any, segs: any) {
      let cur = root;
      for (const s of segs) {
        if (cur == null || typeof cur !== "object" || !(s in cur)) return false;
        cur = cur[s];
      }
      return cur !== undefined;
    }
    function __in(elem: any, col: any) { if (Array.isArray(col)) return col.includes(elem); if (col != null && typeof col === "object") return elem in col; return false; }
    function __size(x: any) { if (x == null) return 0; if (typeof x === "string" || Array.isArray(x)) return x.length; if (typeof x === "object") return Object.keys(x).length; return 0; }
    function __contains(recv: any, t: any) {
      if (typeof recv === "string") return typeof t === "string" && recv.includes(t);
      if (Array.isArray(recv)) return recv.includes(t);
      if (recv && typeof recv === "object") return t in recv;
      return false;
    }
    function __startsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.startsWith(t); }
    function __endsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.endsWith(t); }
    function __matches(s: any, re: any) {
      if (typeof s !== "string" || typeof re !== "string") return false;
      try { return new RegExp(re).test(s); } catch { return false; }
    }
    function __strLower(s: any) { return typeof s === "string" ? s.toLowerCase() : s; }
    function __strUpper(s: any) { return typeof s === "string" ? s.toUpperCase() : s; }
    function __listAll(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return true; // CEL: all over non-list is vacuously true
      for (const x of xs) { if (!pred(x)) return false; }
      return true;
    }
    function __listExists(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      for (const x of xs) { if (pred(x)) return true; }
      return false;
    }
    function __listExistsOne(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      let count = 0;
      for (const x of xs) { if (pred(x)) { count++; if (count > 1) return false; } }
      return count === 1;
    }
    function __listFilter(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return [];
      return xs.filter(pred);
    }
    function __listMap(xs: any, fn: (x: any) => any) {
      if (!Array.isArray(xs)) return [];
      return xs.map(fn);
    }
    return Boolean((__in("researcher", __get(ctx["subject"], "roles")) || __in("admin", __get(ctx["subject"], "roles"))));
  },
  "GetClaim": function(ctx: Record<string, unknown>, oldCtx?: Record<string, unknown>): boolean {
    void oldCtx;
    function __get(o: any, k: any) { return (o == null) ? undefined : o[k]; }
    function __has(root: any, segs: any) {
      let cur = root;
      for (const s of segs) {
        if (cur == null || typeof cur !== "object" || !(s in cur)) return false;
        cur = cur[s];
      }
      return cur !== undefined;
    }
    function __in(elem: any, col: any) { if (Array.isArray(col)) return col.includes(elem); if (col != null && typeof col === "object") return elem in col; return false; }
    function __size(x: any) { if (x == null) return 0; if (typeof x === "string" || Array.isArray(x)) return x.length; if (typeof x === "object") return Object.keys(x).length; return 0; }
    function __contains(recv: any, t: any) {
      if (typeof recv === "string") return typeof t === "string" && recv.includes(t);
      if (Array.isArray(recv)) return recv.includes(t);
      if (recv && typeof recv === "object") return t in recv;
      return false;
    }
    function __startsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.startsWith(t); }
    function __endsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.endsWith(t); }
    function __matches(s: any, re: any) {
      if (typeof s !== "string" || typeof re !== "string") return false;
      try { return new RegExp(re).test(s); } catch { return false; }
    }
    function __strLower(s: any) { return typeof s === "string" ? s.toLowerCase() : s; }
    function __strUpper(s: any) { return typeof s === "string" ? s.toUpperCase() : s; }
    function __listAll(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return true; // CEL: all over non-list is vacuously true
      for (const x of xs) { if (!pred(x)) return false; }
      return true;
    }
    function __listExists(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      for (const x of xs) { if (pred(x)) return true; }
      return false;
    }
    function __listExistsOne(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      let count = 0;
      for (const x of xs) { if (pred(x)) { count++; if (count > 1) return false; } }
      return count === 1;
    }
    function __listFilter(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return [];
      return xs.filter(pred);
    }
    function __listMap(xs: any, fn: (x: any) => any) {
      if (!Array.isArray(xs)) return [];
      return xs.map(fn);
    }
    return Boolean(((__in("viewer", __get(ctx["subject"], "roles")) || __in("researcher", __get(ctx["subject"], "roles"))) || __in("admin", __get(ctx["subject"], "roles"))));
  },
  "ListClaimsForProblem": function(ctx: Record<string, unknown>, oldCtx?: Record<string, unknown>): boolean {
    void oldCtx;
    function __get(o: any, k: any) { return (o == null) ? undefined : o[k]; }
    function __has(root: any, segs: any) {
      let cur = root;
      for (const s of segs) {
        if (cur == null || typeof cur !== "object" || !(s in cur)) return false;
        cur = cur[s];
      }
      return cur !== undefined;
    }
    function __in(elem: any, col: any) { if (Array.isArray(col)) return col.includes(elem); if (col != null && typeof col === "object") return elem in col; return false; }
    function __size(x: any) { if (x == null) return 0; if (typeof x === "string" || Array.isArray(x)) return x.length; if (typeof x === "object") return Object.keys(x).length; return 0; }
    function __contains(recv: any, t: any) {
      if (typeof recv === "string") return typeof t === "string" && recv.includes(t);
      if (Array.isArray(recv)) return recv.includes(t);
      if (recv && typeof recv === "object") return t in recv;
      return false;
    }
    function __startsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.startsWith(t); }
    function __endsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.endsWith(t); }
    function __matches(s: any, re: any) {
      if (typeof s !== "string" || typeof re !== "string") return false;
      try { return new RegExp(re).test(s); } catch { return false; }
    }
    function __strLower(s: any) { return typeof s === "string" ? s.toLowerCase() : s; }
    function __strUpper(s: any) { return typeof s === "string" ? s.toUpperCase() : s; }
    function __listAll(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return true; // CEL: all over non-list is vacuously true
      for (const x of xs) { if (!pred(x)) return false; }
      return true;
    }
    function __listExists(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      for (const x of xs) { if (pred(x)) return true; }
      return false;
    }
    function __listExistsOne(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      let count = 0;
      for (const x of xs) { if (pred(x)) { count++; if (count > 1) return false; } }
      return count === 1;
    }
    function __listFilter(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return [];
      return xs.filter(pred);
    }
    function __listMap(xs: any, fn: (x: any) => any) {
      if (!Array.isArray(xs)) return [];
      return xs.map(fn);
    }
    return Boolean(((__in("viewer", __get(ctx["subject"], "roles")) || __in("researcher", __get(ctx["subject"], "roles"))) || __in("admin", __get(ctx["subject"], "roles"))));
  },
  "ListStudiosForProblem": function(ctx: Record<string, unknown>, oldCtx?: Record<string, unknown>): boolean {
    void oldCtx;
    function __get(o: any, k: any) { return (o == null) ? undefined : o[k]; }
    function __has(root: any, segs: any) {
      let cur = root;
      for (const s of segs) {
        if (cur == null || typeof cur !== "object" || !(s in cur)) return false;
        cur = cur[s];
      }
      return cur !== undefined;
    }
    function __in(elem: any, col: any) { if (Array.isArray(col)) return col.includes(elem); if (col != null && typeof col === "object") return elem in col; return false; }
    function __size(x: any) { if (x == null) return 0; if (typeof x === "string" || Array.isArray(x)) return x.length; if (typeof x === "object") return Object.keys(x).length; return 0; }
    function __contains(recv: any, t: any) {
      if (typeof recv === "string") return typeof t === "string" && recv.includes(t);
      if (Array.isArray(recv)) return recv.includes(t);
      if (recv && typeof recv === "object") return t in recv;
      return false;
    }
    function __startsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.startsWith(t); }
    function __endsWith(s: any, t: any) { return typeof s === "string" && typeof t === "string" && s.endsWith(t); }
    function __matches(s: any, re: any) {
      if (typeof s !== "string" || typeof re !== "string") return false;
      try { return new RegExp(re).test(s); } catch { return false; }
    }
    function __strLower(s: any) { return typeof s === "string" ? s.toLowerCase() : s; }
    function __strUpper(s: any) { return typeof s === "string" ? s.toUpperCase() : s; }
    function __listAll(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return true; // CEL: all over non-list is vacuously true
      for (const x of xs) { if (!pred(x)) return false; }
      return true;
    }
    function __listExists(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      for (const x of xs) { if (pred(x)) return true; }
      return false;
    }
    function __listExistsOne(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return false;
      let count = 0;
      for (const x of xs) { if (pred(x)) { count++; if (count > 1) return false; } }
      return count === 1;
    }
    function __listFilter(xs: any, pred: (x: any) => boolean) {
      if (!Array.isArray(xs)) return [];
      return xs.filter(pred);
    }
    function __listMap(xs: any, fn: (x: any) => any) {
      if (!Array.isArray(xs)) return [];
      return xs.map(fn);
    }
    return Boolean(((__in("viewer", __get(ctx["subject"], "roles")) || __in("researcher", __get(ctx["subject"], "roles"))) || __in("admin", __get(ctx["subject"], "roles"))));
  },
};

/**
 * G7: enforce the spec-declared combinator AND authorization policy predicates.
 *
 * Gate 1 — scheme check: `one_of` requires intersection >= 1, `all_of`
 * requires the policy's scheme set to be a subset of the verified set.
 *
 * Gate 2 — role/scope predicate (when declared): the authenticated subject
 * must satisfy the CEL predicate from cross_cutting.authorization.policies.
 * The subject is built from the JWT/API-key claims attached by the auth
 * middleware (`req.auth.role`, `req.auth.roles`, `req.auth.scopes`,
 * `req.auth.subject` / `req.auth.id`, `req.auth.tenantId`).
 */
export function authorize(req: FastifyRequest, op: string) {
  const pol = POLICIES[op];
  if (!pol) return; // operation not gated
  if (!req.auth) throw new DomainError("unauthorized", "no auth context");
  const presented = new Set<string>(Array.isArray(req.auth.schemes) ? req.auth.schemes : [req.auth.scheme]);
  if (pol.combinator === "all_of") {
    const missing = pol.schemes.filter((s) => !presented.has(s));
    if (missing.length > 0) {
      throw new DomainError("forbidden", "all_of requires schemes [" + pol.schemes.join(", ") + "]; missing: [" + missing.join(", ") + "]");
    }
  } else {
    // one_of: at least one declared scheme must be present.
    const intersect = pol.schemes.some((s) => presented.has(s));
    if (!intersect) {
      throw new DomainError("forbidden", "one_of requires any of [" + pol.schemes.join(", ") + "]; presented: [" + Array.from(presented).join(", ") + "]");
    }
  }
  // Gate 2: role/scope predicate.
  //
  // CR2: bind both spec vocabularies. The CEL compiler lowers each top-level
  // identifier in the predicate to ctx[name], so a predicate written as
  // `subject.role == 'X'` reads ctx["subject"] and a predicate written as
  // `principal.role == 'X'` reads ctx["principal"]. We bind both keys to the
  // same authenticated-caller object (subject is the legacy name; principal
  // is the Cedar/RBAC convention used by pms-saas and similar). `resource`
  // is the row the predicate is comparing against — for command/query
  // operations the predicate runs BEFORE the handler, so resource is built
  // from req.body and req.params (same key names the row will have once
  // persisted). Predicates like `principal.tenant_id == resource.tenant_id`
  // can then enforce tenant equality at the gate.
  const predicate = ROLE_PREDICATES[op];
  if (predicate) {
    const caller = {
      id: req.auth.id ?? req.auth.subject ?? "",
      role: req.auth.role ?? "",
      roles: Array.isArray(req.auth.roles) ? req.auth.roles : (req.auth.role ? [req.auth.role] : []),
      scopes: Array.isArray(req.auth.scopes) ? req.auth.scopes : [],
      tenant_id: req.auth.tenantId ?? "",
    };
    const body = (req as { body?: unknown }).body;
    const params = (req as { params?: unknown }).params;
    const query = (req as { query?: unknown }).query;
    const resource: Record<string, unknown> = {
      ...(typeof params === "object" && params !== null ? (params as Record<string, unknown>) : {}),
      ...(typeof query === "object" && query !== null ? (query as Record<string, unknown>) : {}),
      ...(typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {}),
    };
    if (!predicate({ subject: caller, principal: caller, resource })) {
      throw new DomainError("forbidden", "authorization policy denied: subject does not satisfy the predicate for '" + op + "'");
    }
  }
}
