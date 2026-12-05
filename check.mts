import { readFileSync } from 'node:fs';

function object(value: unknown, required: string[], optional: string[] = []): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw Error('Expected an object');
  }
  const fields = value as Record<string, unknown>;
  for (const key of required) {
    if (!Object.hasOwn(fields, key)) throw Error('Missing field: ' + key);
  }
  for (const key of Object.keys(fields)) {
    if (![...required, ...optional].includes(key)) throw Error('Unknown field: ' + key);
  }
  return fields;
}

function name(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw Error('Expected a nonempty name');
  return value;
}

function names(value: unknown): string[] {
  if (!Array.isArray(value) || !value.length) throw Error('Expected a nonempty list of names');
  const result = value.map(name);
  if (new Set(result).size !== result.length) throw Error('Duplicate name');
  return result;
}

function member(value: unknown, domain: string[]): string {
  const item = name(value);
  if (!domain.includes(item)) throw Error('Undeclared name: ' + item);
  return item;
}

function check(model: unknown, requirement: unknown) {
  const spec = object(model, ['states', 'inputs', 'start', 'transitions']);
  const rule = object(requirement, ['id', 'input', 'forbid']);
  const states = names(spec.states);
  const inputs = names(spec.inputs);
  const start = member(spec.start, states);
  const forbidden = member(rule.forbid, states);
  const input = member(rule.input, inputs);
  const id = name(rule.id);
  if (!Array.isArray(spec.transitions)) throw Error('Expected transitions array');
  const edges = spec.transitions.map((value, index) => {
    const edge = object(value, ['from', 'to'], ['when']);
    return { index, from: member(edge.from, states), to: member(edge.to, states),
      when: edge.when === undefined ? undefined : member(edge.when, inputs) };
  });

  const queue = [start];
  const parent = new Map<string, number>();
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const state = queue[cursor];
    if (state === forbidden) {
      const path = [];
      let current = state;
      while (current !== start) {
        const edge = edges[parent.get(current)!];
        path.push({ location: '/transitions/' + edge.index, from: edge.from, to: edge.to });
        current = edge.from;
      }
      return { status: 'violation', rule: id, input, start, path: path.reverse() };
    }
    for (const edge of edges) {
      if (edge.from !== state || (edge.when !== undefined && edge.when !== input)) continue;
      if (edge.to === start || parent.has(edge.to)) continue;
      parent.set(edge.to, edge.index);
      queue.push(edge.to);
    }
  }
  return { status: 'pass', rule: id, input };
}

try {
  if (process.argv.length !== 4) throw Error('Usage: node check.mts MODEL.json RULE.json');
  const [model, rule] = process.argv.slice(2).map(file => JSON.parse(readFileSync(file, 'utf8')));
  const result = check(model, rule);
  console.log(JSON.stringify(result));
  process.exitCode = result.status === 'pass' ? 0 : 1;
} catch (error) {
  console.error(JSON.stringify({ status: 'error', message: String(error) }));
  process.exitCode = 2;
}
