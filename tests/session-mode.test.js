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
