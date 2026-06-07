# math-solver — discovery ladder & worked examples

Companion to `../SKILL.md`. The core skill RECOGNIZES known objects and VERIFIES values
(reliability); producing *new* mathematics needs the two disciplines below. Neither is a stop —
each ends in another LAW-3 frame.

## The discovery ladder (for NEW mathematics)

- **Escalation ladder (don't stop at the witness).** A numerically-witnessed identity is a
  CONJECTURE, not a result. Escalate: (1) conjecture → tag `NUMERICALLY-WITNESSED(precision,
  regime)`; (2) attempt a real proof through the domain's *genuine* criterion — for irrationality,
  the Diophantine smallness criterion on cleared-denominator linear forms (integers q_n,p_n with
  0 ≠ q_nθ−p_n → 0), NOT a "race < 1" heuristic, which only motivates; (3) if no proof, tag
  `CONJECTURED` and state the EXACT remaining gap. False-positive "progress" lives precisely in
  stopping at step 1 and narrating it as more (LAW 4).
- **Reduction to a sharper open sub-problem is a prized deliverable.** Converting a vague open
  target into a crisp, falsifiable sub-question (e.g. "does a G-isolating kernel with degree-n —
  not degree-4n — moments exist?") is genuine progress and a valid END-OF-ROUND output. It is NOT a
  stop: under LAW 3 you then attack the sub-problem. Reward sharpening the problem over narrating
  motion around it.
- **Pre-register each frame (the error canary).** Before computing in a new frame, write down
  (a) the success criterion — what outcome would count as a NEW verified object — and (b) the
  falsifier — what result would instead signal YOUR error. For a famously-open target, "I seem to
  have proved it / race < 1" is the falsifier FIRING: treat an anomalously good result as a bug hunt
  (LAW 2 / G6 / G10 / G14), not a celebration.

## Worked circuit-breaker #1 — the call that ends "it diverges"  [LAW 2]

```bash
printf 'default(realprecision,80); zt=exp(2*Pi*I*7/20);
        al=-4*sum(n=0,9, prod(j=1,n,(1+zt^j)^2)*zt^(n+1));
        print("alpha=",al); print("algdep=",algdep(al,8));' \
  | docker exec -i "$(docker ps --format '{{.Names}}' | grep pari)" /usr/bin/gp -q
# alpha = 10.000... - 2.546914943989...*I
# algdep = x^8 - 80*x^7 + 2944*x^6 - 64640*x^5 + 920576*x^4 - 8663040*x^3
#          + 52383744*x^2 - 185466880*x + 293666816
```
`algdep` returns a clean degree-8 polynomial ⇒ α **exists** and is algebraic — which instantly
refutes any "the limit doesn't exist." Run it BEFORE judging the value, not after a correction.

## Worked circuit-breaker #2 — the call that ends "this reframing is progress"  [G10 · LAW 4]

A PSLQ "hit" is only as trustworthy as its precision. The artifact-catching check — same vector,
two precisions:
```bash
for dps in 50 120; do
  printf 'default(realprecision,%s); v=<FORM>; print(algdep(v,6));' "$dps" \
    | docker exec -i "$(docker ps --format '{{.Names}}' | grep pari)" /usr/bin/gp -q
done
# REAL relation:  same small-height polynomial at BOTH 50 and 120 -> admit as VERIFIED;
#                 it is a NEW object only if absent from the G2 published prior art (LAW 4)
# ARTIFACT:       degree-6 with ~18-digit coefficients at 50, GONE or DIFFERENT at 120 -> reject
```
A clean, precision-stable, small-height polynomial is a VERIFIED relation; it is a NEW object only
if absent from the G2 prior art — then escalate it up the ladder. A high-degree, high-coefficient
hit that changes when you raise precision is the false positive LAW 4 + G10 exist to kill: tag it
`REFRAMING` and switch frames. Run this BEFORE announcing a reframing as progress.
