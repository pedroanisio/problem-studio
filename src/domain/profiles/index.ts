// src/domain/profiles — concrete kernel profiles.
//
// Each profile binds the abstract kernel (src/domain/kernel) to one domain's
// vocabulary and invariants. Two domains, one kernel: the shared structure is
// reused; only the nouns and the domain-specific rules differ.

export { problemStudioProfile, CLAIM_LIFECYCLE } from "./problemStudio.js";
export { consultingProfile, SCOPE_LEVELS } from "./consulting.js";
