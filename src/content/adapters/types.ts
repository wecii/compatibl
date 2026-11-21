import type { JobExtractionInput } from '../../shared/schemas';

export interface JobCard { key: string; element: HTMLElement; anchor: HTMLElement; input: JobExtractionInput }
export interface DetailJob { key: string; input: JobExtractionInput; anchor: HTMLElement | null }
export interface SiteAdapter {
  id: string;
  matches(url: URL): boolean;
  extractCards(doc: Document, url: URL): JobCard[];
  extractDetail(doc: Document, url: URL): DetailJob | null;
}
