#!/usr/bin/env bash
# Finish the 13 credit-failed "isolated giants" with Sonnet 4.6 (default).
# The studio cache skips any already-done instance, so this is safe to re-run.
set -u
cd /home/admin/codebases/ktree-reasoning/problem-studio || exit 2
PY=.venv-studio/bin/python
DIR=_tmp/genbatch; mkdir -p "$DIR"
LOG="$DIR/giants.log"; SUM="$DIR/giants.tsv"; : > "$SUM"
ITEMS=(
"Jean Bourgain|bourgain"
"Jean-Christophe Yoccoz|yoccoz"
"Efim Zelmanov|zelmanov"
"Wendelin Werner|werner"
"Stanislav Smirnov|smirnov"
"Martin Hairer|hairer"
"June Huh|huh"
"James Maynard|maynard"
"Hugo Duminil-Copin|duminil_copin"
"Jacques Tits|tits"
"Yves Meyer|meyer"
"László Lovász|lovasz"
"Avi Wigderson|wigderson"
)
pass=0; fail=0
for item in "${ITEMS[@]}"; do
  name="${item%%|*}"; slug="${item##*|}"
  echo "===== $(date +%H:%M:%S) $name -> $slug.ttl =====" >> "$LOG"
  timeout 900 "$PY" scripts/problem_studio.py generate "$name" --out "$slug" \
      --provider anthropic --max-iters 4 >> "$LOG" 2>&1
  rc=$?
  if [ "$rc" -eq 0 ]; then st=PASS; pass=$((pass+1)); else st="FAIL(rc=$rc)"; fail=$((fail+1)); fi
  printf '%s\t%s\t%s\n' "$st" "$slug" "$name" >> "$SUM"
done
echo "DONE pass=$pass fail=$fail" | tee -a "$SUM" >> "$LOG"
