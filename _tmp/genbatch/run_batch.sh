#!/usr/bin/env bash
# Batch generator for the "isolated giants" list — runs problem_studio.py per name.
# Logs to _tmp/genbatch/. _tmp/ is gitignored, so this driver isn't committed.
set -u
cd /home/admin/codebases/ktree-reasoning/problem-studio || exit 2
PY=.venv-studio/bin/python
DIR=_tmp/genbatch
mkdir -p "$DIR"
LOG="$DIR/run.log"; SUM="$DIR/summary.tsv"
: > "$SUM"
ITEMS=(
"Sergei Sobolev|sobolev"
"Emil Post|post"
"Mark Krein|krein"
"Hermann Grassmann|grassmann"
"Blaise Pascal|pascal"
"Christiaan Huygens|huygens"
"Jesse Douglas|douglas"
"Enrico Bombieri|bombieri"
"Gerd Faltings|faltings"
"Shigefumi Mori|mori"
"Edward Witten|witten"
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
  echo "===== $(date +%H:%M:%S) GENERATE: $name -> $slug.ttl =====" >> "$LOG"
  timeout 900 "$PY" scripts/problem_studio.py generate "$name" --out "$slug" --mcp none --max-iters 4 >> "$LOG" 2>&1
  rc=$?
  if [ "$rc" -eq 0 ]; then st=PASS; pass=$((pass+1)); else st="FAIL(rc=$rc)"; fail=$((fail+1)); fi
  printf '%s\t%s\t%s\n' "$st" "$slug" "$name" >> "$SUM"
  echo "----- $st : $name -----" >> "$LOG"
done
echo "DONE pass=$pass fail=$fail total=$((pass+fail))" | tee -a "$SUM" >> "$LOG"
