// ADR-0021 (S4): a premise-bearing write must declare an acting session in
// which every premise is 'accepted'. Most suites use justification sets and
// depends_on edges as FIXTURES for something else (dirty propagation, sweeps,
// briefs), so they need the gate satisfied, not exercised.
//
// This helper does exactly that and nothing more: it opens one session per
// context (lazily, so a suite that never builds a premise never creates one)
// and disposes the named premises 'accepted' before handing back the
// frameSessionId. Suites that TEST the gate — use-forces-disposition,
// premise-gate-completeness, session-required — deliberately do not use it.

type Inject = (url: string, payload?: unknown) => Promise<{ statusCode: number; body: string; json: () => any }>;

export interface PremiseSession {
  /** The acting session id, opening one on first use. */
  id(): Promise<string>;
  /** Dispose each claim 'accepted' in the acting session, then return its id. */
  accept(...claimIds: string[]): Promise<string>;
}

export function premiseSession(
  post: Inject,
  problemId: string,
  agentId: string,
  startedAt = "2026-01-01T00:00:00.000Z",
): PremiseSession {
  let opening: Promise<string> | null = null;

  const id = () => {
    if (opening === null) {
      opening = post("/frame-sessions", {
        problemId,
        agentId,
        formalizationLevel: "FL-2",
        startedAt,
      }).then((res) => {
        if (res.statusCode !== 201) {
          throw new Error(`premiseSession: could not open a frame session (${res.statusCode}) ${res.body}`);
        }
        return String(res.json().id);
      });
    }
    return opening;
  };

  // Disposition is unique per (session, claim), so re-posting one is a wasted
  // round trip in every fixture that reuses a premise. Remember them.
  const accepted = new Set<string>();

  const accept = async (...claimIds: string[]) => {
    const frameSessionId = await id();
    for (const claimId of claimIds) {
      if (accepted.has(claimId)) continue;
      const res = await post("/session-assessments", { frameSessionId, claimId, disposition: "accepted" });
      // 409 means it is already disposed — the state the caller wanted.
      // Anything else is a fixture bug worth failing loudly on.
      if (res.statusCode !== 201 && res.statusCode !== 409) {
        throw new Error(`premiseSession: could not accept ${claimId} (${res.statusCode}) ${res.body}`);
      }
      accepted.add(claimId);
    }
    return frameSessionId;
  };

  return { id, accept };
}
