import { isStream, object, parse } from './edit.mts';

type Fields = Record<string, unknown>;
type Edge = [from: string, to: string];

function graphEdges(program: Fields): Edge[] {
  const edges: Edge[] = [];
  for (const [name, nodes] of Object.entries(program)) {
    for (const [key, node] of Object.entries(nodes as Fields)) {
      const [op, ...args] = node as unknown[];
      const from = name + '.' + key;
      const body = op === 'fold' || op === 'repeat' ? args.pop() : undefined;
      for (const arg of args) {
        if (typeof arg === 'string' && Object.hasOwn(nodes as Fields, arg)) edges.push([from, name + '.' + arg]);
      }
      if (body !== undefined) edges.push([from, String(body) + '.result']);
    }
  }
  return edges;
}

function streamEdges(program: Fields): Edge[] {
  const edges: Edge[] = [];
  const nodes = program.nodes as Fields;
  const tables = (program.tables ?? {}) as Record<string, { keys: Fields; values: string[] }>;
  const ids = new Map<string, string>();
  for (const key of program.state as string[]) ids.set('state.' + key, 'state.' + key);
  for (const key of program.totals as string[]) ids.set(key, 'totals.' + key);
  for (const key of Object.keys(nodes)) ids.set(key, 'nodes.' + key);
  for (const [name, { keys, values }] of Object.entries(tables)) {
    for (const key of Object.keys(keys)) ids.set(name + '.' + key, 'tables.' + name + '.keys.' + key);
    for (const key of values) ids.set(name + '.' + key, 'tables.' + name + '.values.' + key);
  }

  function visit(from: string, value: unknown) {
    if (Array.isArray(value)) {
      for (const arg of value.slice(1)) visit(from, arg);
      return;
    }
    const to = typeof value === 'string' ? ids.get(value) : undefined;
    if (to) edges.push([from, to]);
  }

  for (const [key, value] of Object.entries(nodes)) visit('nodes.' + key, value);
  for (const [name, rule] of Object.entries(program.rules as Record<string, Fields>)) {
    visit('rules.' + name + '.when', rule.when);
    if (rule.then === 'reset') {
      for (const key of program.state as string[]) edges.push(['rules.' + name + '.then', 'state.' + key]);
    }
    for (const [key, value] of Object.entries(rule.set as Fields)) {
      const from = 'rules.' + name + '.set.' + key;
      if (!Object.hasOwn(tables, key)) {
        edges.push([from, ids.get(key)!]);
        visit(from, value);
        continue;
      }
      const update = value as { key: unknown[]; set: Fields };
      edges.push([from, 'tables.' + key]);
      for (const column of Object.keys(tables[key].keys)) edges.push([from + '.key', ids.get(key + '.' + column)!]);
      for (const item of update.key) visit(from + '.key', item);
      for (const [column, item] of Object.entries(update.set)) {
        edges.push([from + '.set.' + column, ids.get(key + '.' + column)!]);
        visit(from + '.set.' + column, item);
      }
    }
  }
  for (const [key, value] of Object.entries(program.report as Fields)) {
    const from = 'report.' + key;
    if (!Array.isArray(value) || value[0] !== 'rows' || !object(value[2])) {
      visit(from, value);
      continue;
    }
    edges.push([from, 'tables.' + value[1]]);
    for (const [column, item] of Object.entries(value[2])) visit(from + '.' + column, item);
  }
  return edges;
}

// Requires a program that has passed every check.
export function references(program: Fields, id: string): { uses: string[]; usedBy: string[] } {
  const edges = isStream(program) ? streamEdges(program) : graphEdges(program);
  const path = parse(program, id);
  function inside(part: string): boolean {
    const other = parse(program, part);
    return path.every((key, depth) => key === other[depth]);
  }
  const uses = edges.filter(([from, to]) => inside(from) && !inside(to)).map(([, to]) => to);
  const usedBy = edges.filter(([from, to]) => inside(to) && !inside(from)).map(([from]) => from);
  return { uses: [...new Set(uses)], usedBy: [...new Set(usedBy)] };
}
