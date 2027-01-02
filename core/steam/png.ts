/** A picture from Steam as a PNG data address, for a page to show. */
import { crc32, deflateSync } from 'node:zlib';
import type { SteamPicture } from './api.ts';

const SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type), data]), size = Buffer.alloc(4), sum = Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  sum.writeUInt32BE(crc32(body));
  return Buffer.concat([size, body, sum]);
}

export function png({ width, height, rgba }: SteamPicture): string {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width);
  head.writeUInt32BE(height, 4);
  // 8 bits a channel, RGBA
  head.set([8, 6], 8);
  // every row begins with its filter, 0 for none
  const rows = Array.from({ length: height }, (_, y) => [Buffer.alloc(1), rgba.subarray(y * width * 4, (y + 1) * width * 4)]).flat();
  const file = Buffer.concat([SIGNATURE, chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
  return `data:image/png;base64,${file.toString('base64')}`;
}
