// Unit tests for the feed's claim extractor — ADR-0023 (S8).
//
// This function decides what a session SEES. Getting it wrong is silent in both
// directions: too greedy and the feed becomes the firehose it replaces; too
// narrow and an agent never learns its premise moved. Payload shapes differ per
// entity, so each arm is pinned against the shape the emitter actually sends.
import { describe, expect, it } from "vitest";

import { claimIdsInEvent } from "../../src/application/frame/session-feed.js";

describe("claimIdsInEvent", () => {
  it("reads `id` as the claim ONLY on Claim* events", () => {
    expect(claimIdsInEvent("ClaimUpdated", { id: "c1" })).toEqual(["c1"]);
    expect(claimIdsInEvent("ClaimCreated", { id: "c1" })).toEqual(["c1"]);
    expect(claimIdsInEvent("ClaimDeleted", { id: "c1" })).toEqual(["c1"]);
    expect(claimIdsInEvent("ClaimDemoted", { id: "c1" })).toEqual(["c1"]);
  });

  it("does NOT read `id` on other entities — that is the evidence's own id", () => {
    // The bug this prevents: EvidenceCreated{id: 'e1', claimId: 'c1'} scoping
    // the feed to 'e1', which matches no disposition and hides the event.
    expect(claimIdsInEvent("EvidenceCreated", { id: "e1", claimId: "c1" })).toEqual(["c1"]);
    expect(claimIdsInEvent("VerificationCreated", { id: "v1", claimId: "c1" })).toEqual(["c1"]);
  });

  it("reads both ends of a relationship", () => {
    const ids = claimIdsInEvent("ClaimRelationshipCreated", {
      id: "r1", fromClaimId: "c1", toClaimId: "c2",
    });
    expect(ids.sort()).toEqual(["c1", "c2"]);
  });

  it("reads array payloads: conflicts, justification members, sweep demotions", () => {
    expect(claimIdsInEvent("ClaimConflictRaised", { claimIds: ["c1", "c2"] }).sort()).toEqual(["c1", "c2"]);
    expect(claimIdsInEvent("JustificationSetCreated", { claimId: "c1", members: ["c2"] }).sort()).toEqual(["c1", "c2"]);
    expect(claimIdsInEvent("SweepCompleted", { demotedClaimIds: ["c9"] })).toEqual(["c9"]);
  });

  it("reads a citation's citing claim", () => {
    expect(claimIdsInEvent("CitationCreated", { id: "x", citingClaimId: "c1" })).toEqual(["c1"]);
  });

  it("reads a CLAIM lease subject, and only when the subject IS a claim", () => {
    expect(claimIdsInEvent("LeaseAcquired", { subjectType: "claim", subjectId: "c1" })).toEqual(["c1"]);
    expect(claimIdsInEvent("LeaseReleased", { subjectType: "claim", subjectId: "c1" })).toEqual(["c1"]);
    // A direction id is not a claim id; treating it as one would put a stranger
    // in someone's feed on an id collision.
    expect(claimIdsInEvent("LeaseAcquired", { subjectType: "direction", subjectId: "d1" })).toEqual([]);
  });

  it("de-duplicates — one event naming a claim twice is still one hit", () => {
    expect(claimIdsInEvent("JustificationSetCreated", { claimId: "c1", members: ["c1", "c1"] })).toEqual(["c1"]);
  });

  it("survives payloads that carry nothing it understands", () => {
    expect(claimIdsInEvent("ApiCallUsageRecorded", { operation: "GetClaim" })).toEqual([]);
    expect(claimIdsInEvent("ClaimUpdated", null)).toEqual([]);
    expect(claimIdsInEvent("ClaimUpdated", "not an object")).toEqual([]);
    expect(claimIdsInEvent("ClaimUpdated", { id: 42 })).toEqual([]);
    expect(claimIdsInEvent("ClaimUpdated", { id: "" })).toEqual([]);
    expect(claimIdsInEvent("JustificationSetCreated", { members: "not an array" })).toEqual([]);
  });
});
