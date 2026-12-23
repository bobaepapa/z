type Entry = { meaning: string; type?: string; form?: string; example?: unknown };
type Operator = Entry & { obvious?: true };
type Entries<T> = Map<string, T>;

// The compiler rejects a name that is missing from the vocabulary tables.
function table<T extends Entry>(entries: Record<string, T>): Entries<T> {
  return new Map(Object.entries(entries));
}

export const events = table({
  gap: { meaning: 'the log lost records; the line names no channel' },
  poll: { meaning: 'POLL line for one slot; it has no time' },
  broken: { meaning: 'line that starts with watch but cannot be read as another event; values that could not be read are 0 or null. A watch: dropped= line without a valid number is ignored instead' },
  silence: { meaning: 'RX line with len=0 and (무응답): the slot did not respond' },
  tx: { meaning: 'request frame sent, even if invalid' },
  rx: { meaning: 'response frame received, even if invalid' },
  frame: { meaning: 'tx or rx' },
});

export const eventValues = table<Entry & { type: 'bool' | 'u64' | 'text' }>({
  length: { type: 'u64', meaning: 'frame length in bytes from len=, CRC included; 0 if the line has none' },
  slot: { type: 'u64', meaning: 'slot number; 0 if the line has none' },
  time: { type: 'u64', meaning: 'ms since boot; 0 if the line has no time' },
  lost: { type: 'u64', meaning: 'number of records lost in a gap; 0 in other events' },
  invalid: { type: 'bool', meaning: 'true in tx or rx if length is outside 4 to 256 or the frame bytes do not match it; false in other events' },
  crcOk: { type: 'bool', meaning: 'true in tx or rx if the checksum graph returns 0 for the whole frame; false if invalid and in other events' },
  channel: { type: 'text', meaning: 'channel digits as text; null if the line has none; usable only as a table key' },
  bN: { type: 'u64', meaning: 'frame byte N, b0 to b255; 0 past the last byte read' },
});

export const actions = table({
  stop: { meaning: 'end the event; the default without then' },
  continue: { meaning: 'go on to later rules' },
  reset: { meaning: "end the event and set the channel's state to 0, or every channel's if the line has no channel" },
  diagnose: { meaning: 'end the event and write line, channel, slot and direction to stderr as a CRC error' },
});

export const operators = table<Operator>({
  add: { obvious: true, type: 'u64', form: '["add", u64, u64]', meaning: 'u64 addition; a result past 2^64-1 wraps to a small value' },
  sub: { type: 'u64', form: '["sub", u64, u64]', meaning: 'u64 subtraction; a result below 0 wraps to a large value' },
  mul: { obvious: true, type: 'u64', form: '["mul", u64, u64]', meaning: 'u64 multiplication; a result past 2^64-1 wraps' },
  max: { obvious: true, type: 'u64', form: '["max", u64, u64]', meaning: 'the larger value' },
  band: { type: 'u64', form: '["band", u64, u64]', meaning: 'bitwise AND' },
  eq: { obvious: true, type: 'bool', form: '["eq", u64, u64]', meaning: 'true if both values are equal' },
  ge: { obvious: true, type: 'bool', form: '["ge", u64, u64]', meaning: 'true if the first value is greater than or equal to the second; for "less than", negate it with not' },
  and: { obvious: true, type: 'bool', form: '["and", bool, bool, ...]', meaning: 'true if every value is true; takes two or more' },
  or: { obvious: true, type: 'bool', form: '["or", bool, bool, ...]', meaning: 'true if any value is true; takes two or more' },
  not: { obvious: true, type: 'bool', form: '["not", bool]', meaning: 'true if the value is false' },
});

export const reportOperators = table<Operator>({
  ratio: { form: '["ratio", u64, u64]', meaning: 'in a report: the first value divided by the second, with decimals; null if the second is 0' },
  when: { form: '["when", u64, u64]', meaning: 'in a report: the second value; null if the first is 0' },
  rows: { form: '["rows", TABLE, {FIELD: value, ...}]', meaning: 'in a report: an array with one object per table row' },
});

export const instructions = table<Operator>({
  u16: { obvious: true, type: 'u16', form: '["u16", INTEGER]', meaning: 'constant from 0 to 65535' },
  xor: { obvious: true, type: 'u16', form: '["xor", u16, u16]', meaning: 'bitwise XOR' },
  shr: { type: 'u16', form: '["shr", u16, INTEGER]', meaning: 'shift right by a constant 0 to 15 bits, filling with 0' },
  lsb: { type: 'bool', form: '["lsb", u16]', meaning: 'true if the lowest bit is 1' },
  select: { type: 'u16', form: '["select", bool, u16, u16]', meaning: 'the second operand if the first is true, otherwise the third' },
  fold: { type: 'u16', form: '["fold", bytes, u16, BLOCK]', meaning: 'run a body block once per input byte; acc starts as the second operand and then takes each result of the body; the last acc is the value' },
  repeat: { type: 'u16', form: '["repeat", INTEGER, u16, BLOCK]', meaning: 'run a body block a constant 0 to 65535 times; acc starts as the second operand and then takes each result of the body; the last acc is the value' },
});

export const graphValues = table<Entry & { type: 'bytes' | 'u16'; blocks: string[] }>({
  input: { type: 'bytes', blocks: ['main'], meaning: 'the bytes given to the program; readable only in main' },
  acc: { type: 'u16', blocks: ['fold', 'repeat'], meaning: 'value carried between iterations; readable only in the body of fold or repeat' },
  byte: { type: 'u16', blocks: ['fold'], meaning: 'input byte of this iteration; readable only in the body of fold' },
});

// A program may name its own part "bN", so only b0 to b255 refer to the frame.
export function eventValue(name: unknown): string | undefined {
  if (typeof name !== 'string' || name === 'bN') return undefined;
  const key = /^b(0|[1-9]\d*)$/.test(name) && Number(name.slice(1)) < 256 ? 'bN' : name;
  return eventValues.has(key) ? key : undefined;
}

const streamParts = table({
  stream: { form: '"watch"', meaning: 'marks a stream program, which reads a watch log one line at a time as events and prints one JSON report at the end; a program without it is a graph program' },
  checksum: { form: '"FILE.zr"', meaning: 'graph program in the same directory that decides crcOk' },
  state: {
    form: '["NAME", ...]', example: [['add', 'state.lastSlot'], ['add', 'rules.request.set.state.lastSlot', 'slot']],
    meaning: 'list of u64 values kept per channel, 0 at the start; lines without a channel share one set. Read and assign one as state.NAME. Add one with ["add", "state.NAME"]. The report cannot read state. The list cannot be empty',
  },
  totals: {
    form: '["NAME", ...]',
    example: [['add', 'totals.lastPolled'], ['add', 'rules.poll.set.lastPolled', 'slot'], ['add', 'report.lastPolled', 'lastPolled']],
    meaning: 'list of u64 values kept for the whole log, 0 at the start; read and assign one as NAME, without a prefix. Add one with ["add", "totals.NAME"], assign it in a rule and print it with a report field. A total that nothing reads gives a compiler warning in build. The list cannot be empty',
  },
  tables: {
    form: '{"NAME": {"keys": {"COLUMN": "u64" or "text", ...}, "values": ["COLUMN", ...], "limit": ROWS}, ...}',
    example: [
      ['add', 'tables.functions', { keys: { code: 'u64' }, values: ['requests'], limit: 256 }],
      ['add', 'rules.request.set.functions', { key: ['b1'], set: { requests: ['add', 'functions.requests', 1] } }],
      ['add', 'report.byFunction', ['rows', 'functions', { code: 'functions.code', requests: 'functions.requests' }]],
    ],
    meaning: 'optional; u64 values kept per key for the whole log. A rule updates one row with "NAME": {"key": [one value per key column], "set": {"COLUMN": u64, ...}} in its set, which creates the row with 0 values if it is new. TABLE.COLUMN reads the selected row, only inside that inner set and in the fields of rows. reset does not clear tables. Rows print sorted by key',
  },
  nodes: {
    form: '{"NAME": expression, ...}',
    example: [['add', 'nodes.idle', ['not', 'paired']], ['set', 'rules.silence.when', 'idle']],
    meaning: 'named expressions of type u64 or bool; read one as NAME, without a prefix, in rules and other nodes. Order does not matter. Cycles and nodes that nothing uses are rejected, so add a node and its first use in one edit. There must be at least one node',
  },
  rules: {
    form: '{"NAME": {"on": event, "when": bool, "set": {TARGET: u64, ...}, "then": action}, ...}',
    example: [['add', 'rules.ignoreBroadcast', { on: 'tx', when: ['eq', 'b0', 0], set: {} }, 'request']],
    meaning: 'checked from top to bottom for each event. The first rule whose on and when match runs and ends the event, unless its then is continue. Order matters: a new rule goes last unless you name the rule to insert it before. context shows the rules before and after one. There must be at least one rule',
  },
  report: {
    form: '{"FIELD": value, ...}', example: [['add', 'report.discarded', ['add', 'malformed', 'dropped']]],
    meaning: 'JSON object printed at the end of the log. A value is a u64 expression over totals and numbers, or ratio, when or rows, which cannot be nested in an expression. It cannot read nodes, state or event values. There must be at least one field',
  },
});

const ruleFields = table({
  on: { form: '"EVENT"', meaning: 'event kind the rule handles: ' + [...events.keys()].join(', ') },
  when: { form: 'bool expression', meaning: 'condition of the rule; true to match every event of its kind' },
  set: { form: '{"TOTAL": u64, "state.NAME": u64, "TABLE": {"key": [...], "set": {...}}}', meaning: 'values to change; {} for none. Every expression reads the values from the start of the event, even after a continue rule, so the last assignment to a name in an event wins' },
  then: { form: '"ACTION"', meaning: 'optional; what happens after set: ' + [...actions.keys()].join(', ') },
});

const tableFields = table({
  keys: { form: '{"COLUMN": "u64" or "text", ...}', meaning: 'key columns in sort order; the only value a text column takes is channel' },
  values: { form: '["COLUMN", ...]', meaning: 'u64 columns, 0 in a new row; add one with ["add", "tables.TABLE.values.COLUMN"]' },
  limit: { form: 'INTEGER', meaning: 'maximum number of rows, 1 to 65535; one more row stops the program with exit code 2 and no report' },
  key: { form: '[value, ...]', meaning: 'in a table update of a rule: one value per key column, in order; cannot read tables' },
});

const graphParts = table({
  block: {
    form: '{"NODE": instruction, ..., "result": instruction}',
    example: [
      ['add', 'flip', { mask: ['u16', 1], result: ['xor', 'acc', 'mask'] }],
      ['add', 'main.crc', ['fold', 'input', 'seed', 'update']],
      ['set', 'main.result', ['repeat', 1, 'crc', 'flip']],
    ],
    meaning: 'a graph program is an object of named blocks. main is the program; every other block is the body of exactly one fold or repeat. A block returns its result node, which must be u16',
  },
  node: {
    form: '["INSTRUCTION", operand, ...]', example: [['add', 'main.zero', ['u16', 0]], ['set', 'main.result', ['fold', 'input', 'zero', 'update']], ['remove', 'main.seed']],
    meaning: 'one instruction, with the ID BLOCK.NODE. An operand is the name of a node in the same block or a built-in value; a constant operand needs its own u16 node. Order does not matter. Cycles and unused nodes are rejected',
  },
});

const writing = table({
  expression: {
    form: 'INTEGER, true, false, "NAME" or ["OPERATOR", expression, ...]', example: ['and', ['ge', 'slot', 2], ['not', ['eq', 'state.pending', 0]]],
    meaning: 'used in nodes, rules and reports of a stream program. Integers are u64, from 0 to 2^53-1; true and false are bool. NAME is an event value, a total, a node or state.NAME. Operands must have the listed type, and u64 and bool do not convert. Every expression reads the values from the start of the event',
  },
  id: {
    example: ['nodes.paired', 'rules.request.when', 'rules.request.set.state.pending', 'totals.requests', 'report.requests', 'step.poly'],
    meaning: 'keys on the path to a part, joined by dots: SECTION, SECTION.NAME or deeper, and BLOCK or BLOCK.NODE in a graph program. A part inside an expression has no ID. A new name uses letters, digits and _ and does not start with a digit. A total, node or table cannot have the name of an event value, b with digits or the name of another total, node or table, and a table cannot be named state. A state value can, because it is always written state.NAME. FILE:ID in the output of context is a part of another file; to change it, pass that file and the ID',
  },
  changes: {
    form: '[change, ...]',
    example: [
      ['remove', 'rules.poll'],
      ['add', 'rules.poll', { on: 'poll', when: true, set: { 'state.pending': 0 } }, 'gap'],
    ],
    meaning: 'JSON list for zera edit, applied in order and checked once at the end, so parts that need each other go in one list. If anything fails, the file is unchanged. To move a part, remove it and add it again before a sibling, as in the example. There is no rename',
  },
});

const changes = table({
  set: { form: '["set", ID, value]', meaning: 'replace a part that exists' },
  add: { form: '["add", ID, value], ["add", ID, value, SIBLING] or, for a name in state, totals or the values of a table, ["add", ID]', meaning: 'create a part that does not exist, last in its section or before SIBLING, which is a name and not an ID, such as "request"' },
  remove: { form: '["remove", ID]', meaning: 'delete a part; nothing may still use it at the end of the edit' },
});

export const commands = table<Entry & { form: string }>({
  build: { form: 'build file -o output', meaning: 'compile to a native binary; it takes the hex or log argument of run' },
  run: { form: 'run file hex', meaning: 'run a graph program on bytes written in hex and print its u16 result; for a stream program, give a log path instead of hex to print the report' },
  analyze: { form: 'analyze file log', meaning: 'print the report of the built-in TypeScript analyzer, with a graph program as the checksum; to test a stream program, use run' },
  check: { form: 'check file', meaning: 'check the whole program; prints nothing if it is valid. set and edit do this before saving' },
  get: { form: 'get file [id]', meaning: 'list the names in each section in order, or print one part or a whole section' },
  find: { form: 'find file word...', example: 'zera find program.zr rx malformed', meaning: 'print the parts that match every word, as get prints them. If you do not know an ID, start here, then look at the ID with context. A word matches the name of a section or block, text inside the name of a part in any case, the exact name of a part it reads or changes, a column of a table, a field of rows, or a built-in name it uses, such as rx, b1, reset or add. A word with a dot, such as rules.crc, is looked up in the whole ID. If more than 20 parts match, only their IDs are printed; add a word to narrow them' },
  context: { form: 'context file id', meaning: 'print one part with what it uses, what uses it, which rules run before and after it and what its built-in names mean' },
  set: { form: 'set file id value', example: `zera set program.zr nodes.exception '["ge","b1",128]'`, meaning: 'replace one part; the value is JSON, so quote it for the shell, and a name is \'"NAME"\'. Prints nothing if it succeeds' },
  edit: { form: 'edit file changes|-', example: `zera edit program.zr '[["add","state.lastSlot"],["add","rules.request.set.state.lastSlot","slot"]]'`, meaning: 'apply a JSON list of changes, or read it from stdin with -. Prints nothing if it succeeds' },
  help: { form: 'help [name...]', meaning: 'list every name, or explain one or more; the name of a kind, such as "rule field", explains everything in it' },
});

const contextFields = table({
  uses: { meaning: 'definitions of the parts it refers to directly' },
  indirect: { meaning: 'definitions reached through the nodes in uses and the conditions in before' },
  setBy: { meaning: 'on a state value that is read: the other rule parts that change it' },
  before: { meaning: 'rules that check the same event earlier, in order; one without continue ends the event if it matches' },
  after: { meaning: 'rules that check the same event later' },
  usedBy: { meaning: 'IDs of the parts that read or change it directly' },
  affects: { meaning: 'IDs of rule parts, report fields and main.result reached from usedBy through nodes, totals and table values, across files; it stops at state and at the when of a rule or the key of a table update' },
  terms: { meaning: 'meaning of the built-in names in the output' },
  unread: { meaning: 'files that could not be read or checked and directories that could not be listed (. is the directory of the queried file), so parts that use this one may be missing' },
});

const groups: Record<string, Entries<Entry>> = {
  command: commands, writing, change: changes,
  'stream program': streamParts, 'rule field': ruleFields, 'table field': tableFields,
  event: events, 'event value': eventValues, action: actions, operator: operators, 'report operator': reportOperators,
  'graph program': graphParts, instruction: instructions, 'graph value': graphValues,
  'context field': contextFields,
};

export function help(...names: string[]) {
  if (!names.length) {
    return {
      usage: Object.fromEntries([...commands].map(([key, { form }]) => [key, 'zera ' + form])),
      errors: 'a failed command prints {"error": reason} to stderr; an error while a stream program runs is plain text. Both exit with code 2',
      names: Object.fromEntries(Object.entries(groups).map(([group, entries]) => [group, [...entries.keys()]])),
    };
  }
  const unknown: string[] = [];
  const explained = names.map(name => {
    if (Object.hasOwn(groups, name)) {
      return { kind: name, names: Object.fromEntries([...groups[name]].map(([key, entry]) => [key, describe(entry)])) };
    }
    const key = eventValue(name) ?? name;
    const meanings = Object.entries(groups).flatMap(([kind, entries]) => {
      const entry = entries.get(key);
      return entry ? [{ kind, ...describe(entry) }] : [];
    });
    if (!meanings.length) unknown.push(name);
    return { name: key, meanings };
  });
  if (unknown.length) throw Error('Unknown name: ' + unknown.join(', ') + '. zera help lists every name');
  return names.length === 1 ? explained[0] : explained;
}

function describe({ meaning, type, form, example }: Entry) {
  return { type, form, meaning, example };
}
