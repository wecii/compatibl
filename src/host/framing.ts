/** Chrome Native Messaging framing: 4-byte little-endian length + UTF-8 JSON. */
export const MAX_INCOMING_BYTES = 64 * 1024 * 1024;
export const MAX_OUTGOING_BYTES = 1024 * 1024 - 1024; // headroom under Chrome's 1 MB host->browser limit

export function encodeMessage(obj: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  const head = Buffer.alloc(4);
  head.writeUInt32LE(body.length, 0);
  return Buffer.concat([head, body]);
}

export class FrameError extends Error {}

export class FrameDecoder {
  private buf: Buffer = Buffer.alloc(0);
  /** Feed bytes; returns all complete messages. Throws FrameError on oversize or invalid JSON. */
  push(chunk: Buffer): unknown[] {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    const out: unknown[] = [];
    while (this.buf.length >= 4) {
      const len = this.buf.readUInt32LE(0);
      if (len > MAX_INCOMING_BYTES) throw new FrameError(`message too large: ${len}`);
      if (this.buf.length < 4 + len) break;
      const body = this.buf.subarray(4, 4 + len).toString('utf8');
      this.buf = this.buf.subarray(4 + len);
      try { out.push(JSON.parse(body)); } catch { throw new FrameError('invalid JSON frame'); }
    }
    return out;
  }
}
