import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { context, references } from './context.mts';
import { applyChanges, findPart } from './edit.mts';
import { find } from './find.mts';
import * as vocabulary from './help.mts';
import { streamDriver } from './stream.mts';

function zera(...args) {
  return spawnSync('./zera', args, { cwd: import.meta.dirname, encoding: 'utf8' });
}

test('native builds reject aliases of the program and checksum graph', t => {
  const dir = mkdtempSync(join(tmpdir(), 'zera-alias-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const graph = join(dir, 'crc16.zr');
  const stream = join(dir, 'analyzer.zr');
  copyFileSync(join(import.meta.dirname, 'crc16.zr'), graph);
  copyFileSync(join(import.meta.dirname, 'analyzer.zr'), stream);
  const original = readFileSync(graph);
  const hard = join(dir, 'hard');
  const symbolic = join(dir, 'symbolic');
  linkSync(graph, hard);
  symlinkSync(graph, symbolic);
  const upper = join(dir, 'CRC16.ZR');
  const aliases = existsSync(upper) ? [upper, hard, symbolic] : [hard, symbolic];
  for (const input of [graph, stream]) {
    for (const output of aliases) {
      const result = zera('build', input, '-o', output);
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
    const result = zera('run', 'crc16.zr', input);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), expected);
  }
});

test('watch analysis matches the reference and uses the selected graph', t => {
  const log = 'examples/sample.log';
  const reference = spawnSync(process.execPath, ['analyze.mts', log], {
    cwd: import.meta.dirname, encoding: 'utf8',
  });
  const result = zera('analyze', 'crc16.zr', log);
  assert.equal(reference.status, 0, reference.stderr);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, reference.stdout);
  assert.equal(result.stderr, 'line 8: CRC CH1/slot1 RX\n');
  assert.equal(result.stderr, reference.stderr);

  const dir = mkdtempSync(join(tmpdir(), 'zera-watch-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, 'changed.zr');
  copyFileSync(join(import.meta.dirname, 'crc16.zr'), file);
  assert.equal(zera('set', file, 'main.seed', '["u16",0]').status, 0);
  const changed = zera('analyze', file, log);
  assert.equal(changed.status, 0, changed.stderr);
  assert.equal(JSON.parse(changed.stdout).crcErrors, 9);
});

test('invalid hex is rejected before evaluation', () => {
  for (const input of ['123', 'aaZZ']) assert.equal(zera('run', 'crc16.zr', input).status, 2);
});

test('node edits are checked before replacing the file', t => {
  const dir = mkdtempSync(join(tmpdir(), 'zera-graph-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, 'program.zr');
  copyFileSync(join(import.meta.dirname, 'crc16.zr'), file);
  const original = readFileSync(file, 'utf8');
  for (const [id, instruction, reason] of [
    ['step.poly', ['u16', 65536], /step.poly/],
    ['step.feedback', ['xor', 'odd', 'poly'], /must be u16/],
    ['step.shifted', ['shr', 'feedback', 1], /cycle/],
    ['step.shifted', ['shr', 'missing', 1], /unknown reference/],
  ]) {
    const result = zera('set', file, id, JSON.stringify(instruction));
    assert.equal(result.status, 2);
    assert.match(JSON.parse(result.stderr).error, reason);
    assert.equal(readFileSync(file, 'utf8'), original);
  }
  assert.equal(zera('set', file, 'main.seed', '["u16",0]').status, 0);
  assert.equal(zera('check', file).status, 0);
  assert.deepEqual(JSON.parse(zera('get', file, 'main.seed').stdout),
    { id: 'main.seed', type: 'u16', instruction: ['u16', 0] });
  assert.equal(zera('run', file, '').stdout.trim(), '0x0000');
});

test('native output matches the interpreter and runs without Node or the graph', t => {
  const dir = mkdtempSync(join(tmpdir(), 'zera-native-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const graph = join(dir, 'input.zr');
  const binary = join(dir, 'native program');
  copyFileSync(join(import.meta.dirname, 'crc16.zr'), graph);
  const build = zera('build', graph, '-o', binary);
  assert.equal(build.status, 0, build.stderr);
  assert.equal(build.stderr, '');
  rmSync(graph);
  function run(hex) {
    return spawnSync(binary, [hex], { cwd: dir, env: { PATH: '' }, encoding: 'utf8' });
  }
  for (const hex of ['', '010300000002', '010300000002c40b', '313233343536373839', '80ff00']) {
    const native = run(hex);
    assert.equal(native.status, 0, native.stderr);
    assert.equal(native.stdout, zera('run', 'crc16.zr', hex).stdout);
  }
  for (const hex of ['123', 'zz']) assert.equal(run(hex).status, 2);

  copyFileSync(join(import.meta.dirname, 'crc16.zr'), graph);
  assert.equal(zera('set', graph, 'step.poly', '["u16",32773]').status, 0);
  assert.equal(zera('build', graph, '-o', binary).status, 0);
  const changed = run('010300000002');
  assert.notEqual(changed.stdout.trim(), '0x0BC4');
  assert.equal(changed.stdout, zera('run', graph, '010300000002').stdout);
  assert.equal(zera('build', graph, '-o', graph).status, 2);
  assert.equal(zera('check', graph).status, 0);
});

test('watch graph edits validate types, preserve dependencies and change the report', t => {
  const dir = mkdtempSync(join(tmpdir(), 'zera-stream-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const graph = join(dir, 'analyzer.zr');
  const checksum = join(dir, 'crc16.zr');
  for (const name of ['analyzer.zr', 'crc16.zr']) {
    copyFileSync(join(import.meta.dirname, name), join(dir, name));
  }
  const original = readFileSync(graph, 'utf8');
  assert.equal(zera('check', graph).status, 0);
  assert.equal(JSON.parse(zera('get', graph, 'nodes.paired').stdout).type, 'bool');
  assert.equal(zera('set', graph, 'nodes.paired', '1').status, 2);
  assert.equal(zera('set', graph, 'nodes.paired', '"matches"').status, 2);
  assert.equal(readFileSync(graph, 'utf8'), original);
  assert.equal(zera('build', graph, '-o', checksum).status, 2);
  assert.equal(zera('set', graph, 'nodes.supported', '["eq","b1",3]').status, 0);
  const result = zera('run', graph, 'examples/sample.log');
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.unsupported, 2);
  assert.equal(report.responses, 1);
  assert.equal(report.averageMs, 30);
});

test('setting a node keeps every other line unchanged', t => {
  const dir = mkdtempSync(join(tmpdir(), 'zera-format-'));
  t.after(() => rmSync(dir, { recursive: true }));
  for (const name of ['crc16.zr', 'analyzer.zr']) copyFileSync(join(import.meta.dirname, name), join(dir, name));
  for (const [name, id, instruction] of [
    ['crc16.zr', 'main.seed', '["u16",0]'], ['analyzer.zr', 'nodes.supported', '["eq","b1",3]'],
  ]) {
    const file = join(dir, name);
    const before = readFileSync(file, 'utf8').split('\n');
    assert.equal(zera('set', file, id, instruction).status, 0);
    const after = readFileSync(file, 'utf8').split('\n');
    assert.equal(after.length, before.length);
    assert.equal(after.filter((line, i) => line !== before[i]).length, 1);
  }
});

test('stream errors name the rule, node or report field', t => {
  const dir = mkdtempSync(join(tmpdir(), 'zera-errors-'));
  t.after(() => rmSync(dir, { recursive: true }));
  copyFileSync(join(import.meta.dirname, 'crc16.zr'), join(dir, 'crc16.zr'));
  const file = join(dir, 'analyzer.zr');
  for (const [edit, expected] of [
    [program => { program.rules.badRequest.when = ['not', 'count']; }, /^rules\.badRequest: /],
    [program => { program.rules.silence.set = [1]; }, /^rules\.silence: .*set/],
    [program => { program.nodes.elapsed = ['sub', 'time', 'state.missing']; }, /^nodes\.elapsed: /],
    [program => { program.report.pending = 'state.pending'; }, /^report\.pending: /],
  ]) {
    const program = JSON.parse(readFileSync(join(import.meta.dirname, 'analyzer.zr'), 'utf8'));
    edit(program);
    writeFileSync(file, JSON.stringify(program));
    const result = zera('check', file);
    assert.equal(result.status, 2);
    assert.match(JSON.parse(result.stderr).error, expected);
  }
});

test('the interpreter evaluates a shared node once per block', t => {
  const dir = mkdtempSync(join(tmpdir(), 'zera-shared-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const main = { x0: ['u16', 3] };
  for (let i = 1; i <= 100; i++) main['x' + i] = ['xor', 'x' + (i - 1), 'x' + (i - 1)];
  main.result = ['xor', 'x100', 'x0'];
  const file = join(dir, 'shared.zr');
  writeFileSync(file, JSON.stringify({ main }));
  const result = spawnSync('./zera', ['run', file, ''], { cwd: import.meta.dirname, encoding: 'utf8', timeout: 10000 });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), '0x0003');
});

test('a gap reset clears state written by events without a channel', t => {
  const dir = mkdtempSync(join(tmpdir(), 'zera-reset-'));
  t.after(() => rmSync(dir, { recursive: true }));
  copyFileSync(join(import.meta.dirname, 'crc16.zr'), join(dir, 'crc16.zr'));
  const program = JSON.parse(readFileSync(join(import.meta.dirname, 'analyzer.zr'), 'utf8'));
  program.rules = {
    leaked: { on: 'gap', when: ['eq', 'state.pending', 1], set: { malformed: ['add', 'malformed', 1] } },
    mark: { on: 'gap', when: true, set: { 'state.pending': 1 }, then: 'reset' },
    ...program.rules,
  };
  const file = join(dir, 'analyzer.zr');
  const log = join(dir, 'gap.log');
  writeFileSync(file, JSON.stringify(program));
  writeFileSync(log, 'watch: dropped=1\nwatch: dropped=1\n');
  const result = zera('run', file, log);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).malformed, 0);
});

test('stream ratios print like JavaScript and unused helpers do not warn', t => {
  const dir = mkdtempSync(join(tmpdir(), 'zera-ratio-'));
  t.after(() => rmSync(dir, { recursive: true }));
  copyFileSync(join(import.meta.dirname, 'crc16.zr'), join(dir, 'crc16.zr'));
  const file = join(dir, 'ratio.zr');
  const log = join(dir, 'empty.log');
  writeFileSync(log, '');
  const pairs = [[0, 3], [40, 1], [1, 3], [1, 1e6], [1, 1e7], [1, 2 ** 24], [3, 3 * 2 ** 24], [1, 2 ** 44], [2 ** 53 - 1, 2]];
  const program = {
    stream: 'watch', checksum: 'crc16.zr', state: ['seen'], totals: ['lines'], nodes: { one: ['add', 'lines', 1] },
    rules: { count: { on: 'frame', when: true, set: { lines: 'one' } } },
  };
  for (const [report, expected] of [
    [Object.fromEntries(pairs.map(([a, b], i) => ['r' + i, ['ratio', a, b]])),
      Object.fromEntries(pairs.map(([a, b], i) => ['r' + i, a / b]))],
    [{ lines: 'lines' }, { lines: 0 }],
  ]) {
    writeFileSync(file, JSON.stringify({ ...program, report }));
    const result = zera('run', file, log);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.equal(result.stdout.trim(), JSON.stringify(expected));
  }
});

function streamFiles(t) {
  const dir = mkdtempSync(join(tmpdir(), 'zera-tables-'));
  t.after(() => rmSync(dir, { recursive: true }));
  copyFileSync(join(import.meta.dirname, 'crc16.zr'), join(dir, 'crc16.zr'));
  const file = join(dir, 'program.zr');
  const log = join(dir, 'input.log');
  function write(program) {
    writeFileSync(file, JSON.stringify(program));
  }
  return {
    check(program) {
      write(program);
      return zera('check', file);
    },
    run(program, lines) {
      write(program);
      writeFileSync(log, lines.map(line => line + '\n').join(''));
      return zera('run', file, log);
    },
  };
}

function readAnalyzer() {
  return JSON.parse(readFileSync(join(import.meta.dirname, 'analyzer.zr'), 'utf8'));
}

function polls(...channels) {
  return channels.map(channel => 'watch CH' + channel + '/slot1 POLL ESP_OK');
}

function channelProgram() {
  return {
    stream: 'watch', checksum: 'crc16.zr', state: ['seen'], totals: ['lines'],
    tables: { channels: { keys: { name: 'text' }, values: ['events', 'copy'], limit: 8 } },
    nodes: { next: ['add', 'lines', 1] },
    rules: { count: { on: 'poll', when: true, set: {
      lines: 'next', channels: { key: ['channel'], set: { events: ['add', 'channels.events', 1] } },
    } } },
    report: { rows: ['rows', 'channels', { name: 'channels.name', events: 'channels.events' }] },
  };
}

test('a table keyed by function code adds the documented report field', t => {
  const program = readAnalyzer();
  program.tables = {
    functions: { keys: { code: 'u64' }, values: ['requests', 'responses', 'timeouts', 'total'], limit: 256 },
  };
  function update(kind, total, key, set) {
    const rule = Object.values(program.rules).find(rule => rule.on === kind && Object.hasOwn(rule.set, total));
    rule.set.functions = { key: [key], set };
  }
  update('silence', 'timeouts', 'state.fn', { timeouts: ['add', 'functions.timeouts', 1] });
  update('tx', 'requests', 'b1', { requests: ['add', 'functions.requests', 1] });
  update('rx', 'responses', 'state.fn', {
    responses: ['add', 'functions.responses', 1], total: ['add', 'functions.total', 'elapsed'],
  });
  program.report.byFunction = ['rows', 'functions', {
    code: 'functions.code', requests: 'functions.requests', timeouts: 'functions.timeouts',
    averageMs: ['ratio', 'functions.total', 'functions.responses'],
  }];
  const sample = readFileSync(join(import.meta.dirname, 'examples/sample.log'), 'utf8').trimEnd().split('\n');
  const result = streamFiles(t).run(program, sample);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, 'line 8: CRC CH1/slot1 RX\n');
  const original = zera('run', 'analyzer.zr', 'examples/sample.log').stdout.trim();
  assert.equal(result.stdout.trim(), original.slice(0, -1) +
    ',"byFunction":[{"code":3,"requests":3,"timeouts":0,"averageMs":30},{"code":4,"requests":2,"timeouts":1,"averageMs":50}]}');
});

test('text keys keep leading zeros, sort numerically and put events without a channel first', t => {
  const program = channelProgram();
  program.rules.gap = { on: 'gap', when: true, set: { channels: { key: ['channel'], set: {} } } };
  const long = '1' + '0'.repeat(30);
  const result = streamFiles(t).run(program, [...polls('10', long, '2', '01', '1', '01'), 'watch: dropped=1']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.equal(result.stdout.trim(), JSON.stringify({ rows: [
    { name: null, events: 0 }, { name: '1', events: 1 }, { name: '01', events: 2 },
    { name: '2', events: 1 }, { name: '10', events: 1 }, { name: long, events: 1 },
  ] }));
});

test('table rows survive reset and rules read values from the start of the event', t => {
  const program = channelProgram();
  program.rules.count.then = 'continue';
  program.rules.copy = { on: 'poll', when: true, set: {
    channels: { key: ['channel'], set: { copy: 'channels.events' } },
  }, then: 'reset' };
  program.report.rows[2].copy = 'channels.copy';
  const files = streamFiles(t);
  for (const [events, copy] of [[1, 0], [3, 2]]) {
    const result = files.run(program, polls(...Array(events).fill('1')));
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).rows, [{ name: '1', events, copy }]);
  }
});

test('exceeding a table limit stops without a report', t => {
  const program = channelProgram();
  program.tables.channels.limit = 2;
  const files = streamFiles(t);
  const full = files.run(program, polls('1', '2', '1'));
  assert.equal(full.status, 0, full.stderr);
  assert.deepEqual(JSON.parse(full.stdout).rows, [{ name: '1', events: 2 }, { name: '2', events: 1 }]);
  const over = files.run(program, polls('1', '2', '1', '3'));
  assert.equal(over.status, 2);
  assert.equal(over.stdout, '');
  assert.equal(over.stderr, 'line 4: table channels exceeds limit 2\n');
});

test('empty and unused tables build without warnings', t => {
  const files = streamFiles(t);
  const unused = channelProgram();
  delete unused.rules.count.set.channels;
  unused.report = { lines: 'lines' };
  const constant = channelProgram();
  constant.report.rows[2] = { lines: 'lines' };
  for (const [program, lines, expected] of [
    [channelProgram(), [], '{"rows":[]}'],
    [unused, polls('1'), '{"lines":1}'],
    [constant, polls('1', '2'), '{"rows":[{"lines":2},{"lines":2}]}'],
  ]) {
    const result = files.run(program, lines);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.equal(result.stdout.trim(), expected);
  }
});

test('table errors name the table, rule, node or report field', t => {
  const files = streamFiles(t);
  assert.equal(files.check(channelProgram()).status, 0);
  const other = { keys: { id: 'u64' }, values: ['count'], limit: 1 };
  const rename = name => program => { program.tables[name] = other; };
  const update = change => program => { change(program.rules.count.set.channels, program); };
  for (const [edit, expected] of [
    [program => { program.tables = {}; }, /^tables: /],
    [program => { program.tables.channels.extra = 1; }, /^tables\.channels: /],
    [program => { delete program.tables.channels.limit; }, /^tables\.channels: /],
    [program => { program.tables.channels.keys = {}; }, /^tables\.channels: /],
    [program => { program.tables.channels.keys.name = 'bool'; }, /^tables\.channels: /],
    [program => { program.tables.channels.values = ['events', 'events']; }, /^tables\.channels: /],
    [program => { program.tables.channels.values.push('name'); }, /^tables\.channels: /],
    ...[0, 65536, 1.5, '8'].map(limit => [program => { program.tables.channels.limit = limit; }, /^tables\.channels: /]),
    ...['lines', 'next', 'length', 'b0', 'channel', 'state', 'a-b'].map(name => [rename(name), RegExp('^tables\\.' + name + ': ')]),
    [program => { program.totals.push('channel'); }, /^Reserved name: channel/],
    [program => { program.nodes.channel = 1; }, /^Reserved name: channel/],
    [update(value => { value.extra = 1; }), /^rules\.count: /],
    [update(value => { delete value.set; }), /^rules\.count: /],
    [update(value => { value.key = []; }), /^rules\.count: /],
    [update(value => { value.key = ['slot']; }), /^rules\.count: /],
    [update((value, program) => { program.tables.channels.keys.name = 'u64'; }), /^rules\.count: /],
    [update((value, program) => {
      program.tables.channels.keys.name = 'u64';
      value.key = ['channels.events'];
    }), /^rules\.count: /],
    [update(value => { value.set = []; }), /^rules\.count: /],
    [update(value => { value.set.name = 1; }), /^rules\.count: /],
    [update(value => { value.set.missing = 1; }), /^rules\.count: /],
    [update(value => { value.set.copy = 'channels.name'; }), /^rules\.count: /],
    [update(value => { value.set.copy = 'channel'; }), /^rules\.count: /],
    [update((value, program) => {
      program.tables.other = other;
      value.set.copy = 'other.count';
    }), /^rules\.count: /],
    [program => { program.rules.count.when = ['ge', 'channels.events', 1]; }, /^rules\.count: /],
    [program => { program.rules.count.set.lines = 'channels.events'; }, /^rules\.count: /],
    [update((value, program) => {
      program.nodes.events = ['add', 'channels.events', 1];
      value.set.events = 'events';
    }), /^nodes\.events: /],
    [program => { program.report.events = 'channels.events'; }, /^report\.events: /],
    [program => { program.report.rows[1] = 'missing'; }, /^report\.rows: /],
    [program => { program.report.rows.pop(); }, /^report\.rows: /],
    [program => { program.report.rows[2] = {}; }, /^report\.rows: /],
    [program => { program.report.rows[2].name = ['add', 'channels.name', 1]; }, /^report\.rows\.name: /],
    [program => { program.report.rows[2].name = ['when', 1, 'channels.name']; }, /^report\.rows\.name: /],
    [program => { program.report.rows[2].inner = program.report.rows.slice(0, 2).concat({ n: 'lines' }); }, /^report\.rows\.inner: /],
  ]) {
    const program = channelProgram();
    edit(program);
    const result = files.check(program);
    assert.equal(result.status, 2, edit.toString());
    assert.match(JSON.parse(result.stderr).error, expected);
  }
});

test('rules must be a nonempty object of named rules', t => {
  const files = streamFiles(t);
  const rule = change => program => { change(program.rules.count); };
  for (const [edit, expected] of [
    [program => { program.rules = [['poll', true, { lines: 'next' }]]; }, /^rules: .*named rules/],
    [program => { program.rules = {}; }, /^rules: /],
    [program => { program.rules = { 'a-b': program.rules.count }; }, /^rules\.a-b: /],
    [program => { program.rules.count = ['poll', true, { lines: 'next' }]; }, /^rules\.count: /],
    [rule(value => { value.extra = 1; }), /^rules\.count: /],
    ...['on', 'when', 'set'].map(key => [rule(value => { delete value[key]; }), /^rules\.count: /]),
    [rule(value => { value.on = 'missing'; }), /^rules\.count: /],
    [rule(value => { value.on = ['poll']; }), /^rules\.count: /],
    [rule(value => { value.then = 'missing'; }), /^rules\.count: /],
    [rule(value => { value.then = null; }), /^rules\.count: /],
  ]) {
    const program = channelProgram();
    edit(program);
    const result = files.check(program);
    assert.equal(result.status, 2, edit.toString());
    assert.match(JSON.parse(result.stderr).error, expected);
  }
  const program = channelProgram();
  program.rules.count.then = 'stop';
  assert.equal(files.check(program).status, 0);
});

function editable(t, name = 'analyzer.zr') {
  const dir = mkdtempSync(join(tmpdir(), 'zera-edit-'));
  t.after(() => rmSync(dir, { recursive: true }));
  for (const source of ['analyzer.zr', 'crc16.zr']) copyFileSync(join(import.meta.dirname, source), join(dir, source));
  const file = join(dir, name);
  function read() {
    return readFileSync(file, 'utf8');
  }
  function finish(result, expected) {
    assert.equal(existsSync(file + '.lock'), false);
    if (expected) {
      assert.equal(result.status, 2);
      assert.equal(result.stdout, '');
      assert.match(JSON.parse(result.stderr).error, expected);
    } else {
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout + result.stderr, '');
    }
  }
  return {
    file,
    read,
    edit(...changes) {
      finish(zera('edit', file, JSON.stringify(changes)));
    },
    reject(expected, ...args) {
      const before = read();
      finish(zera(args[0], file, ...args.slice(1)), expected);
      assert.equal(read(), before);
    },
    get(...id) {
      const result = zera('get', file, ...id);
      assert.equal(result.status, 0, id + result.stderr);
      return JSON.parse(result.stdout);
    },
    report() {
      const result = zera('run', file, 'examples/sample.log');
      assert.equal(result.status, 0, result.stderr);
      return JSON.parse(result.stdout);
    },
  };
}

function documentedEdit() {
  const text = readFileSync(join(import.meta.dirname, 'docs/design.md'), 'utf8');
  const blocks = [...text.matchAll(/```json\n([\s\S]*?)```/g)].map(match => match[1]);
  return blocks.find(block => block.startsWith('[\n  ["add", "tables.functions"'));
}

test('the documented edit adds function code statistics from an argument or stdin', t => {
  const changes = documentedEdit();
  const byFunction = [
    { code: 3, requests: 3, timeouts: 0, averageMs: 30 }, { code: 4, requests: 2, timeouts: 1, averageMs: 50 },
  ];
  const direct = editable(t);
  const original = direct.report();
  direct.edit(...JSON.parse(changes));
  assert.deepEqual(direct.report(), { ...original, byFunction });
  const piped = editable(t);
  const result = spawnSync('./zera', ['edit', piped.file, '-'], { cwd: import.meta.dirname, encoding: 'utf8', input: changes });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(piped.read(), direct.read());
});

test('an edit is checked once after all changes', t => {
  const program = editable(t);
  const node = ['add', 'nodes.quick', ['ge', 20, 'elapsed']];
  program.reject(/^Unused node: quick/, 'edit', JSON.stringify([node]));
  program.edit(
    node, ['add', 'totals.quickCount'], ['add', 'report.quickCount', 'quickCount'],
    ['add', 'rules.quickResponse', { on: 'rx', when: ['and', 'matches', 'quick'], set: { quickCount: ['add', 'quickCount', 1] }, then: 'continue' }, 'invalid'],
  );
  assert.equal(program.get('nodes.quick').type, 'bool');
  assert.equal(program.report().quickCount, 0);
  program.edit(['set', 'nodes.quick', ['ge', 30, 'elapsed']]);
  assert.equal(program.report().quickCount, 1);
});

test('the position of an added rule decides whether it runs', t => {
  const rule = { on: 'tx', when: true, set: { unsupported: ['add', 'unsupported', 1] } };
  for (const [position, unsupported] of [[[], 0], [['request'], 5]]) {
    const program = editable(t);
    program.edit(['add', 'rules.first', rule, ...position]);
    const names = program.get().rules;
    assert.equal(names.indexOf('first'), position.length ? names.indexOf('request') - 1 : names.length - 1);
    assert.equal(program.report().unsupported, unsupported);
  }
});

test('single parts of rules, tables and rows can be changed and removed', t => {
  const program = editable(t);
  program.edit(...JSON.parse(documentedEdit()));
  const before = program.read().split('\n');
  program.edit(['set', 'rules.request.set.functions.set.requests', ['add', 'functions.requests', 2]]);
  const after = program.read().split('\n');
  assert.equal(after.length, before.length);
  assert.equal(after.filter((line, i) => line !== before[i]).length, 1);
  assert.deepEqual(program.report().byFunction.map(row => row.requests), [6, 4]);
  program.edit(['set', 'report.byFunction.averageMs', 'functions.total'], ['set', 'tables.functions.limit', 2]);
  assert.deepEqual(program.report().byFunction.map(row => row.averageMs), [30, 50]);
  assert.equal(program.get('tables.functions.limit').value, 2);
  program.edit(
    ['add', 'tables.functions.values.slowest'], ['add', 'report.byFunction.slowest', 'functions.slowest', 'timeouts'],
    ['add', 'rules.response.set.functions.set.slowest', ['max', 'functions.slowest', 'elapsed']],
    ['remove', 'report.byFunction.timeouts'], ['remove', 'rules.timeout.set.functions'], ['remove', 'tables.functions.values.timeouts'],
  );
  assert.deepEqual(program.report().byFunction, [
    { code: 3, requests: 6, slowest: 30, averageMs: 30 }, { code: 4, requests: 4, slowest: 50, averageMs: 50 },
  ]);
  assert.deepEqual(program.get('tables.functions.values.slowest'), { id: 'tables.functions.values.slowest' });
});

test('state updates are addressed by their whole name', t => {
  const program = editable(t);
  assert.deepEqual(program.get('rules.request.set.state.pending'), { id: 'rules.request.set.state.pending', value: 1 });
  program.edit(
    ['add', 'state.seen'], ['add', 'rules.request.set.state.seen', 1, 'state.pending'],
    ['set', 'rules.poll.set.state.pending', ['mul', 'state.seen', 0]], ['remove', 'rules.broken.then'],
  );
  assert.deepEqual(Object.keys(program.get('rules.request').value.set).slice(0, 3), ['requests', 'state.seen', 'state.pending']);
  assert.equal(program.get('state').value.at(-1), 'seen');
});

test('adding and then removing parts restores the file and keeps other lines', t => {
  const program = editable(t);
  const original = program.read();
  const changes = JSON.parse(documentedEdit());
  changes.push(
    ['add', 'state.extra'], ['add', 'totals.extra'],
    ['add', 'nodes.first', ['eq', 'b1', 3], 'paired'],
    ['add', 'rules.first', { on: 'tx', when: 'first', set: {}, then: 'continue' }, 'gap'],
  );
  program.edit(...changes);
  const sections = Object.keys(program.get());
  assert.equal(sections.indexOf('tables'), sections.indexOf('nodes') - 1);
  const kept = new Set(program.read().split('\n').map(line => line.replace(/,$/, '')));
  const touched = /^ {2}"(state|totals)"|^ {4}"(timeout|request|response)": \{/;
  for (const line of original.split('\n')) {
    if (!touched.test(line)) assert.ok(kept.has(line.replace(/,$/, '')), line);
  }
  program.edit(...changes.toReversed().map(([, id]) => ['remove', id]));
  assert.equal(program.read(), original);
});

test('graph programs add and remove blocks and nodes', t => {
  const program = editable(t, 'crc16.zr');
  const original = program.read();
  assert.deepEqual(program.get(), {
    main: ['seed', 'result'], update: ['mixed', 'result'], step: ['poly', 'odd', 'shifted', 'feedback', 'result'],
  });
  const body = { mask: ['u16', 1], result: ['xor', 'acc', 'mask'] };
  program.reject(/^flip: unused block/, 'edit', JSON.stringify([['add', 'flip', body]]));
  program.edit(
    ['add', 'flip', body, 'step'], ['add', 'main.crc', ['fold', 'input', 'seed', 'update'], 'result'],
    ['set', 'main.result', ['repeat', 1, 'crc', 'flip']],
  );
  assert.deepEqual(Object.keys(program.get()), ['main', 'update', 'flip', 'step']);
  assert.deepEqual(program.get('flip.mask'), { id: 'flip.mask', type: 'u16', instruction: ['u16', 1] });
  assert.equal(zera('run', program.file, '010300000002').stdout.trim(), '0x0BC5');
  program.edit(['set', 'main.result', ['fold', 'input', 'seed', 'update']], ['remove', 'main.crc'], ['remove', 'flip']);
  assert.equal(program.read(), original);
});

test('a failed change names its position and leaves the file unchanged', t => {
  const program = editable(t);
  const rule = { on: 'gap', when: true, set: {} };
  const total = ['add', 'totals.extra'];
  for (const [change, reason] of [
    [['add', 'rules.request', rule], /^edit\[1\]: rules\.request already exists$/],
    [['add', 'totals.extra'], /^edit\[1\]: totals\.extra already exists$/],
    [['set', 'rules.missing', rule], /^edit\[1\]: rules\.missing does not exist$/],
    [['remove', 'nodes.missing'], /^edit\[1\]: nodes\.missing does not exist$/],
    [['remove', 'nodes.toString'], /^edit\[1\]: nodes\.toString does not exist$/],
    [['remove', 'state.missing'], /^edit\[1\]: state\.missing does not exist$/],
    [['add', 'rules.missing.when', true], /^edit\[1\]: rules\.missing\.when.*does not exist$/],
    [['add', 'rules.late', rule, 'missing'], /^edit\[1\]: rules\.late.*missing does not exist$/],
    [['add', 'rules.request.set.state.extra', 1, 'pending'], /^edit\[1\]: rules\.request\.set\.state\.extra/],
    [['set', 'nodes.paired.0', 'or'], /^edit\[1\]: nodes\.paired\.0/],
    [['add', 'nodes.paired.x', 1], /^edit\[1\]: nodes\.paired\.x/],
    [['set', 'state.pending', 1], /^edit\[1\]: state\.pending/],
    [['add', 'state.extra', 1], /^edit\[1\]: state\.extra/],
    [['add', 'state.extra', 1, 'sent'], /^edit\[1\]: state\.extra/],
    [['add', 'nodes.extra'], /^edit\[1\]: nodes\.extra/],
    [['remove', 'rules.gap', 1], /^edit\[1\]: Expected/],
    [['set', 'rules.gap'], /^edit\[1\]: Expected/],
    [['add', 'rules.late', rule, 0], /^edit\[1\]: Expected/],
    [['move', 'rules.gap'], /^edit\[1\]: Expected/],
    [['remove', 1], /^edit\[1\]: Expected/],
    ['remove', /^edit\[1\]: Expected/],
    [['add', 'nodes.__proto__', 1], /^Unused node: __proto__$/],
    [['add', 'rules.__proto__', { on: 'gap', when: 1, set: {} }], /^rules\.__proto__: /],
  ]) {
    program.reject(reason, 'edit', JSON.stringify([total, change]));
  }
  for (const changes of ['[]', '{}', 'null', '[', '']) program.reject(/^edit: /, 'edit', changes);
  program.reject(/^rules\.missing does not exist$/, 'set', 'rules.missing', '1');
  program.reject(/^nodes\.paired: Invalid JSON/, 'set', 'nodes.paired', '[');
});

test('edits follow symbolic links', t => {
  const program = editable(t);
  const link = program.file + '.link';
  symlinkSync(program.file, link);
  assert.equal(zera('edit', link, '[["set","nodes.supported",["eq","b1",3]]]').status, 0);
  assert.equal(lstatSync(link).isSymbolicLink(), true);
  assert.deepEqual(program.get('nodes.supported').instruction, ['eq', 'b1', 3]);
});

function start(...args) {
  return new Promise(resolve => {
    execFile('./zera', args, { cwd: import.meta.dirname }, (error, stdout, stderr) => resolve({ status: error?.code ?? 0, stdout, stderr }));
  });
}

test('edits wait for a lock held by another process', async t => {
  async function together() {
    const program = editable(t);
    const names = Array.from({ length: 20 }, (_, i) => 'extra' + i);
    const results = await Promise.all(names.map(name => start('edit', program.file, JSON.stringify([['add', 'state.' + name]]))));
    for (const result of results) assert.deepEqual(result, { status: 0, stdout: '', stderr: '' });
    assert.deepEqual(program.get().state.slice(-20).sort(), names.sort());
    assert.equal(existsSync(program.file + '.lock'), false);
  }
  async function released() {
    const program = editable(t);
    const lock = program.file + '.lock';
    writeFileSync(lock, 'other');
    const waiting = start('edit', program.file, '[["add","state.second"]]');
    await setTimeout(1000);
    writeFileSync(program.file, JSON.stringify(changed(['add', 'state.first'])));
    rmSync(lock);
    assert.deepEqual(await waiting, { status: 0, stdout: '', stderr: '' });
    assert.deepEqual(program.get().state.slice(-2), ['first', 'second']);
  }
  async function held() {
    const program = editable(t);
    const lock = realpathSync(program.file) + '.lock';
    const before = program.read();
    writeFileSync(lock, 'other');
    const started = performance.now();
    const result = await start('set', program.file, 'nodes.supported', '["eq","b1",4]');
    assert.ok(performance.now() - started >= 10_000);
    assert.equal(result.status, 2);
    const { error } = JSON.parse(result.stderr);
    assert.ok(error.includes(lock) && error.includes('delete that file'), error);
    assert.equal(readFileSync(lock, 'utf8'), 'other');
    assert.equal(program.read(), before);
  }
  async function impossible() {
    const file = join(editable(t).file, '..', 'a'.repeat(250) + '.zr');
    writeFileSync(file, JSON.stringify(readAnalyzer()));
    const started = performance.now();
    const result = await start('set', file, 'nodes.supported', '["eq","b1",4]');
    assert.ok(performance.now() - started < 9000);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /ENAMETOOLONG/);
  }
  await Promise.all([together(), released(), held(), impossible()]);
});

test('every listed ID can be read', t => {
  for (const name of ['analyzer.zr', 'crc16.zr']) {
    const program = editable(t, name);
    for (const [section, value] of Object.entries(program.get())) {
      assert.equal(program.get(section).id, section);
      if (!Array.isArray(value)) {
        assert.equal(program.get(section).value, value);
        continue;
      }
      for (const key of value) assert.equal(program.get(section + '.' + key).id, section + '.' + key);
    }
  }
  assert.equal(zera('get', 'analyzer.zr', 'nodes.missing').status, 2);
});

function meaning(table, name) {
  return vocabulary[table].get(name).meaning;
}

function contextOf(program, id) {
  const result = zera('context', program.file, id);
  assert.equal(result.status, 0, id + result.stderr);
  return JSON.parse(result.stdout);
}

test('context returns a part, the definitions it uses and the parts that use it', t => {
  const graph = editable(t, 'crc16.zr');
  assert.deepEqual(contextOf(graph, 'step.shifted'), {
    id: 'step.shifted', type: 'u16', instruction: ['shr', 'acc', 1], uses: [], usedBy: ['step.feedback', 'step.result'],
    affects: ['main.result', 'analyzer.zr:rules.crc.when'],
    terms: { shr: meaning('instructions', 'shr'), acc: meaning('graphValues', 'acc') },
  });
  const update = contextOf(graph, 'update');
  assert.deepEqual(update.uses, [graph.get('step.result')]);
  assert.deepEqual(update.usedBy, ['main.result']);

  const program = editable(t);
  program.edit(...JSON.parse(documentedEdit()));
  assert.deepEqual(contextOf(program, 'nodes.elapsed'), {
    ...program.get('nodes.elapsed'),
    uses: [{ id: 'state.sent', setBy: ['rules.gap.then', 'rules.broken.then', 'rules.request.set.state.sent'] }],
    usedBy: ['rules.response.set.total', 'rules.response.set.maximum', 'rules.response.set.functions.set.total'],
    affects: ['report.averageMs', 'report.maxMs', 'report.byFunction.averageMs'],
    terms: { sub: meaning('operators', 'sub'), time: meaning('eventValues', 'time') },
  });
  assert.deepEqual(contextOf(program, 'state.fn').usedBy, [
    'nodes.matches', 'rules.gap.then', 'rules.broken.then', 'rules.timeout.set.functions.key',
    'rules.request.set.state.fn', 'rules.response.set.functions.key',
  ]);
  assert.deepEqual(contextOf(program, 'rules.timeout').uses.map(({ setBy, ...part }) => part), [
    program.get('nodes.paired'), { id: 'totals.timeouts' }, { id: 'state.pending' }, program.get('tables.functions'),
    program.get('tables.functions.keys.code'), { id: 'state.fn' }, { id: 'tables.functions.values.timeouts' },
  ]);
  assert.deepEqual(contextOf(program, 'tables.functions.keys.code').usedBy, [
    'rules.timeout.set.functions.key', 'rules.request.set.functions.key', 'rules.response.set.functions.key', 'report.byFunction.code',
  ]);
  assert.deepEqual(contextOf(program, 'tables.functions.values.total').usedBy, [
    'rules.response.set.functions.set.total', 'report.byFunction.averageMs',
  ]);
  assert.deepEqual(contextOf(program, 'tables.functions').usedBy.filter(id => !id.includes('.set.functions.')), [
    'rules.timeout.set.functions', 'rules.request.set.functions', 'rules.response.set.functions', 'report.byFunction',
    'report.byFunction.code', 'report.byFunction.requests', 'report.byFunction.timeouts', 'report.byFunction.averageMs',
  ]);
  program.reject(/^nodes\.missing does not exist$/, 'context', 'nodes.missing');

  program.edit(['add', 'totals.state'], ['add', 'rules.request.set.state', ['add', 'state', 1]]);
  assert.deepEqual(contextOf(program, 'rules.request.set.state').uses, [{ id: 'totals.state' }]);
  assert.deepEqual(contextOf(program, 'totals.state').usedBy, ['rules.request.set.state']);
});

test('context shows a use exactly when a part cannot be removed', t => {
  const program = editable(t);
  program.edit(...JSON.parse(documentedEdit()), ['add', 'state.spare'], ['add', 'totals.spare'], ['add', 'tables.functions.values.spare'],
    ['add', 'tables.channels', { keys: { channel: 'text', code: 'u64' }, values: ['count'], limit: 100 }],
    ['add', 'rules.request.set.channels', { key: ['channel', 'b1'], set: { count: ['add', 'channels.count', 1] } }],
  );
  const original = program.read();
  const { state, totals, nodes } = program.get();
  const columns = program.get('tables.functions').value.values.map(key => 'tables.functions.values.' + key);
  const ids = [
    ...state.map(key => 'state.' + key), ...totals.map(key => 'totals.' + key), ...nodes.map(key => 'nodes.' + key),
    'tables.functions', ...columns, 'tables.functions.keys.code',
    'tables.channels', 'tables.channels.keys.channel', 'tables.channels.keys.code', 'tables.channels.values.count',
  ];
  const free = ids.filter(id => {
    const { usedBy } = references(JSON.parse(original), id);
    for (const user of usedBy) findPart(JSON.parse(original), user);
    const removed = zera('edit', program.file, JSON.stringify([['remove', id]])).status === 0;
    // A reset clears every state value without naming it, so it does not block removal.
    assert.equal(usedBy.every(user => user.endsWith('.then')), removed, id);
    writeFileSync(program.file, original);
    return removed;
  });
  assert.deepEqual(free, ['state.spare', 'totals.spare', 'tables.functions.values.spare']);
});

function explore(program, id, files = []) {
  return context(program, id, (target, linked) => ({ id: target, value: findPart(linked?.program ?? program, target).value }), files);
}

function changed(...changes) {
  const program = applyChanges(readAnalyzer(), changes);
  streamDriver(program);
  return program;
}

const documentation = readFileSync(join(import.meta.dirname, 'docs/design.md'), 'utf8');

test('context prints the documented examples', t => {
  const program = editable(t);
  const blocks = [...documentation.matchAll(/```json\n([\s\S]*?)```/g)].map(match => match[1]);
  const examples = blocks.filter(block => block.startsWith('{\n  "id": ')).map(block => JSON.parse(block));
  assert.deepEqual(examples.map(({ id }) => id), ['rules.request', 'nodes.count', 'nodes.validResponse']);
  for (const example of examples) {
    const result = zera('context', program.file, example.id);
    assert.equal(result.stdout, JSON.stringify(example) + '\n');
  }
  const [, id, output] = documentation.match(/\$ \.\/zera context crc16\.zr (\S+)\n(.*)\n/);
  assert.equal(zera('context', join(program.file, '..', 'crc16.zr'), id).stdout, output + '\n');
});

test('context lists the rules that check the same event before and after a rule', () => {
  const program = readAnalyzer();
  const names = part => explore(program, part).before?.map(({ id }) => id.slice('rules.'.length));
  assert.deepEqual(names('rules.invalid'), ['clear']);
  assert.deepEqual(names('rules.stray'), ['invalid', 'crc']);
  assert.deepEqual(names('rules.request.set.state.pending'), ['clear', 'invalid', 'crc', 'unsupported', 'badRequest']);
  assert.deepEqual(explore(program, 'rules.invalid').before, [{ id: 'rules.clear', on: 'tx', when: true, then: 'continue' }]);
  assert.deepEqual(explore(program, 'rules.crc').after, [
    'rules.unsupported', 'rules.badRequest', 'rules.request', 'rules.stray', 'rules.exception', 'rules.badResponse', 'rules.response',
  ]);
  assert.deepEqual(explore(program, 'rules.clear').after.slice(0, 3), ['rules.invalid', 'rules.crc', 'rules.unsupported']);
  assert.deepEqual(explore(program, 'rules.timeout.when').after, ['rules.silence']);
  for (const id of ['rules', 'rules.gap', 'nodes.paired']) {
    const result = explore(program, id);
    assert.equal(Object.hasOwn(result, 'before') || Object.hasOwn(result, 'after'), false, id);
  }
});

test('context follows nodes and earlier conditions without repeating a definition', () => {
  const ids = (program, id) => explore(program, id).indirect?.map(part => part.id);
  const program = readAnalyzer();
  assert.deepEqual(ids(program, 'nodes.matches'), ['state.pending', 'state.slot', 'state.sent']);
  assert.deepEqual(ids(program, 'rules.stray'), [
    'nodes.paired', 'state.pending', 'state.slot', 'state.sent', 'state.unit', 'state.fn', 'checksum',
  ]);
  assert.equal(ids(program, 'nodes.count'), undefined);
  assert.equal(ids(program, 'rules.gap'), undefined);
  const crc = changed(['add', 'nodes.intact', ['not', 'crcOk']], ['set', 'rules.crc.when', 'intact']);
  assert.deepEqual(explore(crc, 'nodes.intact').uses.map(part => part.id), ['checksum']);
  assert.deepEqual(ids(crc, 'rules.crc'), ['checksum']);

  const graph = JSON.parse(readFileSync(join(import.meta.dirname, 'crc16.zr'), 'utf8'));
  assert.deepEqual(ids(graph, 'step.result'), ['step.poly']);
  assert.equal(ids(graph, 'main.result'), undefined);
  graph.main.crc = graph.main.result;
  graph.main.result = ['xor', 'crc', 'seed'];
  assert.equal(ids(graph, 'main.result'), undefined);
});

test('context lists what else changes a state value that is read', () => {
  const setBy = (program, id, state) => [...explore(program, id).uses, ...explore(program, id).indirect ?? []]
    .find(part => part.id === 'state.' + state).setBy;
  const program = readAnalyzer();
  assert.equal(setBy(program, 'rules.poll', 'pending'), undefined);
  assert.equal(setBy(program, 'rules.gap', 'pending'), undefined);
  const others = ['rules.gap.then', 'rules.poll.set.state.pending', 'rules.broken.then', 'rules.clear.set.state.pending',
    'rules.request.set.state.pending', 'rules.exception.set.state.pending', 'rules.response.set.state.pending'];
  for (const id of ['rules.timeout', 'rules.timeout.when']) assert.deepEqual(setBy(program, id, 'pending'), others);
  assert.deepEqual(setBy(program, 'nodes.paired', 'slot'), ['rules.gap.then', 'rules.broken.then', 'rules.request.set.state.slot']);
  assert.deepEqual(setBy(program, 'rules.stray', 'unit'), ['rules.gap.then', 'rules.broken.then', 'rules.request.set.state.unit']);

  const own = changed(['add', 'state.seen'], ['add', 'rules.poll.set.state.seen', ['add', 'state.seen', 1]]);
  for (const id of ['rules.poll', 'rules.poll.set.state.seen']) {
    assert.deepEqual(setBy(own, id, 'seen'), ['rules.gap.then', 'rules.broken.then'], id);
  }
  const direct = changed(['set', 'rules.unsupported.when', ['eq', 'state.unit', 0]], ['remove', 'nodes.supported']);
  assert.deepEqual(setBy(direct, 'rules.badRequest', 'unit'), ['rules.gap.then', 'rules.broken.then', 'rules.request.set.state.unit']);
});

test('context lists the rules and report fields that a change reaches', () => {
  const program = readAnalyzer();
  assert.deepEqual(explore(program, 'state.pending').affects, ['rules.timeout.when', 'rules.stray.when']);
  assert.deepEqual(explore(program, 'nodes.paired').affects, ['rules.stray.when']);
  assert.deepEqual(explore(program, 'nodes.elapsed').affects, ['report.averageMs', 'report.maxMs']);
  assert.deepEqual(explore(program, 'state.sent').affects, [
    'rules.timeout.when', 'rules.stray.when', 'rules.response.set.total', 'rules.response.set.maximum', 'report.averageMs', 'report.maxMs',
  ]);
  for (const id of ['nodes.validRequest', 'totals.total', 'rules.request', 'rules.response.set.total']) {
    assert.equal(explore(program, id).affects, undefined, id);
  }
  const crc = changed(['add', 'nodes.intact', ['not', 'crcOk']], ['set', 'rules.crc.when', 'intact']);
  assert.deepEqual(explore(crc, 'checksum').usedBy, ['nodes.intact']);
  assert.deepEqual(explore(crc, 'checksum').affects, ['rules.crc.when']);

  const table = changed(
    ...JSON.parse(documentedEdit()), ['add', 'totals.first'], ['add', 'totals.second'],
    ['add', 'nodes.sum', ['add', 'first', 'second']],
    ['add', 'rules.poll.set.first', ['add', 'second', 'slot']], ['add', 'rules.gap.set.second', 'sum'],
    ['add', 'rules.timeout.set.functions.set.total', 'sum'],
    ['set', 'rules.silence.when', ['ge', 'second', 1]], ['add', 'report.second', 'second'],
  );
  assert.deepEqual(explore(table, 'nodes.elapsed').affects, ['report.averageMs', 'report.maxMs', 'report.byFunction.averageMs']);
  // The two totals feed each other, so following them has to end.
  assert.deepEqual(explore(table, 'totals.first').affects, [
    'rules.gap.set.second', 'rules.timeout.set.functions.set.total', 'rules.silence.when', 'rules.response.set.functions.set.total',
    'report.byFunction.averageMs', 'report.second',
  ]);
  assert.deepEqual(explore(table, 'state.fn').affects, ['rules.stray.when']);
});

test('terms explain names by position and leave out names the program defines', () => {
  const names = (program, id, files) => Object.keys(explore(program, id, files).terms ?? {});
  const program = changed(
    ...['gap', 'sub', 'tx', 'stop', 'band', 'bN', 'on'].map(name => ['add', 'totals.' + name]),
    ['set', 'rules.gap.set', { gap: ['add', 'gap', 'sub'], tx: ['max', 'stop', 'band'], on: 'bN' }],
    ['add', 'rules.stop', { on: 'poll', when: ['ge', 'b255', 1], set: {}, then: 'stop' }, 'poll'],
    ['add', 'tables.rows', { keys: { slot: 'u64', channel: 'text' }, values: ['time', 'when'], limit: 2 }],
    ['add', 'rules.silence.set.rows', { key: ['slot', 'channel'], set: { time: ['sub', 'rows.time', 'lost'] } }],
    ['add', 'report.rows', ['rows', 'rows', { slot: 'rows.slot', gap: 'gap', mean: ['ratio', 'rows.time', 'sub'], when: ['when', 'tx', 'stop'] }]],
  );
  assert.deepEqual(names(program, 'rules.gap'), ['gap', 'reset']);
  assert.deepEqual(names(program, 'rules.gap.set'), []);
  assert.deepEqual(names(program, 'rules.gap.on'), ['gap']);
  assert.deepEqual(names(program, 'rules.gap.then'), ['reset']);
  assert.deepEqual(names(program, 'rules.stop'), ['poll', 'bN', 'stop']);
  assert.deepEqual(names(program, 'rules.silence.set.rows'), ['slot', 'channel', 'sub', 'lost', 'time', 'silence']);
  assert.deepEqual(names(program, 'rules.silence.set.rows.key'), ['slot', 'channel', 'time', 'silence']);
  assert.deepEqual(names(program, 'report.rows'), ['rows', 'ratio', 'when']);
  assert.deepEqual(names(program, 'report.rows.mean'), ['ratio']);
  for (const id of ['state', 'totals', 'totals.gap', 'tables', 'tables.rows']) assert.deepEqual(names(program, id), [], id);
  assert.deepEqual(names(program, 'rules.poll'), ['poll', 'bN', 'stop']);

  const graph = {
    main: { acc: ['u16', 1], byte: ['fold', 'input', 'acc', 'byte'], result: ['repeat', 2, 'byte', 'input'] },
    byte: { result: ['xor', 'acc', 'byte'] },
    input: { byte: ['shr', 'acc', 1], odd: ['lsb', 'byte'], result: ['select', 'odd', 'acc', 'byte'] },
  };
  assert.deepEqual(names(graph, 'main.acc'), []);
  assert.deepEqual(names(graph, 'main.byte'), ['fold', 'input', 'acc', 'byte']);
  assert.deepEqual(names(graph, 'main.result'), ['repeat', 'fold', 'input', 'select', 'acc']);
  assert.deepEqual(names(graph, 'byte'), ['acc', 'byte']);
  assert.deepEqual(names(graph, 'input'), ['shr', 'acc', 'lsb', 'select']);
});

function found(program, ...words) {
  const { count, parts, ids = parts.map(({ id }) => id) } = find(program, words, id => ({ id }));
  assert.equal(count, ids.length);
  return ids;
}

test('find matches the name of a section or part', () => {
  const program = readAnalyzer();
  const listed = section => Object.keys(program[section]).map(name => section + '.' + name);
  assert.deepEqual(found(program, 'rules'), listed('rules'));
  assert.deepEqual(found(program, 'nodes'), listed('nodes'));
  assert.deepEqual(found(program, 'state'), program.state.map(name => 'state.' + name));
  assert.deepEqual(found(program, 'checksum'), ['checksum', 'rules.crc']);
  assert.deepEqual(found(program, 'STRAY'), ['rules.stray']);
  assert.deepEqual(found(program, 'validre'), ['nodes.validRequest', 'nodes.validResponse']);
  assert.deepEqual(found(program, 'total'), ['totals.total', 'rules.response', 'report.averageMs']);
  assert.deepEqual(found(program, 'rules.CRC'), ['rules.crc']);
  assert.deepEqual(found(program, 'rules.bad'), ['rules.badRequest', 'rules.badResponse']);
  for (const word of ['rule', 'stream', 'watch', 'then', 'set', '256', 'missing', 'toString']) assert.deepEqual(found(program, word), [], word);
});

test('find matches the parts that a part reads or changes', () => {
  const program = readAnalyzer();
  const pending = ['nodes.paired', 'rules.gap', 'rules.poll', 'rules.broken', 'rules.timeout', 'rules.clear', 'rules.request', 'rules.exception', 'rules.response'];
  assert.deepEqual(found(program, 'pending'), ['state.pending', ...pending]);
  assert.deepEqual(found(program, 'state.pending'), ['state.pending', ...pending]);
  assert.deepEqual(found(program, 'Pending'), ['state.pending']);
  assert.deepEqual(found(program, 'nodes.count'), ['nodes.count', 'nodes.validRequest', 'rules.request']);
  assert.deepEqual(found(program, 'crcOk'), ['rules.crc']);

  const table = changed(...JSON.parse(documentedEdit()));
  const users = ['rules.timeout', 'rules.request', 'rules.response', 'report.byFunction'];
  for (const word of ['functions.code', 'tables.functions.keys.code']) assert.deepEqual(found(table, word), users, word);
  for (const word of ['functions', 'tables.functions', 'code']) assert.deepEqual(found(table, word), ['tables.functions', ...users], word);
  assert.deepEqual(found(table, 'functions.total'), ['rules.response', 'report.byFunction']);
});

test('find matches the columns of a table and the fields of rows', () => {
  const program = changed(...JSON.parse(documentedEdit()), ['add', 'tables.functions.values.spare'], ['add', 'report.byFunction.label', 'requests']);
  assert.deepEqual(found(program, 'spare'), ['tables.functions']);
  assert.deepEqual(found(program, 'label'), ['report.byFunction']);
  assert.deepEqual(found(program, 'averageMs'), ['report.averageMs', 'report.byFunction']);
  for (const word of ['spar', 'keys', 'limit', 'u64']) assert.deepEqual(found(program, word), [], word);
});

test('find matches built-in names by position', () => {
  const program = readAnalyzer();
  const kinds = (...events) => Object.keys(program.rules).filter(name => events.includes(program.rules[name].on)).map(name => 'rules.' + name);
  assert.deepEqual(found(program, 'rx'), kinds('rx', 'frame'));
  assert.deepEqual(found(program, 'tx'), kinds('tx', 'frame'));
  assert.deepEqual(found(program, 'frame'), kinds('tx', 'rx', 'frame'));
  assert.deepEqual(found(program, 'poll'), ['rules.poll']);
  assert.deepEqual(found(program, 'b1'), ['nodes.supported', 'nodes.matches', 'nodes.exception', 'rules.request']);
  assert.deepEqual(found(program, 'bN'), ['nodes.count', 'nodes.supported', 'nodes.matches', 'nodes.exception', 'nodes.validResponse', 'rules.request']);
  assert.deepEqual(found(program, 'b3'), []);
  assert.deepEqual(found(program, 'time'), ['totals.timeouts', 'nodes.paired', 'nodes.elapsed', 'rules.timeout', 'rules.request', 'report.timeouts']);
  assert.deepEqual(found(program, 'reset'), ['rules.gap', 'rules.broken']);
  assert.deepEqual(found(program, 'stop'), Object.keys(program.rules).filter(name => !program.rules[name].then).map(name => 'rules.' + name));
  assert.deepEqual(found(program, 'mul'), ['nodes.count', 'rules.request']);
  assert.deepEqual(found(program, 'ratio'), ['report.averageMs']);
  assert.deepEqual(found(program, 'when'), ['report.maxMs']);

  const names = changed(
    ...['tx', 'stop', 'sub', 'bN', 'frame'].map(name => ['add', 'totals.' + name]),
    ['add', 'nodes.gap', ['ge', 'sub', 1]], ['set', 'rules.silence.when', 'gap'],
    ['set', 'rules.poll', { on: 'poll', when: true, set: { tx: 'bN', stop: 1, frame: 1 }, then: 'continue' }],
  );
  assert.deepEqual(found(names, 'poll', 'frame'), ['rules.poll']);
  assert.deepEqual(found(names, 'poll', 'rx'), []);
  assert.ok(!found(names, 'b1').includes('rules.poll'));
  assert.deepEqual(found(names, 'gap'), ['nodes.gap', 'rules.gap', 'rules.silence']);
  assert.deepEqual(found(names, 'sub'), ['totals.sub', 'nodes.elapsed', 'nodes.gap', 'report.unresolved']);
  assert.ok(found(names, 'rx').every(id => id.startsWith('rules.')));
  assert.deepEqual(found(names, 'totals', 'rx'), []);
});

test('find looks up nodes of a graph program', () => {
  const graph = JSON.parse(readFileSync(join(import.meta.dirname, 'crc16.zr'), 'utf8'));
  const step = Object.keys(graph.step).map(name => 'step.' + name);
  assert.deepEqual(found(graph, 'step'), ['update.result', ...step]);
  assert.deepEqual(found(graph, 'step.result'), ['update.result', 'step.result']);
  assert.deepEqual(found(graph, 'poly'), ['step.poly', 'step.feedback']);
  assert.deepEqual(found(graph, 'acc'), ['update.mixed', 'step.odd', 'step.shifted']);
  assert.deepEqual(found(graph, 'step', 'xor'), ['step.feedback']);
  assert.deepEqual(found(graph, 'fold'), ['main.result']);

  const names = {
    main: { acc: ['u16', 1], result: ['repeat', 2, 'acc', 'rules'] },
    rules: { shr: ['lsb', 'acc'], result: ['select', 'shr', 'acc', 'acc'] },
  };
  assert.deepEqual(found(names, 'shr'), ['rules.shr', 'rules.result']);
  assert.deepEqual(found(names, 'main', 'acc'), ['main.acc', 'main.result']);
  assert.deepEqual(found(names, 'stop'), []);
});

test('find needs every word and prints parts as get does', t => {
  const program = editable(t);
  program.edit(...JSON.parse(documentedEdit()));
  const run = (file, ...words) => {
    const result = zera('find', file, ...words);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trimEnd().split('\n').length, 1);
    return JSON.parse(result.stdout);
  };
  const both = run(program.file, 'rx', 'malformed');
  assert.deepEqual(both.parts.map(({ id }) => id), ['rules.invalid', 'rules.badResponse']);
  assert.deepEqual(run(program.file, ' rx  malformed '), both);
  assert.deepEqual(run(program.file, 'missing'), { count: 0, parts: [] });
  const graph = editable(t, 'crc16.zr');
  for (const [source, words] of [[program, ['functions']], [program, ['pending']], [program, ['checksum']], [program, ['nodes']], [graph, ['step']]]) {
    const { count, parts } = run(source.file, ...words);
    assert.equal(count, parts.length);
    assert.ok(count > 0);
    for (const part of parts) assert.deepEqual(part, source.get(part.id));
  }
  for (const words of [[''], [' ', '\t']]) program.reject(/^find: Expected at least one word$/, 'find', ...words);
  program.reject(/^Usage: /, 'find');
  writeFileSync(program.file, JSON.stringify({ ...readAnalyzer(), report: { missing: 'missing' } }));
  program.reject(/^report\.missing: /, 'find', 'pending');
  const examples = [...documentation.matchAll(/\$ \.\/zera find (.+)\n(.*)\n/g)];
  assert.equal(examples.length, 2);
  for (const [, args, output] of examples) assert.equal(zera('find', ...args.split(' ')).stdout, output + '\n');
});

test('find prints only IDs when more than 20 parts match', () => {
  const names = Array.from({ length: 21 }, (_, i) => 'state.mark' + i);
  const search = count => find(changed(...names.slice(0, count).map(id => ['add', id])), ['mark'], id => ({ id }));
  assert.deepEqual(search(20), { count: 20, parts: names.slice(0, 20).map(id => ({ id })) });
  const { hint, ...rest } = search(21);
  assert.deepEqual(rest, { count: 21, ids: names });
  assert.match(hint, /word/);
});

test('context connects a checksum graph and the programs that use it', t => {
  const stream = editable(t);
  const dir = join(stream.file, '..');
  const graph = { file: join(dir, 'crc16.zr'), get: id => JSON.parse(zera('get', join(dir, 'crc16.zr'), id).stdout) };
  const checksum = contextOf(stream, 'checksum');
  assert.deepEqual(checksum.uses, [{ ...graph.get('main.result'), id: 'crc16.zr:main.result' }]);
  assert.deepEqual(Object.keys(checksum.terms), ['fold', 'input']);
  assert.deepEqual(checksum.usedBy, ['rules.crc.when']);
  assert.deepEqual(contextOf(stream, 'rules.crc').uses[0], { id: 'checksum', value: 'crc16.zr' });

  const analyzer = readAnalyzer();
  function write(name, change = {}) {
    writeFileSync(join(dir, name), JSON.stringify({ ...analyzer, ...change }));
  }
  copyFileSync(graph.file, join(dir, 'other.zr'));
  symlinkSync(graph.file, join(dir, 'alias.zr'));
  write('unrelated.zr', { checksum: 'other.zr' });
  write('linked.zr', { checksum: 'alias.zr' });
  write('main.zr');
  const users = ['analyzer.zr', 'linked.zr', 'main.zr'];
  if (existsSync(join(dir, 'CRC16.zr'))) {
    write('upper.zr', { checksum: 'CRC16.zr' });
    users.push('upper.zr');
  }
  const result = contextOf(graph, 'main.result');
  assert.deepEqual(result.usedBy, users.map(file => file + ':checksum'));
  assert.deepEqual(result.affects, users.map(file => file + ':rules.crc.when'));
  assert.equal(Object.hasOwn(result, 'unread'), false);
  assert.deepEqual(contextOf({ file: join(dir, 'alias.zr') }, 'main.result'), result);
  assert.deepEqual(contextOf(graph, 'step.poly').affects, ['main.result', ...result.affects]);
  assert.deepEqual(contextOf(graph, 'main.seed').affects, result.affects);
  assert.deepEqual(contextOf(graph, 'main').usedBy, result.usedBy);

  writeFileSync(join(dir, 'broken.zr'), '{');
  write('invalid.zr', { report: { missing: 'missing' } });
  write('dangling.zr', { checksum: 'missing.zr' });
  mkdirSync(join(dir, 'folder.zr'));
  assert.deepEqual(contextOf(graph, 'main.result'), { ...result, unread: ['broken.zr', 'dangling.zr', 'folder.zr', 'invalid.zr'] });
  assert.equal(Object.hasOwn(contextOf(stream, 'checksum'), 'unread'), false);
});

test('context finds the users of a graph through a link to another directory', t => {
  const dir = mkdtempSync(join(tmpdir(), 'zera-link-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const [real, near] = ['real', 'near'].map(name => join(dir, name));
  mkdirSync(real);
  mkdirSync(near);
  copyFileSync(join(import.meta.dirname, 'crc16.zr'), join(real, 'crc16.zr'));
  symlinkSync('../real/crc16.zr', join(near, 'link.zr'));
  function write(file, checksum) {
    writeFileSync(file, JSON.stringify({ ...readAnalyzer(), checksum }));
  }
  write(join(real, 'far.zr'), 'crc16.zr');
  write(join(real, 'shared.zr'), 'crc16.zr');
  write(join(near, 'user.zr'), 'link.zr');
  symlinkSync('../real/shared.zr', join(near, 'shared.zr'));
  writeFileSync(join(real, 'broken.zr'), '{');
  symlinkSync('near', join(dir, 'folder'));
  for (const folder of ['near', 'folder']) {
    const result = contextOf({ file: join(dir, folder, 'link.zr') }, 'main.result');
    const users = ['shared.zr', 'user.zr', '../real/far.zr'];
    assert.deepEqual(result.usedBy, users.map(file => file + ':checksum'));
    assert.deepEqual(result.affects, users.map(file => file + ':rules.crc.when'));
    assert.deepEqual(result.unread, ['../real/broken.zr']);
  }
  assert.deepEqual(contextOf({ file: join(real, 'crc16.zr') }, 'main.result').usedBy, ['far.zr:checksum', 'shared.zr:checksum']);
});

test('context names a directory that it cannot list', { skip: process.getuid?.() === 0 }, t => {
  const { file } = editable(t, 'crc16.zr');
  const dir = join(file, '..');
  const near = mkdtempSync(join(tmpdir(), 'zera-near-'));
  t.after(() => rmSync(near, { recursive: true }));
  symlinkSync(file, join(near, 'link.zr'));
  chmodSync(dir, 0o311);
  try {
    const direct = contextOf({ file }, 'main.result');
    assert.deepEqual(direct.usedBy, []);
    assert.deepEqual(direct.unread, ['.']);
    const { unread } = contextOf({ file: join(near, 'link.zr') }, 'main.result');
    assert.equal(unread.length, 1);
    assert.equal(realpathSync(join(near, unread[0])), realpathSync(dir));
  } finally {
    chmodSync(dir, 0o755);
  }
});

test('context accepts a colon in the name of a file that uses the graph', t => {
  const { file } = editable(t, 'crc16.zr');
  writeFileSync(join(file, '..', 'a:nodes.b.zr'), JSON.stringify(readAnalyzer()));
  const files = ['a:nodes.b.zr', 'analyzer.zr'];
  const result = contextOf({ file }, 'main.result');
  assert.deepEqual(result.usedBy, files.map(name => name + ':checksum'));
  assert.deepEqual(result.affects, files.map(name => name + ':rules.crc.when'));
  assert.deepEqual(contextOf({ file }, 'step.poly').affects, ['main.result', ...result.affects]);
});

test('a block named like a file is not confused with a part of that file', () => {
  const graph = { main: { result: ['repeat', 1, 'one', 'analyzer'], one: ['u16', 1] }, analyzer: { result: ['shr', 'acc', 1] } };
  const files = [{ file: 'analyzer.zr', program: readAnalyzer() }];
  assert.deepEqual(explore(graph, 'analyzer', files).affects, ['analyzer.zr:rules.crc.when']);
  assert.deepEqual(explore(graph, 'analyzer', files).usedBy, ['main.result']);
});

// Iterate over a copy of the table: restoring the entries would make a live iterator visit them again.
function withoutName(table, name, check) {
  const entries = [...table];
  table.delete(name);
  try {
    check();
  } finally {
    table.clear();
    for (const [key, value] of entries) table.set(key, value);
  }
}

test('the stream compiler accepts exactly the names that help explains', () => {
  const { events, eventValues, actions, operators, reportOperators } = vocabulary;
  function accepts(table, name, change) {
    const program = channelProgram();
    change(program, program.rules.count);
    assert.doesNotThrow(() => streamDriver(program), name);
    withoutName(table, name, () => assert.throws(() => streamDriver(program), name));
  }
  // Operands come from the documented form, so this also checks the form.
  const sample = form => JSON.parse(form.replace(', ...', '').replaceAll('u64', '1').replaceAll('bool', 'true'));
  for (const name of [...events.keys()]) accepts(events, name, (_, rule) => { rule.on = name; });
  for (const name of [...actions.keys()]) accepts(actions, name, (_, rule) => { rule.then = name; });
  for (const [name, { type }] of [...eventValues]) {
    accepts(eventValues, name, (program, rule) => {
      if (type === 'bool') rule.when = name;
      else if (type === 'u64') rule.set.lines = ['add', 'next', name === 'bN' ? 'b7' : name];
      else assert.deepEqual(rule.set.channels.key, [name]);
    });
  }
  for (const [name, { type, form }] of [...operators]) {
    accepts(operators, name, (program, rule) => {
      rule.on = 'tx';
      if (type === 'bool') rule.when = sample(form);
      else rule.set.channels.set.copy = sample(form);
    });
  }
  for (const [name, { form }] of [...reportOperators]) {
    accepts(reportOperators, name, program => {
      program.report = { field: name === 'rows' ? ['rows', 'channels', { lines: 'lines' }] : sample(form) };
    });
  }
  const { eventValue } = vocabulary;
  assert.deepEqual(['b0', 'b255', 'b256', 'b01', 'bN', 'slot', 'toString'].map(eventValue), ['bN', 'bN', undefined, undefined, undefined, 'slot', undefined]);
});

test('the graph compiler accepts exactly the names that help explains', t => {
  const dir = mkdtempSync(join(tmpdir(), 'zera-names-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, 'program.zr');
  const program = {
    main: { seed: ['u16', 1], crc: ['fold', 'input', 'seed', 'update'], result: ['repeat', 2, 'crc', 'step'] },
    update: { result: ['xor', 'acc', 'byte'] },
    step: { odd: ['lsb', 'acc'], half: ['shr', 'acc', 1], result: ['select', 'odd', 'half', 'acc'] },
  };
  writeFileSync(file, JSON.stringify(program));
  const { instructions, graphValues } = vocabulary;
  const nodes = Object.values(program).flatMap(block => Object.values(block));
  assert.deepEqual(new Set(nodes.map(([op]) => op)), new Set(instructions.keys()));
  assert.equal(zera('check', file).status, 0);
  const url = new URL('help.mts', import.meta.url).href;
  for (const [table, names] of [['instructions', instructions], ['graphValues', graphValues]]) {
    for (const name of names.keys()) {
      const remove = `import { ${table} } from '${url}'; ${table}.delete('${name}');`;
      const result = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(remove), 'zera.mts', 'check', file],
        { cwd: import.meta.dirname, encoding: 'utf8' });
      assert.equal(result.status, 2, name);
      assert.match(JSON.parse(result.stderr).error, table === 'instructions' ? /unknown operation$/ : RegExp('unknown reference ' + name + '$'));
    }
  }
});

test('the documented vocabulary matches help', () => {
  for (const [heading, table] of [
    ['Event / 이벤트', 'events'], ['Event value / 이벤트 값', 'eventValues'], ['Action / 동작', 'actions'], ['Operator / 연산자'],
  ]) {
    const rows = documentation.split('| ' + heading + ' | Meaning / 뜻 |\n|---|---|\n')[1].split('\n\n')[0].split('\n');
    const documented = Object.fromEntries(rows.map(row => {
      const [, name, text] = row.match(/^\| `(\w+)` \| (.*?)<br>/);
      return [name, text.replaceAll('`', '').replace(/ +/g, ' ')];
    }));
    const entries = table ? [...vocabulary[table]] : [...vocabulary.operators, ...vocabulary.reportOperators];
    const explained = entries.filter(([, entry]) => !entry.obvious).map(([name, entry]) => [name, entry.meaning]);
    assert.deepEqual(documented, Object.fromEntries(explained));
  }
});

test('help lists every name and explains each meaning', () => {
  const run = (...args) => {
    const result = zera('help', ...args);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  const { usage, names } = run();
  assert.deepEqual(Object.keys(usage), ['build', 'run', 'analyze', 'check', 'get', 'find', 'context', 'set', 'edit', 'help']);
  for (const [kind, list] of Object.entries(names)) {
    for (const name of list) assert.ok(vocabulary.help(name).meanings.some(item => item.kind === kind && item.meaning), name);
  }
  assert.deepEqual(run('when').meanings.map(({ kind }) => kind), ['rule field', 'report operator']);
  assert.deepEqual(run('b0'), run('bN'));
  assert.deepEqual(run('when', 'b0', 'rule field'), [run('when'), run('b0'), run('rule field')]);
  for (const [kind, list] of Object.entries(names)) {
    assert.ok(!Object.values(names).flat().includes(kind), kind);
    const group = JSON.parse(JSON.stringify(vocabulary.help(kind)));
    assert.equal(group.kind, kind);
    assert.deepEqual(Object.keys(group.names), list);
    for (const name of list) {
      assert.deepEqual({ kind, ...group.names[name] }, JSON.parse(JSON.stringify(vocabulary.help(name))).meanings.find(item => item.kind === kind), name);
    }
  }
  assert.match(JSON.parse(zera('help', 'when', 'missing', 'absent').stderr).error, /^Unknown name: missing, absent\. /);
  for (const name of ['missing', '', 'b256', 'toString']) {
    const result = zera('help', name);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.match(JSON.parse(result.stderr).error, /^Unknown name: /);
  }
  for (const args of [[], ['get']]) {
    assert.match(JSON.parse(zera(...args).stderr).error, /^Usage: zera build file -o output \| .* \| edit file changes\|- \| help \[name\.\.\.\]$/);
  }
});

test('analyze points to run when it is given a stream program', () => {
  const result = zera('analyze', 'analyzer.zr', 'examples/sample.log');
  assert.equal(result.status, 2);
  assert.match(JSON.parse(result.stderr).error, /use: zera run file log$/);
});

test('the examples in help are valid and compile without warnings', t => {
  const example = name => vocabulary.help(name).meanings.find(item => item.example).example;
  function compile(name, changes) {
    const { driver } = streamDriver(changed(...changes));
    const result = spawnSync('clang', ['-fsyntax-only', '-Wall', '-Wextra', '-I', import.meta.dirname, '-x', 'c', '-'], { encoding: 'utf8', input: driver });
    assert.equal(result.status, 0, name + result.stderr);
    assert.equal(result.stderr, '', name);
  }
  for (const name of ['state', 'totals', 'tables', 'nodes', 'rules', 'report', 'changes']) compile(name, example(name));
  compile('expression', [['set', 'rules.poll.when', example('expression')]]);
  const graph = editable(t, 'crc16.zr');
  const original = graph.read();
  for (const name of ['block', 'node']) {
    graph.edit(...example(name));
    writeFileSync(graph.file, original);
  }
  for (const id of example('id')) findPart(id.startsWith('step.') ? JSON.parse(original) : readAnalyzer(), id);
  const program = editable(t);
  for (const name of ['set', 'edit']) {
    const [, command] = example(name).match(/^zera (.*)$/);
    const [verb, , ...rest] = command.match(/'[^']*'|\S+/g).map(word => word.replaceAll("'", ''));
    const result = zera(verb, program.file, ...rest);
    assert.equal(result.status, 0, result.stderr);
  }
});
