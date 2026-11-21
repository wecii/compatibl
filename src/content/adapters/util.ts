import type { JobExtractionInput, WorkModel } from '../../shared/schemas';

/** Small stable non-crypto hash (FNV-1a, base36). */
export function contentKey(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}

const BLOCK = new Set(['P', 'DIV', 'SECTION', 'UL', 'OL', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TABLE', 'TR', 'BLOCKQUOTE', 'ARTICLE', 'HEADER', 'FOOTER']);
function walk(node: Node, out: string[]): void {
  if (node.nodeType === 3) { out.push((node.textContent ?? '').replace(/\s+/g, ' ')); return; }
  if (node.nodeType !== 1) return;
  const el = node as Element;
  const tag = el.tagName.toUpperCase();
  if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEMPLATE') return;
  if (tag === 'BR') { out.push('\n'); return; }
  if (tag === 'LI') { out.push('\n- '); el.childNodes.forEach((c) => walk(c, out)); return; }
  const block = BLOCK.has(tag);
  if (block) out.push('\n');
  el.childNodes.forEach((c) => walk(c, out));
  if (block) out.push('\n');
}
/** HTML string or DOM node → readable text preserving paragraph/list breaks. Never throws. */
export function htmlToText(input: string | Node | null | undefined): string {
  try {
    if (input == null) return '';
    let node: Node;
    if (typeof input === 'string') {
      // Entities may be escaped HTML (JSON-LD often double-encodes); decode once if it looks escaped.
      let html = input;
      if (!/<[a-z][\s\S]*>/i.test(html) && /&lt;[a-z]/i.test(html)) html = new DOMParser().parseFromString(html, 'text/html').documentElement.textContent ?? html;
      node = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body;
    } else node = input;
    const out: string[] = [];
    walk(node, out);
    return out.join('').replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  } catch { return ''; }
}

export const text = (el: Element | null | undefined): string | null => {
  const t = (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  return t || null;
};
export const first = <T extends Element = HTMLElement>(root: ParentNode, sels: string[]): T | null => {
  for (const s of sels) { try { const e = root.querySelector<T>(s); if (e) return e; } catch { /* bad selector */ } }
  return null;
};
export const abs = (href: string | null | undefined, base: URL): string | null => {
  if (!href) return null;
  try { return new URL(href, base).toString(); } catch { return null; }
};

/** Only explicit mentions count. */
export function inferWorkModel(s: string | null | undefined): WorkModel | null {
  if (!s) return null;
  if (/\bhybrid\b/i.test(s)) return 'hybrid';
  if (/\bremote\b|\bwork from home\b|\bWFH\b/i.test(s)) return 'remote';
  if (/\bon[- ]?site\b|\bin[- ]office\b/i.test(s)) return 'onsite';
  return null;
}

export function emptyInput(platform: string, url: string): JobExtractionInput {
  return { platform, url, jobKey: null, title: null, company: null, location: null, workModel: null, employmentType: null, seniority: null, salaryText: null, applyUrl: null, description: '', compensation: null };
}
export function stripFragment(u: string): string { try { const x = new URL(u); x.hash = ''; return x.toString(); } catch { return u; } }
export function stableKey(platform: string, id: string | null, url: string): string {
  return `${platform}:${id ?? contentKey(stripFragment(url))}`;
}
