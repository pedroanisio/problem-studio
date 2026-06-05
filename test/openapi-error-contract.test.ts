import { describe, expect, it } from "vitest";
import { ERROR_REGISTRY } from "../src/generated/errors.js";
import { openapi } from "../src/generated/openapi.js";
import { buildProblemDetailsSchema, errorResponsesFor } from "../src/application/crud/register.js";

describe("OpenAPI error contract", () => {
  it("documents ADR-0001 FRAME extensions on ProblemDetails", () => {
    const schema = (openapi as any).components.schemas.ProblemDetails;

    expect(schema.properties).toMatchObject({
      code: { type: "string" },
      retryable: { type: "boolean" },
      law: { type: ["string", "null"] },
      violations: { type: "array" },
      remediation: { type: "object" },
      instance: { type: "string" },
    });
    expect(schema.required).toEqual(expect.arrayContaining(["type", "title", "status"]));
  });

  it("projects write responses from the error registry, including reference_not_found", () => {
    const responses = errorResponsesFor("write");

    expect(responses["422"].description).toContain("reference_not_found");
    expect(Object.values(responses).map((r: any) => r.description).join(" ")).toContain(ERROR_REGISTRY.reference_not_found.code);
  });

  it("keeps the exported ProblemDetails projector aligned with openapi.ts", () => {
    expect((openapi as any).components.schemas.ProblemDetails).toEqual(buildProblemDetailsSchema());
  });
});
