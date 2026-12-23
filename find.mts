import { builtInNames, programEdges, sameEvent, type Part } from './context.mts';
import { childNames, findPart, isStream, parse } from './edit.mts';

type Fields = Record<string, unknown>;

const maximum = 20;

function partIds(program: Fields): string[] {
  const sections = Object.keys(program).filter(section => !isStream(program) || section !== 'stream');
  return sections.flatMap(section => {
    const names = childNames(program, section);
    return names.length ? names.map(name => section + '.' + name) : [section];
  });
}

function spellings(program: Fields, id: string): string[] {
  const path = parse(program, id);
  const names = [id, path.at(-1)!];
  if (!isStream(program)) names.push(path[0]);
  // tables.TABLE.keys.COLUMN is written TABLE.COLUMN in a program.
  else if (path[0] === 'tables' && path.length === 4) names.push(path[1] + '.' + path[3]);
  return names;
}

function matcher(program: Fields, id: string, targets: string[]): (word: string) => boolean {
  const [section, name = ''] = parse(program, id);
  const { value } = findPart(program, id);
  const exact = new Set([section, ...targets.flatMap(target => spellings(program, target))]);
  builtInNames(program, id, value, (key, _, written) => exact.add(key).add(written));
  let event = '';
  if (isStream(program)) {
    const lists = section === 'tables' ? [id + '.keys', id + '.values'] : section === 'report' ? [id] : [];
    for (const list of lists) for (const key of childNames(program, list)) exact.add(key);
    if (section === 'rules') {
      const { on, then } = value as { on: string; then?: string };
      event = on;
      if (then === undefined) exact.add('stop');
    }
  }
  return word => exact.has(word) || sameEvent(event, word) ||
    (word.includes('.') ? id : name).toLowerCase().includes(word.toLowerCase());
}

// Requires a program that has passed every check.
export function find(program: Fields, args: string[], describe: (id: string) => Part) {
  const words = args.flatMap(arg => arg.split(/\s+/)).filter(word => word);
  if (!words.length) throw Error('find: Expected at least one word');
  const targets = new Map<string, string[]>(partIds(program).map(id => [id, []]));
  for (const [from, to] of programEdges(program)) targets.get(parse(program, from).slice(0, 2).join('.'))!.push(to);
  const ids = [...targets].filter(([id, used]) => words.every(matcher(program, id, used))).map(([id]) => id);
  if (ids.length > maximum) return { count: ids.length, ids, hint: 'Add another word to narrow the search.' };
  return { count: ids.length, parts: ids.map(describe) };
}
