import type { SiteAdapter } from './types';
import { generic } from './generic';
import { greenhouse } from './greenhouse';
import { lever } from './lever';
import { linkedin } from './linkedin';

export * from './types';
export { htmlToText, contentKey } from './util';
export { extractJsonLdJob, findJobPostings, mapJobPosting, parseJsonLdBlocks } from './jsonld';
export const ADAPTERS: SiteAdapter[] = [linkedin, greenhouse, lever, generic];
/** Specific adapters first, generic last (always matches). */
export function pickAdapter(url: URL): SiteAdapter {
  return ADAPTERS.find((a) => a.matches(url)) ?? generic;
}
