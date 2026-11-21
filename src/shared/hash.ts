export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** JSON.stringify with sorted object keys → stable across key order. */
export function stableStringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

export async function profileVersionOf(profile: unknown): Promise<string> {
  return (await sha256Hex(stableStringify(profile))).slice(0, 16);
}

export async function contentHashOf(parts: { title: string | null; company: string | null; description: string }): Promise<string> {
  const norm = (s: string | null) => (s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  return (await sha256Hex([norm(parts.title), norm(parts.company), norm(parts.description)].join('\u0001'))).slice(0, 32);
}
