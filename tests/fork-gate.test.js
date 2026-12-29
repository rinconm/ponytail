#!/usr/bin/env node
// Fork tests: fork/band-check.sh decides whether a `claude plugin test` run may pass the gate.
const assert = require('assert');
const path = require('path');
const { spawnSync } = require('child_process');
const { test } = require('node:test');

const check = out => spawnSync('sh', [path.join(__dirname, '..', 'fork', 'band-check.sh')], { input: out, encoding: 'utf8' }).status;
const KNOWN = '(fail) the row takes bodyColumns only in the terminal, where a Button is as wide as its cells [22.07ms]\n';

test('all passing, or only known failures, passes', () => {
  assert.equal(check('(pass) a [1ms]\n\n 56 pass\n 0 fail\n'), 0);
  assert.equal(check('(pass) a [1ms]\n\n 56 pass\n'), 0);
  assert.equal(check('(pass) a [1ms]\n' + KNOWN + '\n 55 pass\n 1 fail\n'), 0);
});

test('a new failure fails', () => {
  assert.notEqual(check('(fail) band level is per session [3ms]\n\n 55 pass\n 1 fail\n'), 0);
});

test('a run that tested nothing fails', () => {
  assert.notEqual(check(' 0 pass\n'), 0);
  assert.notEqual(check('error: cannot load tests/band.test.tsx\n'), 0);
  assert.notEqual(check(''), 0);
});

test('failures the check cannot name fail', () => {
  // The summary counts more failures than there are "(fail) name" lines: a load error or a new output format.
  assert.notEqual(check(KNOWN + '\n 54 pass\n 2 fail\n'), 0);
  assert.notEqual(check('FAILED band level [3ms]\n\n 55 pass\n 1 fail\n'), 0);
});
