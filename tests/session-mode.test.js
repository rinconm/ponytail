#!/usr/bin/env node
// Fork tests: the live mode belongs to one Claude Code session (fork/README.md).
// Kept apart from hooks.test.js so upstream releases merge without conflicts.

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { test } = require('node:test');

const root = path.join(__dirname, '..');
for (const name of ['CLAUDE_CONFIG_DIR', 'PLUGIN_DATA', 'COPILOT_PLUGIN_DATA', 'PONYTAIL_SUBAGENT_MATCHER',
  'QODER_SESSION_ID', 'CLAUDE_PROJECT_DIR', 'CURSOR_VERSION', 'CURSOR_PROJECT_DIR', 'CODEBUDDY_PLUGIN_ROOT',
  'CODEBUDDY_CONFIG_DIR', 'PONYTAIL_DEFAULT_MODE', 'XDG_CONFIG_HOME']) delete process.env[name];

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponytail-session-'));
process.on('exit', () => fs.rmSync(temp, { recursive: true, force: true }));

// One home per test; every session in it starts in the same project folder.
function world(name) {
  const home = path.join(temp, name);
  const env = { HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: path.join(home, 'xdg'), CLAUDE_PROJECT_DIR: '/work/shared' };
  const modes = path.join(home, '.claude', 'ponytail-modes');
  const run = (script, payload, extra = {}) => spawnSync(process.execPath, [path.join(root, 'hooks', script)], {
    env: { ...process.env, ...env, ...extra },
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
    encoding: 'utf8',
  });
  return {
    home,
    modes,
    shared: path.join(home, '.claude', '.ponytail-active'),
    file: id => path.join(modes, 'session-' + id),
    mode: id => { try { return fs.readFileSync(path.join(modes, 'session-' + id), 'utf8'); } catch (e) { return null; } },
    // The per-folder files upstream writes: everything in ponytail-modes that is not a session file.
    folderFiles: () => { try { return fs.readdirSync(modes).filter(f => !f.startsWith('session-')); } catch (e) { return []; } },
    start: (id, source = 'startup', extra) => run('ponytail-activate.js', { source, session_id: id }, extra),
    prompt: (id, prompt) => run('ponytail-mode-tracker.js', { prompt, session_id: id }),
    subagent: (payload, extra) => run('ponytail-subagent.js', payload, extra),
    run,
  };
}

test('session switch stays in its session', () => {
  const w = world('switch');
  w.prompt('B', '/ponytail ultra');
  w.prompt('A', '/ponytail off');
  assert.equal(w.mode('A'), 'off');
  assert.equal(w.mode('B'), 'ultra');
  assert.deepEqual(w.folderFiles(), [], 'a session switch must not write the per-folder file');
  assert.equal(fs.existsSync(w.shared), false, 'a session switch must not write the shared flag');
});

test('stop ponytail writes off for its session only', () => {
  const w = world('stop');
  w.prompt('B', '/ponytail full');
  w.prompt('A', 'stop ponytail');
  assert.equal(w.mode('A'), 'off');
  assert.equal(w.mode('B'), 'full');
});

test('bad session id falls back to the per-folder mode', () => {
  for (const [i, id] of ['', '../x', 'a b', 'x'.repeat(129), 7].entries()) {
    const w = world('bad' + i);
    w.prompt(id, '/ponytail lite');
    const all = fs.readdirSync(w.modes);
    assert.deepEqual(all.filter(f => f.startsWith('session-')), [], `no session file for id ${JSON.stringify(id)}`);
    assert.equal(all.length, 1, 'the per-folder file is written as before');
    assert.equal(fs.readFileSync(w.shared, 'utf8'), 'lite');
    assert.equal(fs.existsSync(path.join(w.home, '.claude', 'x')), false);
  }
});

const FULL = /PONYTAIL MODE ACTIVE — level: full/;

test('new session leaves others alone', () => {
  const w = world('newsession');
  w.start('A');
  w.prompt('A', '/ponytail off');
  assert.match(w.start('B').stdout, FULL);
  assert.equal(w.mode('B'), 'full');
  assert.equal(w.mode('A'), 'off');
  // A new session whose default is off must not switch a running one off either.
  w.prompt('A', '/ponytail ultra');
  assert.equal(w.start('C', 'startup', { PONYTAIL_DEFAULT_MODE: 'off' }).stdout, '');
  assert.equal(w.mode('C'), 'off');
  assert.equal(w.mode('A'), 'ultra');
});

test('compact keeps own mode', () => {
  const w = world('compact');
  w.start('A');
  w.start('B');
  w.prompt('B', '/ponytail off');
  assert.match(w.start('A', 'compact').stdout, FULL);
  assert.equal(w.mode('A'), 'full');
  assert.equal(w.start('B', 'compact').stdout, '');
  assert.equal(w.mode('B'), 'off');
});

test('resume keeps own mode', () => {
  const w = world('resume');
  w.start('A');
  w.prompt('A', 'stop ponytail');
  assert.equal(w.start('A', 'resume').stdout, '', 'a session switched off stays off when resumed');
  assert.equal(w.mode('A'), 'off');
  w.prompt('A', '/ponytail ultra');
  assert.match(w.start('A', 'resume').stdout, /PONYTAIL MODE ACTIVE — level: ultra/);
});

test('resume without a file gets the default', () => {
  const w = world('resumefresh');
  assert.match(w.start('C', 'resume').stdout, FULL);
  assert.equal(w.mode('C'), 'full');
  assert.match(w.start('D', 'compact').stdout, FULL);
});

test('clear resets to default', () => {
  const w = world('clear');
  w.start('A');
  w.prompt('A', '/ponytail off');
  assert.match(w.start('A', 'clear').stdout, FULL);
  assert.equal(w.mode('A'), 'full');
});

test('old session files are pruned at startup', () => {
  const w = world('prune');
  w.start('old');
  w.start('recent');
  w.run('ponytail-activate.js', { source: 'startup' }); // no session id: writes the per-folder file
  const [folderFile] = w.folderFiles();
  const day = 24 * 60 * 60 * 1000;
  const age = (file, days) => fs.utimesSync(file, new Date(Date.now() - days * day), new Date(Date.now() - days * day));
  age(w.file('old'), 31);
  age(w.file('recent'), 29);
  age(path.join(w.modes, folderFile), 400);
  w.start('A', 'compact');
  assert.notEqual(w.mode('old'), null, 'only a startup prunes');
  w.start('B');
  assert.equal(w.mode('old'), null);
  assert.equal(w.mode('recent'), 'full');
  assert.deepEqual(w.folderFiles(), [folderFile], 'per-folder files are never pruned');
});

test('subagent follows its parent session', () => {
  const w = world('subagent');
  w.run('ponytail-activate.js', { source: 'startup' }); // per-folder file says full
  w.start('A');
  w.start('B');
  w.prompt('A', '/ponytail off');
  assert.equal(w.subagent({ session_id: 'A', agent_type: 'general-purpose' }).stdout, '');
  assert.match(w.subagent({ session_id: 'B', agent_type: 'general-purpose' }).stdout, FULL);
});

test('subagent of a session with no file gets the default', () => {
  const w = world('subagentfresh');
  assert.match(w.subagent({ session_id: 'Z' }).stdout, FULL);
  assert.equal(w.subagent({ session_id: 'Z' }, { PONYTAIL_DEFAULT_MODE: 'off' }).stdout, '');
});

test('subagent with no stdin payload uses the per-folder mode', () => {
  const w = world('subagentnostdin');
  assert.equal(w.subagent('').stdout, '', 'no per-folder file: off, as upstream');
  w.run('ponytail-activate.js', { source: 'startup' });
  assert.match(w.subagent('').stdout, FULL);
  assert.match(w.subagent('not json').stdout, FULL);
});

test('subagent matcher still works with a session', () => {
  const w = world('subagentmatcher');
  w.start('B');
  const matcher = { PONYTAIL_SUBAGENT_MATCHER: 'explore' };
  assert.equal(w.subagent({ session_id: 'B', agent_type: 'general' }, matcher).stdout, '');
  assert.match(w.subagent({ session_id: 'B', agent_type: 'Explore' }, matcher).stdout, FULL);
});

test('a session in use is not pruned, however long ago its mode was set', () => {
  const w = world('pruneactive');
  w.start('A');
  w.prompt('A', '/ponytail off');
  const old = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
  fs.utimesSync(w.file('A'), old, old);
  w.prompt('A', 'an ordinary prompt');
  w.start('B');
  assert.equal(w.mode('A'), 'off');
});
