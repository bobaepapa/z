import {
  closeSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { setTimeout } from 'node:timers/promises';
import { text } from 'node:stream/consumers';
import { context, type Linked, type Part } from './context.mts';
import { applyChanges, findPart, isStream, object, setPart } from './edit.mts';
import { find } from './find.mts';
import { commands, graphValues, help, instructions } from './help.mts';
import { streamDriver } from './stream.mts';

type Kind = 'bytes' | 'u16' | 'bool';
type Block = Record<string, unknown>;
type Value = number | boolean | Buffer;
type Frame = { input?: Buffer; acc?: number; byte?: number; values: Map<string, Value> };
type Types = { types: Map<string, Kind>; nodeTypes?: Map<string, string> };
type Expression = { type: Kind; evaluate: (frame: Frame) => Value };

function fail(id: string, reason: string): never {
  throw Error(id + ': ' + reason);
}

function compile(program: Block) {
  const blocks = new Map<string, 'main' | 'fold' | 'repeat'>();
  const types = new Map<string, Kind>();

  function block(name: string, mode: 'main' | 'fold' | 'repeat'): Expression {
    const value = program[name];
    if (!Object.hasOwn(program, name) || !object(value)) fail(name, 'expected block');
    const nodes: Block = value;
    if (blocks.has(name)) fail(name, 'recursive or shared loop body');
    blocks.set(name, mode);
    const expressions = new Map<string, Expression>();
    const visiting = new Set<string>();
    for (const [key, { type, blocks: modes }] of graphValues) {
      if (modes.includes(mode)) expressions.set(key, { type, evaluate: frame => frame[key as 'input' | 'acc' | 'byte']! });
    }
    for (const key of Object.keys(nodes)) {
      if (!/^[a-zA-Z_]\w*$/.test(key) || expressions.has(key)) fail(name + '.' + key, 'invalid node ID');
    }

    function resolve(key: string): Expression {
      const known = expressions.get(key);
      if (known) return known;
      const id = name + '.' + key;
      if (visiting.has(key)) fail(id, 'cycle');
      visiting.add(key);
      const node = nodes[key];
      if (!Array.isArray(node)) fail(id, 'expected instruction');
      const [op, a, b, c] = node;
      const argumentCount = node.length - 1;
      function arity(count: number) {
        if (argumentCount !== count) fail(id, 'expected ' + count + ' arguments');
      }
      function integer(value: unknown, max: number): number {
        if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max) {
          fail(id, 'expected integer 0..' + max);
        }
        return value;
      }
      function ref(value: unknown, expected: Kind) {
        if (typeof value !== 'string' || (!expressions.has(value) && !Object.hasOwn(nodes, value))) {
          fail(id, 'unknown reference ' + String(value));
        }
        const expr = resolve(value);
        if (expr.type !== expected) fail(id, value + ' must be ' + expected);
        return expr.evaluate;
      }
      let type: Kind = 'u16';
      let evaluate: Expression['evaluate'];
      switch (instructions.has(op) ? op : undefined) {
        case 'u16': {
          arity(1);
          const value = integer(a, 65535);
          evaluate = () => value;
          break;
        }
        case 'xor': {
          arity(2);
          const left = ref(a, 'u16');
          const right = ref(b, 'u16');
          evaluate = frame => Number(left(frame)) ^ Number(right(frame));
          break;
        }
        case 'shr': {
          arity(2);
          const value = ref(a, 'u16');
          const shift = integer(b, 15);
          evaluate = frame => Number(value(frame)) >>> shift;
          break;
        }
        case 'lsb': {
          arity(1);
          const value = ref(a, 'u16');
          type = 'bool';
          evaluate = frame => (Number(value(frame)) & 1) === 1;
          break;
        }
        case 'select': {
          arity(3);
          const condition = ref(a, 'bool');
          const yes = ref(b, 'u16');
          const no = ref(c, 'u16');
          evaluate = frame => condition(frame) ? yes(frame) : no(frame);
          break;
        }
        case 'fold':
        case 'repeat': {
          arity(3);
          const bytes = op === 'fold' ? ref(a, 'bytes') : undefined;
          const count = bytes ? 0 : integer(a, 65535);
          const seed = ref(b, 'u16');
          if (typeof c !== 'string' || !/^[a-zA-Z_]\w*$/.test(c)) fail(id, 'expected body ID');
          const body = block(c, op);
          evaluate = frame => {
            let acc = Number(seed(frame));
            const data = bytes?.(frame) as Buffer | undefined;
            const length = data?.length ?? count;
            for (let i = 0; i < length; i++) {
              acc = Number(body.evaluate({ acc, byte: data?.[i], values: new Map() }));
            }
            return acc;
          };
          break;
        }
        default: fail(id, 'unknown operation');
      }
      visiting.delete(key);
      types.set(id, type);
      // Without the cache, nodes shared by several parents are reevaluated exponentially often.
      const expression = {
        type,
        evaluate(frame: Frame) {
          let value = frame.values.get(key);
          if (value === undefined) {
            value = evaluate(frame);
            frame.values.set(key, value);
          }
          return value;
        },
      };
      expressions.set(key, expression);
      return expression;
    }

    const result = resolve('result');
    if (result.type !== 'u16') fail(name + '.result', 'expected u16');
    for (const key of Object.keys(nodes)) {
      if (!expressions.has(key)) fail(name + '.' + key, 'unused node');
    }
    return result;
  }

  const main = block('main', 'main');
  for (const name of Object.keys(program)) {
    if (!blocks.has(name)) fail(name, 'unused block');
  }
  return { main, types };
}

function prepare(path: string, program: Block) {
  if (!Object.hasOwn(program, 'stream')) return { program, ...compile(program) };
  const { checksum } = program;
  if (typeof checksum !== 'string' || !/^[\w-]+\.zr$/.test(checksum)) throw Error('Expected sibling checksum graph');
  const source = join(dirname(realpathSync(path)), checksum);
  const graph = readProgram(source);
  return { program: graph, ...compile(graph), ...streamDriver(program), source };
}

async function cli(args: string[]) {
  const arity = new Map([
    ['check', [2]], ['run', [3]], ['get', [2, 3]], ['context', [3]], ['set', [4]], ['edit', [3]], ['analyze', [3]], ['build', [4]],
  ]);
  const [command, path, arg, replacement] = args;
  if (command === 'help') {
    console.log(JSON.stringify(help(...args.slice(1))));
    return;
  }
  const complete = command === 'find' ? args.length > 2 : arity.get(command)?.includes(args.length);
  if (!path || !complete || (command === 'build' && arg !== '-o')) {
    throw Error('Usage: zera ' + [...commands.values()].map(({ form }) => form).join(' | '));
  }
  if (command === 'build' || command === 'run') {
    const plan = prepare(path, readProgram(path));
    if (command === 'run' && !('driver' in plan)) {
      if (!/^(?:[0-9a-f]{2})*$/i.test(arg)) throw Error('Expected hexadecimal byte pairs');
      const result = plan.main.evaluate({ input: Buffer.from(arg, 'hex'), values: new Map() });
      console.log('0x' + Number(result).toString(16).toUpperCase().padStart(4, '0'));
      return;
    }
    const { build } = await import('./native.mts');
    const driver = 'driver' in plan ? plan.driver : undefined;
    if (command === 'build') {
      const sources = 'source' in plan ? [path, plan.source] : [path];
      build(sources, replacement, plan.program, plan.types, driver);
      return;
    }
    const dir = mkdtempSync(join(tmpdir(), 'zera-run-'));
    try {
      const binary = join(dir, 'stream');
      build([path], binary, plan.program, plan.types, driver);
      const result = spawnSync(binary, [arg], { stdio: 'inherit' });
      if (result.error) throw result.error;
      process.exitCode = result.status ?? 2;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    return;
  }
  if (command === 'analyze') {
    const { analyze } = await import('./analyze.mts');
    const graph = readProgram(path);
    if (isStream(graph)) throw Error('analyze takes a checksum graph. For a stream program, use: zera run file log');
    const { main } = compile(graph);
    const report = await analyze(arg, input => main.evaluate({ input, values: new Map() }) === 0);
    console.log(JSON.stringify(report));
    return;
  }
  if (command === 'set') {
    const value = parseJson(replacement, arg);
    await save(path, program => setPart(program, arg, value));
    return;
  }
  if (command === 'edit') {
    const changes = parseJson(arg === '-' ? await text(process.stdin) : arg, 'edit');
    if (!Array.isArray(changes) || !changes.length) throw Error('edit: Expected nonempty array of changes');
    await save(path, program => applyChanges(program, changes));
    return;
  }
  const program = readProgram(path);
  if (command === 'get') console.log(JSON.stringify(describe(path, program, arg)));
  else if (command === 'find') {
    const plan = prepare(path, program);
    console.log(JSON.stringify(find(program, args.slice(2), id => describePart(program, plan, id))));
  } else if (command === 'context') console.log(JSON.stringify(explain(path, program, arg)));
  else prepare(path, program);
}

function parseJson(source: string, name: string): unknown {
  try {
    return JSON.parse(source);
  } catch (error) {
    throw Error(name + ': Invalid JSON: ' + (error as Error).message);
  }
}

async function acquire(lock: string, mode: number): Promise<number> {
  const deadline = performance.now() + 10_000;
  while (true) {
    try {
      return openSync(lock, 'wx', mode);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      if (performance.now() >= deadline) {
        throw Error('Waited 10 seconds for ' + lock + '. If no other zera command is saving, delete that file and try again');
      }
    }
    await setTimeout(50);
  }
}

async function save(path: string, change: (program: Block) => Block) {
  const target = realpathSync(path);
  const lock = target + '.lock';
  const fd = await acquire(lock, statSync(target).mode);
  try {
    const program = change(readProgram(target));
    prepare(target, program);
    writeFileSync(fd, format(program));
    renameSync(lock, target);
  } catch (error) {
    unlinkSync(lock);
    throw error;
  } finally {
    closeSync(fd);
  }
}

function readProgram(path: string) {
  const program: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!object(program)) throw Error('Expected program object');
  return program;
}

function inline(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(inline).join(', ') + ']';
  if (!object(value)) return JSON.stringify(value);
  return '{' + Object.entries(value).map(([key, item]) => JSON.stringify(key) + ': ' + inline(item)).join(', ') + '}';
}

function format(program: Block) {
  const sections = Object.entries(program).map(([name, value]) => {
    let text = inline(value);
    if (object(value)) {
      const lines = Object.entries(value).map(([key, item]) => '    ' + JSON.stringify(key) + ': ' + inline(item));
      if (lines.length) text = '{\n' + lines.join(',\n') + '\n  }';
    }
    return '  ' + JSON.stringify(name) + ': ' + text;
  });
  return '{\n' + sections.join(',\n') + '\n}\n';
}

function describe(path: string, program: Block, id?: string) {
  if (id === undefined) {
    prepare(path, program);
    return Object.fromEntries(Object.entries(program).map(([name, value]) => [name, object(value) ? Object.keys(value) : value]));
  }
  const part = findPart(program, id);
  return describePart(program, prepare(path, program), id, part);
}

function explain(path: string, program: Block, id: string) {
  const part = findPart(program, id);
  const plan = prepare(path, program);
  const { files, unread } = 'source' in plan
    ? { files: [{ file: String(program.checksum), program: plan.program }], unread: [] } : streamsUsing(path);
  function describe(target: string, linked?: Linked): Part {
    if (linked) return describePart(linked.program, { types: plan.types }, target);
    return describePart(program, plan, target, target === id ? part : undefined);
  }
  return { ...context(program, id, describe, files), ...(unread.length ? { unread } : {}) };
}

function streamsUsing(path: string) {
  // Only the native realpath gives one spelling to names that differ in case on a case-insensitive file system.
  const target = realpathSync.native(path);
  const base = realpathSync.native(dirname(path));
  const files: Linked[] = [];
  const unread: string[] = [];
  const seen = new Set<string>();
  for (const dir of new Set([base, dirname(target)])) {
    let names: string[];
    try {
      names = readdirSync(dir).filter(name => name.endsWith('.zr')).sort();
    } catch {
      unread.push(relative(base, dir) || '.');
      continue;
    }
    for (const name of names) {
      const source = join(dir, name);
      const file = relative(base, source);
      try {
        const real = realpathSync.native(source);
        if (seen.has(real)) continue;
        seen.add(real);
        const program = readProgram(source);
        const plan = prepare(source, program);
        if ('source' in plan && realpathSync.native(plan.source) === target) files.push({ file, program });
      } catch {
        unread.push(file);
      }
    }
  }
  return { files, unread };
}

function describePart(program: Block, plan: Types, id: string, part = findPart(program, id)): Part {
  if (part.list) return { id };
  const type = !plan.nodeTypes ? plan.types.get(id)
    : id.startsWith('nodes.') ? plan.nodeTypes.get(id.slice('nodes.'.length)) : undefined;
  return type ? { id, type, instruction: part.value } : { id, value: part.value };
}

try {
  await cli(process.argv.slice(2));
} catch (error) {
  console.error(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
  process.exitCode = 2;
}
