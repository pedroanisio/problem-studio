import { describe, expect, it } from "vitest";

import {
  ANY_OPERATORS,
  ASSIGNMENT_STATUSES,
  BREAKTHROUGH_OPERATORS,
  CLASSIFICATION_LABELS,
  DECOMPOSITION_RULES,
  GENERATIVE_OPERATORS,
  MBC_CONDITIONS,
  NQ_CODES,
  S_LAYERS,
  STRUCTURAL_OPERATORS,
} from "../../src/domain/frame-core.js";
import {
  AnyOperator,
  AssignmentStatus,
  BreakthroughOperator,
  ClassificationLabel,
  DecompositionRule,
  GenerativeOperator,
  MbcCheck,
  NqCode,
  SLayer,
  StructuralOperator,
} from "../../static/refs/schemas/frame-schema.js";

function enumOptions(schema: { options: readonly string[] }): string[] {
  return [...schema.options];
}

function objectKeys(schema: { shape: Record<string, unknown> }): string[] {
  return Object.keys(schema.shape);
}

describe("FRAME convergence schema drift guard", () => {
  it("keeps non-pgEnum FRAME code families mirrored from the runtime constants", () => {
    expect(enumOptions(BreakthroughOperator)).toEqual([...BREAKTHROUGH_OPERATORS]);
    expect(enumOptions(DecompositionRule)).toEqual([...DECOMPOSITION_RULES]);
    expect(enumOptions(AnyOperator)).toEqual([...ANY_OPERATORS]);
    expect(enumOptions(StructuralOperator)).toEqual([...STRUCTURAL_OPERATORS]);
    expect(enumOptions(GenerativeOperator)).toEqual([...GENERATIVE_OPERATORS]);
    expect(enumOptions(AssignmentStatus)).toEqual([...ASSIGNMENT_STATUSES]);
    expect(enumOptions(ClassificationLabel)).toEqual([...CLASSIFICATION_LABELS]);
    expect(enumOptions(NqCode)).toEqual([...NQ_CODES]);
    expect(enumOptions(SLayer)).toEqual([...S_LAYERS]);
  });

  it("keeps MBC object keys mirrored from the runtime minimal-breakthrough conditions", () => {
    expect(objectKeys(MbcCheck)).toEqual([...MBC_CONDITIONS]);
  });
});
