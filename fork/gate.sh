#!/bin/sh
# Exit 0 = this tree is safe to publish to the fork's default branch.
# Runs upstream's node tests and the band tests; a failure is allowed only if it is
# listed in fork/known-failures.txt. tests/correctness.test.js is skipped: it needs
# Python pandas, which upstream installs only in its CI.
cd "$(dirname "$0")/.." || exit 1
claude="$(command -v claude || echo "$HOME/.local/bin/claude")"
status=0
for f in tests/*.test.js; do
    [ "$f" = tests/correctness.test.js ] && continue
    node --test "$f" >/dev/null 2>&1 || { echo "FAIL $f"; status=1; }
done
"$claude" plugin test . 2>&1 | sh fork/band-check.sh || status=1
exit $status
