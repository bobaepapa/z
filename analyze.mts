import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

type Request = { time: number; slot: number; unit: number; fn: number; bytes: number };

function validCrc(frame: Buffer) {
  let crc = 0xffff;
  for (const byte of frame) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xa001 : 0);
    }
  }
  return crc === 0;
}

export async function analyze(path: string, checkCrc: (frame: Buffer) => boolean) {
  const pending = new Map<string, Request>();
  const counts = {
    requests: 0, responses: 0, exceptions: 0, timeouts: 0,
    crcErrors: 0, malformed: 0, unmatched: 0, dropped: 0, unsupported: 0,
  };
  let total = 0;
  let maximum = 0;
  let lineNumber = 0;
  const lines = createInterface({ input: createReadStream(path), crlfDelay: Infinity });
  for await (const line of lines) {
    lineNumber++;
    const drop = /^watch: dropped=(\d+)\b/.exec(line);
    if (drop) {
      counts.dropped += Number(drop[1]);
      pending.clear();
      continue;
    }
    const poll = /^watch (CH\d+)\/slot\d+ POLL /.exec(line);
    if (poll) {
      pending.delete(poll[1]);
      continue;
    }
    if (!line.startsWith('watch ')) continue;
    const record = /^watch (\d+)ms (CH\d+)\/slot(\d+) (TX|RX) len=(\d+)[ \t\v\f\u00a0]+(.*)$/s.exec(line);
    if (!record) {
      const channel = /^watch (?:\d+ms )?(CH\d+)\b/.exec(line);
      if (channel) pending.delete(channel[1]);
      else pending.clear();
      counts.malformed++;
      continue;
    }
    const [, stamp, channel, slotText, direction, length, data] = record;
    const slot = Number(slotText);
    const time = Number(stamp);
    if (direction === 'TX') pending.delete(channel);
    const request = pending.get(channel);
    const paired = request && request.slot === slot && time >= request.time;
    if (direction === 'RX' && Number(length) === 0 && data === '(무응답)') {
      if (paired) {
        counts.timeouts++;
        pending.delete(channel);
      } else {
        counts.unmatched++;
      }
      continue;
    }
    if (!/^[\da-f]{2}( [\da-f]{2})*$/i.test(data) || data.length !== Number(length) * 3 - 1 ||
        Number(length) < 4 || Number(length) > 256) {
      counts.malformed++;
      continue;
    }
    const frame = Buffer.from(data.replaceAll(' ', ''), 'hex');
    const [unit, fn] = frame;
    if (!checkCrc(frame)) {
      counts.crcErrors++;
      console.error(`line ${lineNumber}: CRC ${channel}/slot${slot} ${direction}`);
      continue;
    }
    if (direction === 'TX') {
      if (fn !== 3 && fn !== 4) {
        counts.unsupported++;
        continue;
      }
      if (frame.length !== 8 || frame.readUInt16BE(4) < 1 || frame.readUInt16BE(4) > 125) {
        counts.malformed++;
        continue;
      }
      counts.requests++;
      pending.set(channel, { time, slot, unit, fn, bytes: frame.readUInt16BE(4) * 2 });
      continue;
    }
    if (!paired || unit !== request.unit || (fn & 0x7f) !== request.fn) {
      counts.unmatched++;
      continue;
    }
    const exception = (fn & 0x80) !== 0;
    if (exception ? frame.length !== 5 : frame[2] !== request.bytes || frame.length !== request.bytes + 5) {
      counts.malformed++;
      continue;
    }
    pending.delete(channel);
    if (exception) {
      counts.exceptions++;
      continue;
    }
    counts.responses++;
    const elapsed = time - request.time;
    total += elapsed;
    maximum = Math.max(maximum, elapsed);
  }
  return {
    ...counts,
    unresolved: counts.requests - counts.responses - counts.exceptions - counts.timeouts,
    averageMs: counts.responses ? total / counts.responses : null,
    maxMs: counts.responses ? maximum : null,
  };
}

if (import.meta.main) {
  try {
    if (process.argv.length !== 3) throw Error('Usage: node analyze.mts <watch.log>');
    console.log(JSON.stringify(await analyze(process.argv[2], validCrc)));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}
