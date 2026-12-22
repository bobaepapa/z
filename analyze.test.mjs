import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';

const sample = readFileSync(new URL('examples/sample.log', import.meta.url), 'utf8');
const [tx, foreign, rx, poll] = sample.split('\n');
const directory = mkdtempSync(join(tmpdir(), 'zera-log-'));
const binary = join(directory, 'analyzer');
before(() => {
  const build = spawnSync('./zera', ['build', 'analyzer.zr', '-o', binary], {
    cwd: import.meta.dirname, encoding: 'utf8',
  });
  assert.equal(build.status, 0, build.stderr);
  assert.equal(build.stderr, '');
});
after(() => rmSync(directory, { recursive: true }));

function run(input) {
  const path = join(directory, 'capture.log');
  writeFileSync(path, input);
  const result = spawnSync(process.execPath, ['analyze.mts', path], {
    encoding: 'utf8', cwd: import.meta.dirname,
  });
  assert.equal(result.status, 0, result.stderr);
  const native = spawnSync(binary, [path], { cwd: directory, encoding: 'utf8', env: { PATH: '' } });
  assert.equal(native.status, 0, native.stderr);
  assert.equal(native.stderr, result.stderr);
  assert.equal(native.stdout, result.stdout);
  return { report: JSON.parse(result.stdout), errors: result.stderr };
}

test('readline terminators preserve records and diagnostic line numbers', () => {
  const expected = run(sample);
  for (const separator of ['\r', '\r\n', '\u2028', '\u2029']) {
    assert.deepEqual(run(sample.trimEnd().replaceAll('\n', separator)), expected);
  }
  assert.deepEqual(run(sample.replace('\n', '\r\n').replace('POLL ESP_OK\n', 'POLL ESP_OK\r')), expected);
});

test('every JavaScript whitespace separator within a line preserves valid RX frames', () => {
  const separators = [];
  for (let code = 0; code <= 0xffff; code++) {
    const ch = String.fromCharCode(code);
    if (/\s/.test(ch) && !/[\r\n\u2028\u2029]/.test(ch)) separators.push(ch);
  }
  const capture = separators.flatMap(ch => [tx, rx.replace('len=9 ', 'len=9' + ch)]);
  const { report } = run(capture.join('\n'));
  assert.equal(report.responses, separators.length);
  assert.equal(report.malformed, 0);
  assert.equal(report.averageMs, 30);
});

test('an empty RX payload after a separator leaves the request pending', () => {
  for (const padding of ['  ', ' ', '\t', '\u00a0', ' \u00a0\t']) {
    const { report } = run([tx, 'watch 110ms CH1/slot1 RX len=9' + padding, rx].join('\n'));
    assert.equal(report.malformed, 1);
    assert.equal(report.responses, 1);
    assert.equal(report.unresolved, 0);
  }
});

test('embedded NUL bytes cannot start a record or hide a malformed payload', () => {
  const damaged = rx.replace('3B F3', '00 00');
  const { report, errors } = run(['console\0' + tx, rx, tx, rx + '\0tail', rx, damaged].join('\r'));
  assert.equal(report.requests, 1);
  assert.equal(report.unmatched, 1);
  assert.equal(report.malformed, 1);
  assert.equal(report.responses, 1);
  assert.equal(errors, 'line 6: CRC CH1/slot1 RX\n');
});

test('slot numbers match regardless of zero padding', () => {
  const padded = rx.replace('slot1', 'slot01');
  const { report, errors } = run([tx, padded, padded.replace('3B F3', '00 00')].join('\n'));
  assert.equal(report.responses, 1);
  assert.equal(report.averageMs, 30);
  assert.equal(errors, 'line 3: CRC CH1/slot1 RX\n');
});

test('invalid payloads, unsupported functions and unmatched frames', () => {
  const { report } = run([
    'console ready', tx, rx.replace('len=9', 'len=8'), rx.replace('04 00', '04 GG'),
    rx.replace('130ms', '90ms'), rx, tx.replace('03 00 00 00 02 C4 0B', '06 00 01 00 03 98 0B'),
    'watch 999ms CH1/slot1 TX len=260 01 03 ... (+258)',
  ].join('\n'));
  assert.equal(report.responses, 1);
  assert.equal(report.malformed, 3);
  assert.equal(report.unmatched, 1);
  assert.equal(report.unsupported, 1);
});

test('stream runner checks the graph and reports missing files', () => {
  const result = spawnSync('./zera', ['run', 'analyzer.zr', 'examples/sample.log'], {
    cwd: import.meta.dirname, encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), run(sample).report);
  assert.equal(spawnSync(binary, [join(directory, 'missing')]).status, 2);
});

test('synthetic capture separates lost records, corrupt frames and silence', () => {
  const { report, errors } = run(sample);
  assert.deepEqual(report, {
    requests: 5, responses: 2, exceptions: 0, timeouts: 1,
    crcErrors: 1, malformed: 1, unmatched: 1, dropped: 2, unsupported: 0,
    unresolved: 2, averageMs: 40, maxMs: 50,
  });
  assert.match(errors, /line 8: CRC CH1\/slot1 RX/);
});

test('exception completes a request without a latency sample', () => {
  const { report } = run(tx + '\nwatch 180ms CH1/slot1 RX len=5 01 83 02 C0 F1');
  assert.equal(report.exceptions, 1);
  assert.equal(report.unresolved, 0);
  assert.equal(report.averageMs, null);
  assert.equal(report.maxMs, null);
});

test('a gap, poll boundary or EOF cannot establish a timeout', () => {
  const empty = 'watch 900ms CH1/slot1 RX len=0  (무응답)';
  const { report } = run([tx, poll, empty, tx, 'watch: dropped=1', empty, tx].join('\r\n'));
  assert.equal(report.unresolved, 3);
  assert.equal(report.timeouts, 0);
});

test('silence on another slot leaves the original request pending', () => {
  const { report } = run([tx, 'watch 110ms CH1/slot2 RX len=0  (무응답)', rx].join('\n'));
  assert.equal(report.responses, 1);
  assert.equal(report.averageMs, 30);
  assert.equal(report.unmatched, 1);
  assert.equal(report.timeouts, 0);
});

test('a truncated record only interrupts its own channel', () => {
  const { report } = run([tx, tx.replace('CH1', 'CH2'), 'watch 110ms CH2/slot1 RX len=7',
    rx, rx.replace('CH1', 'CH2')].join('\n'));
  assert.equal(report.responses, 1);
  assert.equal(report.averageMs, 30);
  assert.equal(report.malformed, 1);
  assert.equal(report.unresolved, 1);
});

test('interleaved channels keep separate pending requests', () => {
  const { report } = run([tx, tx.replace('CH1', 'CH2'), foreign,
    rx.replace('CH1', 'CH2'), rx].join('\n'));
  assert.equal(report.responses, 2);
  assert.equal(report.unmatched, 1);
});

test('fractional means print the same digits in both analyzers', () => {
  for (const [delays, mean] of [[[0, 0, 1], 1 / 3], [[40, 40, 40, 40, 40, 40, 40, 40, 40, 41], 40.1]]) {
    const { report } = run(delays.flatMap(delay => [tx, rx.replace('130ms', (100 + delay) + 'ms')]).join('\n'));
    assert.equal(report.averageMs, mean);
  }
});
