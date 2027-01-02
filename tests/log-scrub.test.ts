import { createRequire } from 'node:module';
import type { Transform } from 'node:stream';
import { describe, expect, it } from 'vitest';

const { logScrub } = createRequire(import.meta.url)('../app/log-scrub.cjs') as { logScrub(): Transform };
const ID = '76561198000000123';

async function through(...chunks: Array<string | Buffer>): Promise<string> {
  const scrub = logScrub();
  for (const chunk of chunks) scrub.write(chunk);
  scrub.end();
  return Buffer.concat(await scrub.toArray()).toString('utf8');
}

describe('what the Core and the pet write into their logs', () => {
  it('has no Steam account id, wherever a chunk ends', async () => {
    const line = `Caching Steam ID:  ${ID} [API loaded no]\n`;
    for (let at = 0; at <= line.length; at++) expect(await through(line.slice(0, at), line.slice(at))).toBe('Caching Steam ID:  [Steam ID] [API loaded no]\n');
    expect(await through(ID)).toBe('[Steam ID]');
  });

  it('keeps everything else, other long numbers and characters cut in two included', async () => {
    const text = `连接 1${ID} ${ID}4 3100000001 退出码 9`, bytes = Buffer.from(text);
    for (let at = 0; at <= bytes.length; at++) expect(await through(bytes.subarray(0, at), bytes.subarray(at))).toBe(text);
  });
});
