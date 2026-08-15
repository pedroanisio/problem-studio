// Does a real response fit the schema the spec publishes for it? — pure rules.
//
// ── WHAT PATH PARITY CANNOT SEE ─────────────────────────────────────────────
//
// `test/openapi-parity.test.ts` proves every registered route is in the served
// document and vice versa. It compares PATHS AND METHODS. It says nothing about
// shapes, and the 25 modules that hand-write their own OpenAPI entry next to a
// hand-written handler are a manual mirror in the most literal sense: two
// descriptions of one response, kept in agreement by attention.
//
// They were not in agreement. Twelve operations diverged — six declared a 200
// with no schema at all (so consumers generated `unknown` for the whole admin
// fleet surface), two list envelopes declared `next_cursor` while every handler
// returns `nextCursor` (and marked it REQUIRED, so a strict validator would
// reject every page), and four returned fields nobody had declared.
//
// Nothing failed, because nothing compared them.
//
// ── WHY THIS VALIDATES, RATHER THAN COMPARING TWO DECLARATIONS ──────────────
//
// There is no second declaration to compare against: Fastify is given no
// response schema here, so the handler's return statement IS the shape. The only
// honest check is to issue the request and hold the answer against the contract.

/** The subset of JSON Schema this document actually uses. */
export interface SchemaNode {
  $ref?: string;
  type?: string | string[];
  properties?: Record<string, SchemaNode>;
  additionalProperties?: boolean | SchemaNode;
  items?: SchemaNode;
  required?: string[];
  [key: string]: unknown;
}

export type SchemaBook = Readonly<Record<string, SchemaNode>>;

function deref(schema: SchemaNode | undefined, book: SchemaBook): SchemaNode | undefined {
  if (schema?.$ref === undefined) return schema;
  return book[String(schema.$ref).split("/").pop() as string];
}

function isObjectLike(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Every path in `body` the schema does not admit, and every `required` property
 * the body omits.
 *
 * The JSON Schema reading is deliberate rather than strict-by-default:
 *
 * - a schema with neither `properties` nor `additionalProperties` is an OPEN
 *   object — it declares nothing, so it forbids nothing, and flagging its
 *   children would be the guard inventing a rule the contract never made;
 * - `additionalProperties: <schema>` is how a map with dynamic keys is written
 *   (`/frame/vocabulary`'s enum table, `/problems/{id}/dossier`'s collections),
 *   so its values are validated against that schema rather than reported.
 *
 * Getting either wrong produces false positives, and a guard with false
 * positives collects exemptions until it means nothing.
 */
export function schemaMismatches(
  body: unknown,
  schema: SchemaNode | undefined,
  book: SchemaBook,
  path = "$",
): string[] {
  const node = deref(schema, book);
  if (node === undefined) return [];

  if (Array.isArray(body)) {
    if (node.items === undefined) return [];
    return body.flatMap((item, index) => schemaMismatches(item, node.items, book, `${path}[${index}]`));
  }
  if (!isObjectLike(body)) return [];
  if (typeof node.type === "string" && node.type !== "object") return [];

  const problems: string[] = [];
  for (const name of node.required ?? []) {
    if (!(name in body)) problems.push(`${path}.${name} is declared required but the response omits it`);
  }

  const properties = node.properties;
  const additional = node.additionalProperties;
  if (properties === undefined && additional === undefined) return problems;

  for (const [key, value] of Object.entries(body)) {
    if (properties !== undefined && key in properties) {
      problems.push(...schemaMismatches(value, properties[key], book, `${path}.${key}`));
      continue;
    }
    if (additional === true) continue;
    if (isObjectLike(additional)) {
      problems.push(...schemaMismatches(value, additional as SchemaNode, book, `${path}.${key}`));
      continue;
    }
    problems.push(`${path}.${key} is returned but the schema does not declare it`);
  }
  return problems;
}

export interface ProbedResponse {
  /** Spec path template, e.g. `/problems/{problemId}/frontier`. */
  operation: string;
  status: number;
  contentType: string;
  /** Parsed JSON body, or undefined for a non-JSON response. */
  body?: unknown;
}

export interface DeclaredResponse {
  /** Media types the operation declares for this status. */
  contentTypes: string[];
  /** The JSON schema, when one is declared. */
  jsonSchema?: SchemaNode;
}

/**
 * Violations of "the published contract describes the response that was served".
 *
 * S1 — a 200 with a JSON body must have a declared JSON schema. Without one a
 *      generated client types the whole operation `unknown`.
 * S2 — the served content type must be among the declared ones. A declaration
 *      that names `application/json` for a `text/turtle` body is a false
 *      statement, not an omission.
 * S3 — the body must fit the schema: nothing undeclared, nothing required-missing.
 */
export function responseShapeViolations(
  probed: ProbedResponse,
  declared: DeclaredResponse | undefined,
  book: SchemaBook,
): string[] {
  const where = `GET ${probed.operation}`;
  if (declared === undefined) {
    return [`${where} answered ${probed.status} but the spec declares no such response for it.`];
  }

  const violations: string[] = [];
  const served = probed.contentType.split(";")[0].trim();
  if (declared.contentTypes.length > 0 && !declared.contentTypes.includes(served)) {
    violations.push(
      `${where} served "${served}" but the spec declares only ${declared.contentTypes.join(", ")} — a `
        + `consumer generated from this document would parse the wrong thing.`,
    );
  }

  const isJson = served === "application/json";
  if (!isJson) return violations;

  if (declared.jsonSchema === undefined) {
    violations.push(
      `${where} returns JSON but declares no schema for it, so every generated client types this `
        + `operation as \`unknown\`. Path/method parity passes on exactly this.`,
    );
    return violations;
  }

  violations.push(
    ...schemaMismatches(probed.body, declared.jsonSchema, book).map((problem) => `${where}: ${problem}`),
  );
  return violations;
}
