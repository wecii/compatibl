type PdfJs = typeof import('pdfjs-dist');

/** Extract text from a PDF locally (no network). `lib` is injectable for Node tests (legacy build). */
export async function pdfToText(data: ArrayBuffer, lib?: PdfJs): Promise<string> {
  const pdfjs = lib ?? (await import('pdfjs-dist'));
  if (!lib && typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
    pdfjs.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('pdf.worker.mjs');
  }
  const task = pdfjs.getDocument({ data: new Uint8Array(data.slice(0)) });
  const doc = await task.promise;
  const pages: string[] = [];
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      let line = '';
      const lines: string[] = [];
      for (const item of content.items as Array<{ str?: string; hasEOL?: boolean }>) {
        if (typeof item.str !== 'string') continue;
        line += item.str;
        if (item.hasEOL) { lines.push(line); line = ''; }
      }
      if (line) lines.push(line);
      pages.push(lines.join('\n'));
    }
  } finally {
    await task.destroy();
  }
  return pages.join('\n\n').trim();
}
