import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';

const sample = readFileSync(new URL('examples/sample.log', import.meta.url), 'utf8');
const [tx, foreign, rx, poll] = sample.split('\n');
const directory = mkdtempSync(join(tmpdir(), 'z-log-'));
after(() => rmSync(directory, { recursive: true }));

function run(input) {
  const path = join(directory, 'capture.log');
  writeFileSync(path, input);
  const result = spawnSync(process.execPath, ['analyze.mts', path], {
    encoding: 'utf8', cwd: import.meta.dirname,
  });
  assert.equal(result.status, 0, result.stderr);
  return { report: JSON.parse(result.stdout), errors: result.stderr };
}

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
