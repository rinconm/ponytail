#!/bin/sh
# Reads the output of `claude plugin test .` on stdin. Exit 0 only when tests ran, every
# failure the summary counts is named in a "(fail) name [time]" line, and every named
# failure is listed in fork/known-failures.txt.
dir="$(dirname "$0")"
out="$(cat)"
count() { echo "$out" | sed -n "s/^ *\([0-9][0-9]*\) $1\$/\1/p" | tail -1; }
pass="$(count pass)"
fail="$(count fail)"
[ "${pass:-0}" -gt 0 ] || { echo "FAIL band: no test passed"; exit 1; }
named="$(echo "$out" | sed -n 's/^(fail) \(.*\) \[[0-9.]*ms\]$/\1/p')"
[ "${fail:-0}" -eq "$(echo "$named" | grep -c .)" ] || { echo "FAIL band: ${fail} failures, not all named"; exit 1; }
new="$(echo "$named" | grep -vxFf "$dir/known-failures.txt")"
[ -z "$new" ] || { echo "FAIL band: $new"; exit 1; }
exit 0
