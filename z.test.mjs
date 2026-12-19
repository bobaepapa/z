import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

function z(...args) {
  return spawnSync('./z', args, { cwd: import.meta.dirname, encoding: 'utf8' });
}

test('CRC graph handles empty input, sample request, check string and complete frame', () => {
  for (const [input, expected] of [
    ['', '0xFFFF'], ['010300000002', '0x0BC4'],
    ['313233343536373839', '0x4B37'], ['010300000002C40B', '0x0000'],
  ]) {
    const result = z('run', 'crc16.z', input);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), expected);
  }
});

test('watch analysis matches the reference and uses the selected graph', t => {
  const log = 'examples/sample.log';
  const reference = spawnSync(process.execPath, ['analyze.mts', log], {
    cwd: import.meta.dirname, encoding: 'utf8',
  });
  const result = z('analyze', 'crc16.z', log);
  assert.equal(reference.status, 0, reference.stderr);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, reference.stdout);
  assert.equal(result.stderr, 'line 8: CRC CH1/slot1 RX\n');
  assert.equal(result.stderr, reference.stderr);

  const dir = mkdtempSync(join(tmpdir(), 'z-watch-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, 'changed.z');
  copyFileSync(join(import.meta.dirname, 'crc16.z'), file);
  assert.equal(z('set', file, 'main.seed', '["u16",0]').status, 0);
  const changed = z('analyze', file, log);
  assert.equal(changed.status, 0, changed.stderr);
  assert.equal(JSON.parse(changed.stdout).crcErrors, 9);
});

test('invalid hex is rejected before evaluation', () => {
  for (const input of ['123', 'aaZZ']) assert.equal(z('run', 'crc16.z', input).status, 2);
});

test('node edits are checked before replacing the file', t => {
  const dir = mkdtempSync(join(tmpdir(), 'z-graph-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, 'program.z');
  copyFileSync(join(import.meta.dirname, 'crc16.z'), file);
  const original = readFileSync(file, 'utf8');
  for (const [id, instruction, reason] of [
    ['step.poly', ['u16', 65536], /step.poly/],
    ['step.feedback', ['xor', 'odd', 'poly'], /must be u16/],
    ['step.shifted', ['shr', 'feedback', 1], /cycle/],
    ['step.shifted', ['shr', 'missing', 1], /unknown reference/],
  ]) {
    const result = z('set', file, id, JSON.stringify(instruction));
    assert.equal(result.status, 2);
    assert.match(JSON.parse(result.stderr).error, reason);
    assert.equal(readFileSync(file, 'utf8'), original);
  }
  assert.equal(z('set', file, 'main.seed', '["u16",0]').status, 0);
  assert.equal(z('check', file).status, 0);
  assert.deepEqual(JSON.parse(z('get', file, 'main.seed').stdout),
    { id: 'main.seed', type: 'u16', instruction: ['u16', 0] });
  assert.equal(z('run', file, '').stdout.trim(), '0x0000');
});
