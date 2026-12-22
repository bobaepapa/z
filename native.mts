import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const parameters = 'ptr %data, i64 %length, i16 %acc, i16 %byte';

function emitNode(block: string, key: string, instruction: unknown[], types: Map<string, string>) {
  const [op, a, b, c] = instruction;
  const id = block + '.' + key;
  const result = types.get(id) === 'bool' ? 'i1' : 'i16';
  const lines = [`define internal ${result} @z.${id}(${parameters}) {`, 'entry:'];
  function operand(name: unknown, label: string) {
    const target = block + '.' + name;
    if (!types.has(target)) return '%' + name;
    const type = types.get(target) === 'bool' ? 'i1' : 'i16';
    lines.push(`  %${label} = call ${type} @z.${target}(${parameters})`);
    return '%' + label;
  }
  switch (op) {
    case 'u16':
      lines.push(`  ret i16 ${a}`);
      break;
    case 'xor':
      lines.push(`  %v = xor i16 ${operand(a, 'left')}, ${operand(b, 'right')}`, '  ret i16 %v');
      break;
    case 'shr':
      lines.push(`  %v = lshr i16 ${operand(a, 'value')}, ${b}`, '  ret i16 %v');
      break;
    case 'lsb':
      lines.push(`  %v = trunc i16 ${operand(a, 'value')} to i1`, '  ret i1 %v');
      break;
    case 'select':
      lines.push(`  br i1 ${operand(a, 'condition')}, label %yes, label %no`, 'yes:');
      lines.push(`  ret i16 ${operand(b, 'thenValue')}`, 'no:');
      lines.push(`  ret i16 ${operand(c, 'elseValue')}`);
      break;
    case 'fold':
    case 'repeat': {
      const seed = operand(b, 'seed');
      const limit = op === 'fold' ? '%length' : a;
      lines.push('  br label %loop', 'loop:',
        '  %i = phi i64 [ 0, %entry ], [ %next, %body ]',
        `  %state = phi i16 [ ${seed}, %entry ], [ %updated, %body ]`,
        `  %done = icmp eq i64 %i, ${limit}`,
        '  br i1 %done, label %exit, label %body', 'body:');
      if (op === 'fold') {
        lines.push('  %address = getelementptr i8, ptr %data, i64 %i',
          '  %raw = load i8, ptr %address', '  %element = zext i8 %raw to i16');
      }
      const byte = op === 'fold' ? '%element' : '0';
      lines.push(`  %updated = call i16 @z.${c}.result(ptr %data, i64 %length, i16 %state, i16 ${byte})`,
        '  %next = add i64 %i, 1', '  br label %loop', 'exit:', '  ret i16 %state');
      break;
    }
    default: throw Error('Unsupported operation at ' + id);
  }
  return lines.join('\n') + '\n}';
}

export function build(sources: string[], output: string, program: Record<string, unknown>, types: Map<string, string>, driverSource?: string) {
  const target = join(realpathSync(dirname(resolve(output))), basename(output));
  const existing = statSync(target, { bigint: true, throwIfNoEntry: false });
  const overwritesSource = existing && sources.some(source => {
    const input = statSync(source, { bigint: true });
    return existing.dev === input.dev && existing.ino === input.ino;
  });
  if (!output || output.endsWith('/') || overwritesSource) {
    throw Error('Expected a separate output file');
  }
  const functions = [];
  for (const [block, nodes] of Object.entries(program)) {
    for (const [key, instruction] of Object.entries(nodes as Record<string, unknown[]>)) {
      functions.push(emitNode(block, key, instruction, types));
    }
  }
  functions.push(`define i32 @z_run(ptr %data, i64 %length) {
  %result = call i16 @z.main.result(ptr %data, i64 %length, i16 0, i16 0)
  %value = zext i16 %result to i32
  ret i32 %value
}`);
  const dir = mkdtempSync(join(dirname(target), '.zera-build-'));
  try {
    const ir = join(dir, 'program.ll');
    const binary = join(dir, 'program');
    const root = dirname(fileURLToPath(import.meta.url));
    const driver = driverSource ? join(dir, 'driver.c') : join(root, 'native.c');
    if (driverSource) writeFileSync(driver, driverSource);
    const host = spawnSync('clang', ['-S', '-emit-llvm', '-x', 'c', '/dev/null', '-o', '-'], { encoding: 'utf8' });
    if (host.error) throw host.error;
    if (host.status !== 0) throw Error(host.stderr);
    const header = host.stdout.split('\n').filter(line => line.startsWith('target '));
    writeFileSync(ir, header.join('\n') + '\n\n' + functions.join('\n\n') + '\n');
    const result = spawnSync('clang', ['-O2', '-Wall', '-Wextra', '-I', root, ir, driver, '-o', binary], { encoding: 'utf8' });
    if (result.error) throw result.error;
    if (result.status !== 0) throw Error(result.stderr || 'clang failed');
    if (result.stderr) process.stderr.write(result.stderr);
    renameSync(binary, target);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
