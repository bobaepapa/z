import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

function run(t, modify) {
  const model = JSON.parse(readFileSync(new URL('./examples/frame.json', import.meta.url)));
  modify(model);
  const dir = mkdtempSync(join(tmpdir(), 'agent-language-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'frame.json');
  writeFileSync(file, JSON.stringify(model));
  const result = spawnSync(process.execPath, ['check.mts', file, 'examples/crc-rule.json'],
    { cwd: new URL('.', import.meta.url), encoding: 'utf8' });
  return { code: result.status, report: JSON.parse(result.stdout || result.stderr) };
}

test('valid model passes, including a reachable cycle', t => {
  assert.equal(run(t, m => m.transitions.push({ from: 'check', to: 'receive' })).code, 0);
});

test('missing guard gives the shortest reproducible path', t => {
  const { code, report } = run(t, m => delete m.transitions[1].when);
  assert.equal(code, 1);
  assert.deepEqual(report, { status: 'violation', rule: 'reject-bad-crc', input: 'crc_invalid',
    start: 'receive', path: [
      { location: '/transitions/0', from: 'receive', to: 'check' },
      { location: '/transitions/1', from: 'check', to: 'dispatch' }
    ] });
});

test('initial state is checked', t => {
  const { code, report } = run(t, m => { m.start = 'dispatch'; });
  assert.equal(code, 1);
  assert.deepEqual(report.path, []);
});

test('misspelled guard is rejected', t => {
  assert.equal(run(t, m => { m.transitions[0].whenn = 'crc_valid'; }).code, 2);
});
