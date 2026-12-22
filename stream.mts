type Expr = { code: string; type: 'bool' | 'u64' };
type Fields = Record<string, unknown>;

function fields(value: unknown, name: string): Fields {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Expected object: ' + name);
  return value as Fields;
}

function names(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || !value.length || new Set(value).size !== value.length ||
      !value.every(key => typeof key === 'string' && /^[a-zA-Z_]\w*$/.test(key))) {
    throw Error('Invalid names: ' + name);
  }
  return value;
}

const operators = new Map([
  ['add', '+'], ['sub', '-'], ['mul', '*'], ['band', '&'], ['eq', '=='],
  ['ge', '>='], ['and', '&&'], ['or', '||'],
]);

export function streamDriver(program: Fields) {
  const state = names(program.state, 'state');
  const totals = names(program.totals, 'totals');
  const nodes = fields(program.nodes, 'nodes');
  const report = fields(program.report, 'report');
  const rules = program.rules;
  if (program.stream !== 'watch' || !Array.isArray(rules) || !rules.length) throw Error('Invalid watch program');
  const allowed = ['stream', 'checksum', 'state', 'totals', 'nodes', 'rules', 'report'];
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
  for (const key of ['length', 'slot', 'time', 'lost', 'invalid', 'crcOk']) {
    if (variables.has(key)) throw Error('Reserved name: ' + key);
    variables.set(key, { code: 'e.' + key, type: key === 'invalid' || key === 'crcOk' ? 'bool' : 'u64' });
  }
  let reporting = false;
  let location = '';
  function fail(reason: string): never {
    throw Error(location + ': ' + reason);
  }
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
      const known = variables.get(value);
      if (known) {
        if (reporting || !writable.has(value)) return known;
        const local = 'old_' + known.code.replace('state->', '');
        snapshots.set(local, known.code);
        return { code: local, type: 'u64' };
      }
      if (reporting) fail('Unknown total: ' + value);
      if (/^b(0|[1-9]\d*)$/.test(value) && Number(value.slice(1)) < 256) {
        return { code: '((uint64_t)e.bytes[' + value.slice(1) + '])', type: 'u64' };
      }
      if (!Object.hasOwn(nodes, value)) fail('Unknown reference: ' + value);
      if (visiting.has(value)) fail('cycle through nodes.' + value);
      visiting.add(value);
      const caller = location;
      location = 'nodes.' + value;
      const result = expression(nodes[value]);
      location = caller;
      visiting.delete(value);
      const code = 'n_' + value;
      definitions.push('  const ' + (result.type === 'bool' ? 'bool' : 'uint64_t') + ' ' + code + ' = ' + result.code + ';');
      variables.set(value, { code, type: result.type });
      nodeTypes.set(value, result.type);
      return { code, type: result.type };
    }
    if (!Array.isArray(value)) fail('Expected expression');
    const [op, ...args] = value;
    if (op === 'not' && args.length === 1) return { code: '(!' + typed(args[0], 'bool') + ')', type: 'bool' };
    const logic = op === 'and' || op === 'or';
    if (args.length < 2 || (!logic && args.length !== 2)) fail('Invalid arity: ' + op);
    const parts = args.map(arg => typed(arg, logic ? 'bool' : 'u64'));
    if (op === 'max') {
      const [a, b] = parts;
      return { code: '(' + a + ' > ' + b + ' ? ' + a + ' : ' + b + ')', type: 'u64' };
    }
    const symbol = operators.get(op);
    if (!symbol) fail('Unknown operator: ' + op);
    return { code: '(' + parts.join(' ' + symbol + ' ') + ')', type: logic || op === 'eq' || op === 'ge' ? 'bool' : 'u64' };
  }
  function typed(value: unknown, type: Expr['type']): string {
    const result = expression(value);
    if (result.type !== type) fail('Expected ' + type + ': ' + JSON.stringify(value));
    return result.code;
  }
  for (const key of names(Object.keys(nodes), 'nodes')) {
    if (variables.has(key) || /^b\d+$/.test(key)) throw Error('Reserved name: ' + key);
  }
  const conditions = new Map(['gap', 'poll', 'broken', 'silence', 'tx', 'rx'].map(kind => [kind, 'e.kind == ' + kind.toUpperCase()]));
  conditions.set('frame', '(e.kind == TX || e.kind == RX)');
  const actions: string[] = [];
  for (const [index, rule] of rules.entries()) {
    location = 'rules[' + index + ']';
    if (!Array.isArray(rule) || rule.length < 3 || rule.length > 4) fail('Invalid rule');
    const [kind, predicate, updates, effect = 'stop'] = rule;
    if (!conditions.has(kind) || !['stop', 'continue', 'reset', 'diagnose'].includes(effect)) fail('Invalid rule action');
    actions.push('  if (' + conditions.get(kind) + ' && ' + typed(predicate, 'bool') + ') {');
    const assignments = Object.entries(fields(updates, location + '.updates'));
    for (const [key, value] of assignments) {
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
  let comma = '';
  for (const key of names(Object.keys(report), 'report')) {
    location = 'report.' + key;
    const value = report[key];
    lines.push('  fputs(' + JSON.stringify(comma + '"' + key + '":') + ', stdout);');
    comma = ',';
    if (Array.isArray(value) && ['ratio', 'when'].includes(value[0]) && value.length === 3) {
      const a = typed(value[1], 'u64');
      const b = typed(value[2], 'u64');
      if (value[0] === 'ratio') lines.push('  if (' + b + ') put_ratio((double)' + a + ' / ' + b + ');');
      else lines.push('  if (' + a + ') printf("%" PRIu64, (uint64_t)' + b + ');');
      lines.push('  else fputs("null", stdout);');
    } else {
      lines.push('  printf("%" PRIu64, (uint64_t)' + typed(value, 'u64') + ');');
    }
  }
  lines.push('  puts("}");', '}');
  return { driver: lines.join('\n') + '\n', nodeTypes };
}
