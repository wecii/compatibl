import { describe, expect, it } from 'vitest';
import { FrameDecoder, FrameError, encodeMessage } from '../../src/host/framing';

describe('framing', () => {
  it('round-trips and handles byte-by-byte chunks', () => {
    const buf = Buffer.concat([encodeMessage({ a: 1, s: 'héllo' }), encodeMessage({ b: 2 })]);
    const d = new FrameDecoder(); const out: unknown[] = [];
    for (const byte of buf) out.push(...d.push(Buffer.from([byte])));
    expect(out).toEqual([{ a: 1, s: 'héllo' }, { b: 2 }]);
  });
  it('returns several messages from one chunk', () => {
    expect(new FrameDecoder().push(Buffer.concat([encodeMessage(1), encodeMessage(2)]))).toEqual([1, 2]);
  });
  it('rejects oversize frames', () => {
    const h = Buffer.alloc(4); h.writeUInt32LE(65 * 1024 * 1024);
    expect(() => new FrameDecoder().push(h)).toThrow(FrameError);
  });
  it('rejects invalid JSON', () => {
    const body = Buffer.from('{nope'); const h = Buffer.alloc(4); h.writeUInt32LE(body.length);
    expect(() => new FrameDecoder().push(Buffer.concat([h, body]))).toThrow(FrameError);
  });
});
