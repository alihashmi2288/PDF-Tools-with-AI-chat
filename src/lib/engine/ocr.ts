import { PDFDocument } from 'pdf-lib';
import { Progress, UserError, embedAnyImage, inVisualSpace, loadPdf } from './core';
import { openPdf, renderPage } from './pdfjs';

export const OCR_LANGS: [string, string][] = [
  ['eng', 'English'], ['urd', 'Urdu'], ['ara', 'Arabic'], ['hin', 'Hindi'], ['ben', 'Bengali'], ['fas', 'Persian'], ['spa', 'Spanish'], ['fra', 'French'],
  ['deu', 'German'], ['ita', 'Italian'], ['por', 'Portuguese'], ['nld', 'Dutch'], ['pol', 'Polish'], ['rus', 'Russian'], ['ukr', 'Ukrainian'], ['tur', 'Turkish'],
  ['chi_sim', 'Chinese (Simplified)'], ['chi_tra', 'Chinese (Traditional)'], ['jpn', 'Japanese'], ['kor', 'Korean'], ['vie', 'Vietnamese'], ['ind', 'Indonesian'],
];

/** Recognises text and lays it, invisibly, over the original pages, so the look and quality don't change. */
export async function ocr(file: File, langs: string[], progress?: Progress) {
  const { createWorker } = await import('tesseract.js');
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  let doc: PDFDocument, source: Blob | Uint8Array = file;
  if (isPdf) doc = await loadPdf(file);
  else {
    doc = await PDFDocument.create();
    const img = await embedAnyImage(doc, file), k = Math.min(1, 842 / Math.max(img.width, img.height));
    doc.addPage([img.width * k, img.height * k]).drawImage(img, { x: 0, y: 0, width: img.width * k, height: img.height * k });
    // pdf-lib ignores edits made to a new document after it has been saved, so start again from the saved copy.
    source = await doc.save();
    doc = await loadPdf(source);
  }
  progress?.(0, 'Loading the text reader');
  let page = 0;
  const total = doc.getPageCount();
  let worker: Awaited<ReturnType<typeof createWorker>>;
  try {
    worker = await createWorker(langs, 1, {
      workerPath: '/vendor/tesseract/worker.min.js', corePath: '/vendor/tesseract', workerBlobURL: false,
      logger: (m: { status: string; progress: number }) => { if (m.status === 'recognizing text') progress?.((page + m.progress) / total, `Reading page ${page + 1} of ${total}`); },
      errorHandler: () => {},
    });
  } catch {
    throw new UserError('The language files couldn’t be downloaded. Check your connection and try again; after the first time they’re kept on this device.');
  }
  try {
    const pdf = await openPdf(source);
    const texts: string[] = [];
    let confidence = 0;
    for (; page < total; page++) {
      const p = await pdf.getPage(page + 1), v = p.getViewport({ scale: 1 });
      const canvas = await renderPage(p, Math.min(4, 3000 / Math.max(v.width, v.height)));
      const { data } = await worker.recognize(canvas, { pdfTextOnly: true }, { text: true, pdf: true });
      canvas.width = 0;
      texts.push((data.text ?? '').trim());
      confidence += data.confidence ?? 0;
      if (data.pdf && data.text?.trim()) {
        const [layer] = await doc.embedPdf(new Uint8Array(data.pdf));
        const target = doc.getPage(page);
        await inVisualSpace(target, (W, H) => target.drawPage(layer, { x: 0, y: 0, width: W, height: H }));
      }
    }
    await pdf.destroy();
    if (!texts.some(Boolean)) throw new UserError('No readable text was found. Check that the right language is selected and the scan is sharp and upright.');
    return { bytes: await doc.save(), text: texts.map((t, i) => (total > 1 ? `--- Page ${i + 1} ---\n\n${t}` : t)).join('\n\n'), confidence: confidence / total };
  } finally {
    await worker.terminate();
  }
}
