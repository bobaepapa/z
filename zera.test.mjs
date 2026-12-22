import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, linkSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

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
    [program => { program.rules[9][1] = ['not', 'count']; }, /^rules\[9\]: /],
    [program => { program.rules[4][2] = [1]; }, /rules\[4\]\.updates/],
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
  program.rules.unshift(
    ['gap', ['eq', 'state.pending', 1], { malformed: ['add', 'malformed', 1] }],
    ['gap', true, { 'state.pending': 1 }, 'reset'],
  );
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
    rules: [['frame', true, { lines: 'one' }]],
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
    rules: [['poll', true, {
      lines: 'next', channels: { key: ['channel'], set: { events: ['add', 'channels.events', 1] } },
    }]],
    report: { rows: ['rows', 'channels', { name: 'channels.name', events: 'channels.events' }] },
  };
}

test('a table keyed by function code adds the documented report field', t => {
  const program = readAnalyzer();
  program.tables = {
    functions: { keys: { code: 'u64' }, values: ['requests', 'responses', 'timeouts', 'total'], limit: 256 },
  };
  function update(kind, total, key, set) {
    const rule = program.rules.find(rule => rule[0] === kind && Object.hasOwn(rule[2], total));
    rule[2].functions = { key: [key], set };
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
  program.rules.push(['gap', true, { channels: { key: ['channel'], set: {} } }]);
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
  program.rules[0].push('continue');
  program.rules.push(['poll', true, {
    channels: { key: ['channel'], set: { copy: 'channels.events' } },
  }, 'reset']);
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
  delete unused.rules[0][2].channels;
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
  const update = change => program => { change(program.rules[0][2].channels, program); };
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
    [update(value => { value.extra = 1; }), /^rules\[0\]: /],
    [update(value => { delete value.set; }), /^rules\[0\]: /],
    [update(value => { value.key = []; }), /^rules\[0\]: /],
    [update(value => { value.key = ['slot']; }), /^rules\[0\]: /],
    [update((value, program) => { program.tables.channels.keys.name = 'u64'; }), /^rules\[0\]: /],
    [update((value, program) => {
      program.tables.channels.keys.name = 'u64';
      value.key = ['channels.events'];
    }), /^rules\[0\]: /],
    [update(value => { value.set = []; }), /^rules\[0\]: /],
    [update(value => { value.set.name = 1; }), /^rules\[0\]: /],
    [update(value => { value.set.missing = 1; }), /^rules\[0\]: /],
    [update(value => { value.set.copy = 'channels.name'; }), /^rules\[0\]: /],
    [update(value => { value.set.copy = 'channel'; }), /^rules\[0\]: /],
    [update((value, program) => {
      program.tables.other = other;
      value.set.copy = 'other.count';
    }), /^rules\[0\]: /],
    [program => { program.rules[0][1] = ['ge', 'channels.events', 1]; }, /^rules\[0\]: /],
    [program => { program.rules[0][2].lines = 'channels.events'; }, /^rules\[0\]: /],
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
