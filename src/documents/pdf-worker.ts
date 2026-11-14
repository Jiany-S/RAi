/** Trusted, fixed code only. PDF bytes are structured data, never script source. */
export const pdfWorkerSource = String.raw`
const { parentPort, workerData } = require('node:worker_threads');
// No provider credentials/environment, network, rendering, document scripts or OCR.
globalThis.fetch = async () => { throw new Error('EXTERNAL_RESOURCE_DISABLED'); };
globalThis.eval = () => { throw new Error('EVAL_DISABLED'); };
console.log = console.warn = console.error = console.info = () => {};
class NoExternalData {
  async fetch() { throw new Error('EXTERNAL_RESOURCE_DISABLED'); }
}
(async () => {
  let task;
  try {
    const { getDocument, AbortException } = await import(workerData.pdfModule);
    task = getDocument({
      data: workerData.bytes,
      verbosity: 0,
      useWorkerFetch: false,
      BinaryDataFactory: NoExternalData,
      useWasm: false,
      useSystemFonts: false,
      disableFontFace: true,
      fontExtraProperties: false,
      enableXfa: false,
      disableRange: true,
      disableStream: true,
      disableAutoFetch: true,
      isOffscreenCanvasSupported: false,
      isImageDecoderSupported: false,
      stopAtErrors: true,
      maxImageSize: 0,
    });
    const doc = await task.promise;
    if (await doc.getPermissions() !== null) {
      parentPort.postMessage({ error: 'PDF_ENCRYPTED' });
      return;
    }
    const pages = [];
    let remaining = workerData.maxChars;
    let emptyPages = 0;
    let textLimited = false;
    for (let i = 1; i <= Math.min(doc.numPages, workerData.maxPages); i++) {
      const page = await doc.getPage(i);
      const reader = page.streamTextContent({ disableNormalization: true }).getReader();
      let text = '';
      try {
        while (remaining > 0) {
          const chunk = await reader.read();
          if (chunk.done) break;
          for (const item of chunk.value.items) {
            if (typeof item.str !== 'string') continue;
            const piece = item.str + (item.hasEOL ? '\n' : ' ');
            let take = Math.min(piece.length, remaining);
            // Do not split a Unicode surrogate pair at the caller's text limit.
            if (take < piece.length && /[\uD800-\uDBFF]/.test(piece[take - 1] || '')) take--;
            text += piece.slice(0, take);
            remaining -= take;
            if (take < piece.length) { textLimited = true; remaining = 0; }
            if (remaining === 0) { textLimited = true; break; }
          }
        }
      } finally {
        // PDF.js requires an Error reason to mark its stream controller closed.
        // Omitting it leaves queued CLOSE messages racing Node's cancelled stream.
        await reader.cancel(new AbortException('Text extraction finished.')).catch(() => {});
        page.cleanup();
      }
      if (text.trim().length === 0) emptyPages++;
      pages.push({ page: i, text });
      if (textLimited) break;
      // Account for the separator inserted by the parent between pages.
      remaining = Math.max(0, remaining - 1);
      if (!remaining && i < doc.numPages) { textLimited = true; break; }
    }
    parentPort.postMessage({ pages, emptyPages, textLimited,
      pageLimited: doc.numPages > workerData.maxPages });
  } catch (error) {
    parentPort.postMessage({ error: error?.name === 'PasswordException'
      ? 'PDF_ENCRYPTED' : 'PDF_INVALID' });
  } finally {
    await task?.destroy().catch(() => {});
  }
})().catch(() => parentPort.postMessage({ error: 'PDF_INVALID' }));
`;
