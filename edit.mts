type Fields = Record<string, unknown>;
type Container = { list: boolean; entries: [string, unknown][]; build: (entries: [string, unknown][]) => unknown };

export function object(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isStream(program: Fields): boolean {
  return Object.hasOwn(program, 'stream');
}

export function parse(program: Fields, id: string): string[] {
  const path = id.split('.');
  if (isStream(program) && path[0] === 'rules' && path[2] === 'set' && path[3] === 'state' && path.length > 4) {
    path.splice(3, 2, 'state.' + path[4]);
  }
  return path;
}

// Rebuilds use Object.fromEntries because assigning a "__proto__" key creates no property.
function open(program: Fields, path: string[], value: unknown): Container | undefined {
  if (object(value)) return { list: false, entries: Object.entries(value), build: Object.fromEntries };
  if (!isStream(program) || !Array.isArray(value)) return undefined;
  const [section, , field] = path;
  if ((path.length === 1 && (section === 'state' || section === 'totals')) ||
    (path.length === 3 && section === 'tables' && field === 'values')) {
    return { list: true, entries: value.map(name => [name, undefined]), build: entries => entries.map(([name]) => name) };
  }
  const [op, table, columns] = value;
  if (path.length === 2 && section === 'report' && value.length === 3 && op === 'rows' && object(columns)) {
    return { list: false, entries: Object.entries(columns), build: entries => [op, table, Object.fromEntries(entries)] };
  }
  return undefined;
}

export function findPart(program: Fields, id: string): { list: boolean; value: unknown } {
  const path = parse(program, id);
  let part: { list: boolean; value: unknown } = { list: false, value: program };
  for (const [depth, key] of path.entries()) {
    const container = open(program, path.slice(0, depth), part.value);
    const entry = container?.entries.find(([name]) => name === key);
    if (!container || !entry) throw Error(id + ' does not exist');
    part = { list: container.list, value: entry[1] };
  }
  return part;
}

export function childNames(program: Fields, id: string): string[] {
  return open(program, parse(program, id), findPart(program, id).value)?.entries.map(([name]) => name) ?? [];
}

function rewrite(program: Fields, id: string, change: (container: Container, key: string) => void): Fields {
  const path = parse(program, id);
  function visit(value: unknown, depth: number): unknown {
    const container = open(program, path.slice(0, depth), value);
    if (!container) throw Error(id + ': ' + path.slice(0, depth).join('.') + ' cannot contain parts');
    const key = path[depth];
    if (depth === path.length - 1) {
      change(container, key);
    } else {
      const entry = container.entries.find(([name]) => name === key);
      if (!entry) throw Error(id + ': ' + path.slice(0, depth + 1).join('.') + ' does not exist');
      entry[1] = visit(entry[1], depth + 1);
    }
    return container.build(container.entries);
  }
  return visit(program, 0) as Fields;
}

function add(program: Fields, id: string, args: unknown[]): Fields {
  const path = parse(program, id);
  const firstTable = isStream(program) && path.length === 2 && path[0] === 'tables' && !Object.hasOwn(program, 'tables');
  const base = firstTable ? add(program, 'tables', Object.hasOwn(program, 'nodes') ? [{}, 'nodes'] : [{}]) : program;
  return rewrite(base, id, ({ list, entries }, key) => {
    if (entries.some(([name]) => name === key)) throw Error(id + ' already exists');
    if (list && args.length) throw Error(id + ' is a list name and takes no value');
    if (!list && !args.length) throw Error(id + ' needs a value');
    const [value, before] = args;
    const index = args.length < 2 ? entries.length : entries.findIndex(([name]) => name === before);
    if (index < 0) throw Error(id + ': sibling ' + before + ' does not exist');
    entries.splice(index, 0, [key, value]);
  });
}

function remove(program: Fields, id: string): Fields {
  findPart(program, id);
  const result = rewrite(program, id, ({ entries }, key) => {
    entries.splice(entries.findIndex(([name]) => name === key), 1);
  });
  const lastTable = isStream(program) && parse(program, id).length === 2 && id.startsWith('tables.') &&
    object(result.tables) && !Object.keys(result.tables).length;
  return lastTable ? remove(result, 'tables') : result;
}

export function setPart(program: Fields, id: string, value: unknown): Fields {
  if (findPart(program, id).list) throw Error(id + ' is a list name and has no value');
  return rewrite(program, id, ({ entries }, key) => {
    entries.find(([name]) => name === key)![1] = value;
  });
}

function applyChange(program: Fields, change: unknown): Fields {
  if (Array.isArray(change) && typeof change[1] === 'string') {
    const [op, id, ...args] = change;
    if (op === 'set' && args.length === 1) return setPart(program, id, args[0]);
    if (op === 'add' && (args.length < 2 || (args.length === 2 && typeof args[1] === 'string'))) return add(program, id, args);
    if (op === 'remove' && !args.length) return remove(program, id);
  }
  throw Error('Expected ["set", id, value], ["add", id, value], ["add", id, value, sibling], ["add", list name id] or ["remove", id]');
}

export function applyChanges(program: Fields, changes: unknown[]): Fields {
  return changes.reduce((result: Fields, change, index) => {
    try {
      return applyChange(result, change);
    } catch (error) {
      throw Error('edit[' + index + ']: ' + (error instanceof Error ? error.message : String(error)));
    }
  }, program);
}
