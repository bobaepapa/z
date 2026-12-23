import { actions as effects, eventValue, eventValues, events, operators, reportOperators } from './help.mts';

type Expr = { code: string; type: 'bool' | 'u64' | 'text' };
type Fields = Record<string, unknown>;
type Table = { keys: [string, 'u64' | 'text'][]; values: string[] };

function object(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function exact(value: unknown, keys: string[]): value is Fields {
  return object(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function identifiers(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && new Set(value).size === value.length &&
    value.every(key => typeof key === 'string' && /^[a-zA-Z_]\w*$/.test(key));
}

function fields(value: unknown, name: string): Fields {
  if (!object(value)) throw Error('Expected object: ' + name);
  return value;
}

function names(value: unknown, name: string): string[] {
  if (!identifiers(value)) throw Error('Invalid names: ' + name);
  return value;
}

function columns(name: string, table: Table, row: string, values: string): Map<string, Expr> {
  const result = new Map<string, Expr>();
  for (const [i, [key, type]] of table.keys.entries()) {
    result.set(name + '.' + key, { code: row + '->keys[' + i + '].' + (type === 'text' ? 'text' : 'number'), type });
  }
  for (const [i, key] of table.values.entries()) {
    result.set(name + '.' + key, { code: row + '->' + values + '[' + i + ']', type: 'u64' });
  }
  return result;
}

const symbols = new Map([
  ['add', '+'], ['sub', '-'], ['mul', '*'], ['band', '&'], ['eq', '=='],
  ['ge', '>='], ['and', '&&'], ['or', '||'],
]);

export function streamDriver(program: Fields) {
  const state = names(program.state, 'state');
  const totals = names(program.totals, 'totals');
  const nodes = fields(program.nodes, 'nodes');
  const report = fields(program.report, 'report');
  const rules = program.rules;
  if (program.stream !== 'watch') throw Error('Invalid watch program');
  if (!object(rules) || !Object.keys(rules).length) throw Error('rules: Expected nonempty object of named rules');
  const allowed = ['stream', 'checksum', 'state', 'totals', 'tables', 'nodes', 'rules', 'report'];
  for (const key of Object.keys(program)) if (!allowed.includes(key)) throw Error('Unknown field: ' + key);
  const variables = new Map<string, Expr>();
  const writable = new Map<string, string>();
  const lines = [
    '#include <stdint.h>',
    'typedef struct { ' + state.map(key => 'uint64_t s_' + key + ';').join(' ') + ' } State;',
    '#include "watch.h"',
  ];
  for (const key of totals) {
    lines.push('static uint64_t t_' + key + ';');
    writable.set(key, 't_' + key);
  }
  for (const key of state) writable.set('state.' + key, 'state->s_' + key);
  const snapshots = new Map<string, string>();
  for (const [key, code] of writable) {
    if (/^b\d+$/.test(key)) throw Error('Reserved name: ' + key);
    variables.set(key, { code, type: 'u64' });
  }
  for (const [key, { type }] of eventValues) {
    if (key === 'bN' || type === 'text') continue;
    if (variables.has(key)) throw Error('Reserved name: ' + key);
    variables.set(key, { code: 'e.' + key, type });
  }
  if (variables.has('channel')) throw Error('Reserved name: channel');
  let reporting = false;
  let location = '';
  function fail(reason: string): never {
    throw Error(location + ': ' + reason);
  }
  const tables = new Map<string, Table>();
  if (Object.hasOwn(program, 'tables')) {
    const declared = program.tables;
    if (!object(declared) || !Object.keys(declared).length) throw Error('tables: Expected nonempty object');
    for (const [name, table] of Object.entries(declared)) {
      location = 'tables.' + name;
      if (!identifiers([name])) fail('Invalid table name');
      if (variables.has(name) || Object.hasOwn(nodes, name) || /^b\d+$/.test(name) || ['channel', 'state'].includes(name)) {
        fail('Reserved name: ' + name);
      }
      if (!exact(table, ['keys', 'values', 'limit'])) fail('Expected exactly keys, values and limit');
      const { keys, values, limit } = table;
      if (!object(keys) || !identifiers(Object.keys(keys))) fail('Invalid names: keys');
      const types: Table['keys'] = [];
      for (const [key, type] of Object.entries(keys)) {
        if (type !== 'u64' && type !== 'text') fail('Expected u64 or text: keys.' + key);
        types.push([key, type]);
      }
      if (!identifiers(values)) fail('Invalid names: values');
      const duplicate = values.find(key => Object.hasOwn(keys, key));
      if (duplicate !== undefined) fail('Duplicate column: ' + duplicate);
      if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 65535) {
        fail('Expected limit from 1 to 65535');
      }
      tables.set(name, { keys: types, values });
      const text = types.map(([, type]) => type === 'text' ? 't' : 'u').join('');
      lines.push('static Table table_' + name + ' __attribute__((unused)) = {.name = "' + name + '", .types = "' + text +
        '", .keys = ' + types.length + ', .values = ' + values.length + ', .limit = ' + limit + '};');
    }
  }
  let row: Map<string, Expr> | undefined;
  const visiting = new Set<string>();
  const definitions: string[] = [];
  const nodeTypes = new Map<string, string>();
  lines.push('static void process(Event e, State *state) {', '  (void)e;', '  (void)state;');
  function expression(value: unknown): Expr {
    if (typeof value === 'boolean') return { code: String(value), type: 'bool' };
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
      return { code: String(value) + 'ULL', type: 'u64' };
    }
    if (typeof value === 'string') {
      const column = row?.get(value);
      if (column) return column;
      const known = variables.get(value);
      if (known) {
        if (reporting || !writable.has(value)) return known;
        const local = 'old_' + known.code.replace('state->', '');
        snapshots.set(local, known.code);
        return { code: local, type: 'u64' };
      }
      if (reporting) fail('Unknown total: ' + value);
      if (eventValue(value) === 'bN') {
        return { code: '((uint64_t)e.bytes[' + value.slice(1) + '])', type: 'u64' };
      }
      if (!Object.hasOwn(nodes, value)) fail('Unknown reference: ' + value);
      if (visiting.has(value)) fail('cycle through nodes.' + value);
      visiting.add(value);
      const caller = { location, row };
      location = 'nodes.' + value;
      row = undefined;
      const result = expression(nodes[value]);
      ({ location, row } = caller);
      visiting.delete(value);
      const code = 'n_' + value;
      definitions.push('  const ' + (result.type === 'bool' ? 'bool' : 'uint64_t') + ' ' + code + ' = ' + result.code + ';');
      variables.set(value, { code, type: result.type });
      nodeTypes.set(value, result.type);
      return { code, type: result.type };
    }
    if (!Array.isArray(value)) fail('Expected expression');
    const [name, ...args] = value;
    const op = operators.has(name) ? name : undefined;
    if (op === 'not' && args.length === 1) return { code: '(!' + typed(args[0], 'bool') + ')', type: 'bool' };
    const logic = op === 'and' || op === 'or';
    if (args.length < 2 || (!logic && args.length !== 2)) fail('Invalid arity: ' + name);
    const parts = args.map(arg => typed(arg, logic ? 'bool' : 'u64'));
    if (op === 'max') {
      const [a, b] = parts;
      return { code: '(' + a + ' > ' + b + ' ? ' + a + ' : ' + b + ')', type: 'u64' };
    }
    const symbol = symbols.get(op);
    if (!symbol) fail('Unknown operator: ' + name);
    return { code: '(' + parts.join(' ' + symbol + ' ') + ')', type: logic || op === 'eq' || op === 'ge' ? 'bool' : 'u64' };
  }
  function typed(value: unknown, type: Expr['type']): string {
    const result = expression(value);
    if (result.type !== type) fail('Expected ' + type + ': ' + JSON.stringify(value));
    return result.code;
  }
  for (const key of names(Object.keys(nodes), 'nodes')) {
    if (variables.has(key) || key === 'channel' || /^b\d+$/.test(key)) throw Error('Reserved name: ' + key);
  }
  const conditions = new Map([...events.keys()].map(kind =>
    [kind, kind === 'frame' ? '(e.kind == TX || e.kind == RX)' : 'e.kind == ' + kind.toUpperCase()]));
  const actions: string[] = [];
  function updateTable(name: string, table: Table, update: unknown) {
    if (!exact(update, ['key', 'set'])) fail('Expected exactly key and set: ' + name);
    const { key, set } = update;
    if (!Array.isArray(key) || key.length !== table.keys.length) {
      fail('Expected ' + table.keys.length + ' key values: ' + name);
    }
    const keyValues = table.keys.map(([column, type], i) => {
      if (type === 'u64') return '{.number = ' + typed(key[i], 'u64') + '}';
      const source = eventValue(key[i]);
      if (!source || eventValues.get(source)!.type !== 'text') fail('Expected channel: ' + name + '.' + column);
      return '{.text = e.' + source + '}';
    });
    if (!object(set)) fail('Expected object: ' + name + '.set');
    const assignments = Object.entries(set);
    const local = 'row_' + name;
    actions.push('    ' + (assignments.length ? 'Row *' + local + ' = ' : '') +
      'select_row(&table_' + name + ', e.line, (const Key[]){' + keyValues.join(', ') + '});');
    row = columns(name, table, local, 'old');
    for (const [column, value] of assignments) {
      const index = table.values.indexOf(column);
      if (index < 0) fail('Unknown value column: ' + name + '.' + column);
      actions.push('    ' + local + '->values[' + index + '] = ' + typed(value, 'u64') + ';');
    }
    row = undefined;
  }
  for (const [name, rule] of Object.entries(rules)) {
    location = 'rules.' + name;
    if (!identifiers([name])) fail('Invalid rule name');
    if (!exact(rule, ['on', 'when', 'set']) && !exact(rule, ['on', 'when', 'set', 'then'])) {
      fail('Expected on, when, set and optional then');
    }
    const kind = rule.on;
    const effect = Object.hasOwn(rule, 'then') ? rule.then : 'stop';
    if (typeof kind !== 'string' || !conditions.has(kind)) fail('Unknown event kind: ' + JSON.stringify(kind));
    if (typeof effect !== 'string' || !effects.has(effect)) fail('Invalid rule action');
    if (!object(rule.set)) fail('Expected object: set');
    actions.push('  if (' + conditions.get(kind) + ' && ' + typed(rule.when, 'bool') + ') {');
    for (const [key, value] of Object.entries(rule.set)) {
      const table = tables.get(key);
      if (table) {
        updateTable(key, table, value);
        continue;
      }
      if (!writable.has(key)) fail('Unknown destination: ' + key);
      actions.push('    ' + writable.get(key) + ' = ' + typed(value, 'u64') + ';');
    }
    if (effect === 'reset') actions.push('    reset(e.channel);');
    if (effect === 'diagnose') {
      actions.push('    fprintf(stderr, "line %" PRIu64 ": CRC CH%s/slot%" PRIu64 " %s\\n", e.line, e.channel ? e.channel : "", e.slot, e.kind == TX ? "TX" : "RX");');
    }
    if (effect !== 'continue') actions.push('    return;');
    actions.push('  }');
  }
  for (const key of Object.keys(nodes)) if (!nodeTypes.has(key)) throw Error('Unused node: ' + key);
  for (const [local, code] of snapshots) lines.push('  const uint64_t ' + local + ' = ' + code + ';');
  lines.push(...definitions, ...actions, '}', 'static void report(void) {', "  putchar('{');");
  reporting = true;
  variables.clear();
  for (const key of totals) variables.set(key, { code: 't_' + key, type: 'u64' });
  function reportOperator(value: unknown): unknown {
    return Array.isArray(value) && reportOperators.has(value[0]) ? value[0] : undefined;
  }
  function printField(value: unknown, indent: string) {
    const op = reportOperator(value);
    if (Array.isArray(value) && (op === 'ratio' || op === 'when') && value.length === 3) {
      const a = typed(value[1], 'u64');
      const b = typed(value[2], 'u64');
      if (op === 'ratio') lines.push(indent + 'if (' + b + ') put_ratio((double)' + a + ' / ' + b + ');');
      else lines.push(indent + 'if (' + a + ') printf("%" PRIu64, (uint64_t)' + b + ');');
      lines.push(indent + 'else fputs("null", stdout);');
      return;
    }
    const column = typeof value === 'string' ? row?.get(value) : undefined;
    if (column?.type === 'text') lines.push(indent + 'put_text(' + column.code + ');');
    else lines.push(indent + 'printf("%" PRIu64, (uint64_t)' + typed(value, 'u64') + ');');
  }
  function printRows(value: unknown[]) {
    const [, name, rowFields] = value;
    const table = typeof name === 'string' ? tables.get(name) : undefined;
    if (value.length !== 3) fail('Expected ["rows", table, fields]');
    if (!table) fail('Unknown table: ' + JSON.stringify(name));
    if (!object(rowFields) || !identifiers(Object.keys(rowFields))) fail('Invalid row fields');
    const caller = location;
    row = columns(name as string, table, 'table_' + name + '.rows[i]', 'values');
    lines.push("  putchar('[');", '  for (size_t i = 0; i < table_' + name + '.count; i++) {', '    fputs(i ? ",{" : "{", stdout);');
    let comma = '';
    for (const [key, field] of Object.entries(rowFields)) {
      location = caller + '.' + key;
      if (reportOperator(field) === 'rows') fail('rows cannot be nested');
      lines.push('    fputs(' + JSON.stringify(comma + '"' + key + '":') + ', stdout);');
      comma = ',';
      printField(field, '    ');
    }
    lines.push("    putchar('}');", '  }', "  putchar(']');");
    row = undefined;
    location = caller;
  }
  let comma = '';
  for (const key of names(Object.keys(report), 'report')) {
    location = 'report.' + key;
    const value = report[key];
    lines.push('  fputs(' + JSON.stringify(comma + '"' + key + '":') + ', stdout);');
    comma = ',';
    if (Array.isArray(value) && reportOperator(value) === 'rows') printRows(value);
    else printField(value, '  ');
  }
  lines.push('  puts("}");', '}');
  return { driver: lines.join('\n') + '\n', nodeTypes };
}
