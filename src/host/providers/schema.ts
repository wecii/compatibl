import { z } from 'zod';
import { isDeepStrictEqual } from 'node:util';

/** JSON Schema for CLI structured-output modes (strict-friendly). */
export function toJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const js = z.toJSONSchema(schema, { io: 'output' }) as Record<string, unknown>;
  delete js.$schema;
  return js;
}

/** Codex strict mode: every object needs additionalProperties:false and all props in `required`. Returns problems. */
export function strictSchemaProblems(node: unknown, p = '$'): string[] {
  const out: string[] = [];
  if (Array.isArray(node)) { node.forEach((n, i) => out.push(...strictSchemaProblems(n, `${p}[${i}]`))); return out; }
  if (node && typeof node === 'object') {
    const o = node as Record<string, any>;
    if (o.type === 'object' && o.properties) {
      if (o.additionalProperties !== false) out.push(`${p}: additionalProperties must be false`);
      const req = new Set<string>(o.required ?? []);
      for (const k of Object.keys(o.properties)) if (!req.has(k)) out.push(`${p}.${k}: not in required`);
    }
    for (const [k, v] of Object.entries(o)) out.push(...strictSchemaProblems(v, `${p}.${k}`));
  }
  return out;
}

/** Validate and reject unknown extra keys (zod strips them silently otherwise). */
export function strictParse<T>(schema: z.ZodType<T>, raw: unknown): { ok: true; data: T } | { ok: false; message: string } {
  const r = schema.safeParse(raw);
  if (!r.success) return { ok: false, message: r.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') };
  if (!isDeepStrictEqual(r.data, raw)) return { ok: false, message: 'output contains unexpected fields' };
  return { ok: true, data: r.data };
}
