import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, linkSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

function z(...args) {
  return spawnSync('./z', args, { cwd: import.meta.dirname, encoding: 'utf8' });
}

test('native builds reject aliases of the program and checksum graph', t => {
  const dir = mkdtempSync(join(tmpdir(), 'z-alias-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const graph = join(dir, 'crc16.z');
  const stream = join(dir, 'analyzer.z');
  copyFileSync(join(import.meta.dirname, 'crc16.z'), graph);
  copyFileSync(join(import.meta.dirname, 'analyzer.z'), stream);
  const original = readFileSync(graph);
  const hard = join(dir, 'hard');
  const symbolic = join(dir, 'symbolic');
  linkSync(graph, hard);
  symlinkSync(graph, symbolic);
  const upper = join(dir, 'CRC16.Z');
  const aliases = existsSync(upper) ? [upper, hard, symbolic] : [hard, symbolic];
  for (const input of [graph, stream]) {
    for (const output of aliases) {
      const result = z('build', input, '-o', output);
      assert.equal(result.status, 2, output);
      assert.match(result.stderr, /separate output file/);
      assert.deepEqual(readFileSync(graph), original);
      assert.deepEqual(readFileSync(output), original);
    }
  }
});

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

test('native output matches the interpreter and runs without Node or the graph', t => {
  const dir = mkdtempSync(join(tmpdir(), 'z-native-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const graph = join(dir, 'input.z');
  const binary = join(dir, 'native program');
  copyFileSync(join(import.meta.dirname, 'crc16.z'), graph);
  const build = z('build', graph, '-o', binary);
  assert.equal(build.status, 0, build.stderr);
  assert.equal(build.stderr, '');
  rmSync(graph);
  function run(hex) {
    return spawnSync(binary, [hex], { cwd: dir, env: { PATH: '' }, encoding: 'utf8' });
  }
  for (const hex of ['', '010300000002', '010300000002c40b', '313233343536373839', '80ff00']) {
    const native = run(hex);
    assert.equal(native.status, 0, native.stderr);
    assert.equal(native.stdout, z('run', 'crc16.z', hex).stdout);
  }
  for (const hex of ['123', 'zz']) assert.equal(run(hex).status, 2);

  copyFileSync(join(import.meta.dirname, 'crc16.z'), graph);
  assert.equal(z('set', graph, 'step.poly', '["u16",32773]').status, 0);
  assert.equal(z('build', graph, '-o', binary).status, 0);
  const changed = run('010300000002');
  assert.notEqual(changed.stdout.trim(), '0x0BC4');
  assert.equal(changed.stdout, z('run', graph, '010300000002').stdout);
  assert.equal(z('build', graph, '-o', graph).status, 2);
  assert.equal(z('check', graph).status, 0);
});

test('watch graph edits validate types, preserve dependencies and change the report', t => {
  const dir = mkdtempSync(join(tmpdir(), 'z-stream-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const graph = join(dir, 'analyzer.z');
  const checksum = join(dir, 'crc16.z');
  for (const name of ['analyzer.z', 'crc16.z']) {
    copyFileSync(join(import.meta.dirname, name), join(dir, name));
  }
  const original = readFileSync(graph, 'utf8');
  assert.equal(z('check', graph).status, 0);
  assert.equal(JSON.parse(z('get', graph, 'nodes.paired').stdout).type, 'bool');
  assert.equal(z('set', graph, 'nodes.paired', '1').status, 2);
  assert.equal(z('set', graph, 'nodes.paired', '"matches"').status, 2);
  assert.equal(readFileSync(graph, 'utf8'), original);
  assert.equal(z('build', graph, '-o', checksum).status, 2);
  assert.equal(z('set', graph, 'nodes.supported', '["eq","b1",3]').status, 0);
  const result = z('run', graph, 'examples/sample.log');
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.unsupported, 2);
  assert.equal(report.responses, 1);
  assert.equal(report.averageMs, 30);
});

test('setting a node keeps every other line unchanged', t => {
  const dir = mkdtempSync(join(tmpdir(), 'z-format-'));
  t.after(() => rmSync(dir, { recursive: true }));
  for (const name of ['crc16.z', 'analyzer.z']) copyFileSync(join(import.meta.dirname, name), join(dir, name));
  for (const [name, id, instruction] of [
    ['crc16.z', 'main.seed', '["u16",0]'], ['analyzer.z', 'nodes.supported', '["eq","b1",3]'],
  ]) {
    const file = join(dir, name);
    const before = readFileSync(file, 'utf8').split('\n');
    assert.equal(z('set', file, id, instruction).status, 0);
    const after = readFileSync(file, 'utf8').split('\n');
    assert.equal(after.length, before.length);
    assert.equal(after.filter((line, i) => line !== before[i]).length, 1);
  }
});

test('stream errors name the rule, node or report field', t => {
  const dir = mkdtempSync(join(tmpdir(), 'z-errors-'));
  t.after(() => rmSync(dir, { recursive: true }));
  copyFileSync(join(import.meta.dirname, 'crc16.z'), join(dir, 'crc16.z'));
  const file = join(dir, 'analyzer.z');
  for (const [edit, expected] of [
    [program => { program.rules[9][1] = ['not', 'count']; }, /^rules\[9\]: /],
    [program => { program.rules[4][2] = [1]; }, /rules\[4\]\.updates/],
    [program => { program.nodes.elapsed = ['sub', 'time', 'state.missing']; }, /^nodes\.elapsed: /],
    [program => { program.report.pending = 'state.pending'; }, /^report\.pending: /],
  ]) {
    const program = JSON.parse(readFileSync(join(import.meta.dirname, 'analyzer.z'), 'utf8'));
    edit(program);
    writeFileSync(file, JSON.stringify(program));
    const result = z('check', file);
    assert.equal(result.status, 2);
    assert.match(JSON.parse(result.stderr).error, expected);
  }
});

test('the interpreter evaluates a shared node once per block', t => {
  const dir = mkdtempSync(join(tmpdir(), 'z-shared-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const main = { x0: ['u16', 3] };
  for (let i = 1; i <= 100; i++) main['x' + i] = ['xor', 'x' + (i - 1), 'x' + (i - 1)];
  main.result = ['xor', 'x100', 'x0'];
  const file = join(dir, 'shared.z');
  writeFileSync(file, JSON.stringify({ main }));
  const result = spawnSync('./z', ['run', file, ''], { cwd: import.meta.dirname, encoding: 'utf8', timeout: 10000 });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), '0x0003');
});

test('a gap reset clears state written by events without a channel', t => {
  const dir = mkdtempSync(join(tmpdir(), 'z-reset-'));
  t.after(() => rmSync(dir, { recursive: true }));
  copyFileSync(join(import.meta.dirname, 'crc16.z'), join(dir, 'crc16.z'));
  const program = JSON.parse(readFileSync(join(import.meta.dirname, 'analyzer.z'), 'utf8'));
  program.rules.unshift(
    ['gap', ['eq', 'state.pending', 1], { malformed: ['add', 'malformed', 1] }],
    ['gap', true, { 'state.pending': 1 }, 'reset'],
  );
  const file = join(dir, 'analyzer.z');
  const log = join(dir, 'gap.log');
  writeFileSync(file, JSON.stringify(program));
  writeFileSync(log, 'watch: dropped=1\nwatch: dropped=1\n');
  const result = z('run', file, log);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).malformed, 0);
});

test('stream ratios print like JavaScript and unused helpers do not warn', t => {
  const dir = mkdtempSync(join(tmpdir(), 'z-ratio-'));
  t.after(() => rmSync(dir, { recursive: true }));
  copyFileSync(join(import.meta.dirname, 'crc16.z'), join(dir, 'crc16.z'));
  const file = join(dir, 'ratio.z');
  const log = join(dir, 'empty.log');
  writeFileSync(log, '');
  const pairs = [[0, 3], [40, 1], [1, 3], [1, 1e6], [1, 1e7], [1, 2 ** 24], [3, 3 * 2 ** 24], [1, 2 ** 44], [2 ** 53 - 1, 2]];
  const program = {
    stream: 'watch', checksum: 'crc16.z', state: ['seen'], totals: ['lines'], nodes: { one: ['add', 'lines', 1] },
    rules: [['frame', true, { lines: 'one' }]],
  };
  for (const [report, expected] of [
    [Object.fromEntries(pairs.map(([a, b], i) => ['r' + i, ['ratio', a, b]])),
      Object.fromEntries(pairs.map(([a, b], i) => ['r' + i, a / b]))],
    [{ lines: 'lines' }, { lines: 0 }],
  ]) {
    writeFileSync(file, JSON.stringify({ ...program, report }));
    const result = z('run', file, log);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.equal(result.stdout.trim(), JSON.stringify(expected));
  }
});
