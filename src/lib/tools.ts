/** Every tool, once. Navigation, search, the home page, metadata and routing all read from here. */
export type Category = 'organize' | 'edit' | 'from' | 'to' | 'secure' | 'ai';

export const CATEGORIES: { id: Category; name: string; blurb: string }[] = [
  { id: 'organize', name: 'Organize', blurb: 'Put the right pages in the right order.' },
  { id: 'edit', name: 'Edit', blurb: 'Mark up, stamp, fill and clean up pages.' },
  { id: 'from', name: 'Convert from PDF', blurb: 'Get the content out in a format you can work with.' },
  { id: 'to', name: 'Convert to PDF', blurb: 'Turn other files into a PDF anyone can open.' },
  { id: 'secure', name: 'Sign and secure', blurb: 'Sign, lock, black out and archive.' },
  { id: 'ai', name: 'Ask AI', blurb: 'These send the document’s text to Google Gemini.' },
];

export interface Tool {
  slug: string;
  name: string;
  /** One plain sentence: what it does for the person. */
  desc: string;
  /** A shorter line for the small home page cards, when desc is long. */
  brief?: string;
  cat: Category;
  icon: string;
  /** Extra search words. */
  find?: string;
  /** Path when it isn't /tools/<slug>. */
  path?: string;
  /** Extensions it opens, so files can be passed on from another tool. */
  takes?: string[];
}

const PDF = ['pdf'];
const BUILT: Tool[] = [
  { slug: 'merge', name: 'Merge PDF', desc: 'Join several PDFs into one, in the order you choose.', brief: 'Join several PDFs into one.', cat: 'organize', icon: 'Combine', find: 'combine join together' },
  { slug: 'split', name: 'Split PDF', desc: 'Cut one PDF into several, by range or every few pages.', brief: 'Cut one PDF into several.', cat: 'organize', icon: 'SquareSplitVertical', find: 'separate divide cut' },
  { slug: 'compress', name: 'Compress PDF', desc: 'Shrink the pictures inside a PDF while text stays sharp.', brief: 'Make a big PDF smaller.', cat: 'organize', icon: 'Minimize2', find: 'reduce size smaller shrink optimize email' },
  { slug: 'organize', name: 'Organize pages', desc: 'Reorder, rotate, duplicate, delete and add pages in one place.', brief: 'Reorder, rotate and delete pages.', cat: 'organize', icon: 'LayoutGrid', find: 'arrange sort insert blank page' },
  { slug: 'rotate', name: 'Rotate pages', desc: 'Turn sideways or upside-down pages the right way up.', brief: 'Turn pages the right way up.', cat: 'organize', icon: 'RotateCw', find: 'turn landscape portrait' },
  { slug: 'delete-pages', name: 'Delete pages', desc: 'Click the pages you don’t want and remove them.', brief: 'Click pages to remove them.', cat: 'organize', icon: 'Trash2', find: 'remove' },
  { slug: 'extract-pages', name: 'Extract pages', desc: 'Pick the pages you need and save only those.', brief: 'Save only the pages you need.', cat: 'organize', icon: 'FileOutput', find: 'pull out save pages' },
  { slug: 'rearrange-pages', name: 'Rearrange pages', desc: 'Drag pages into a new order.', cat: 'organize', icon: 'ArrowUpDown', find: 'reorder move sort' },
  { slug: 'split-by-size', name: 'Split by file size', desc: 'Cut a big PDF into parts small enough to email.', brief: 'Parts small enough to email.', cat: 'organize', icon: 'Weight', find: 'mb megabytes limit attachment email smaller parts' },
  { slug: 'split-by-text', name: 'Split by text', desc: 'Start a new file wherever certain words appear, such as “Invoice No”.', brief: 'A new file wherever a word appears.', cat: 'organize', icon: 'TextSearch', find: 'invoice separate statements payslips content keyword word batch' },
  { slug: 'split-by-bookmarks', name: 'Split by chapter', desc: 'Use the PDF’s own bookmarks to make one file per chapter.', brief: 'One file for each chapter.', cat: 'organize', icon: 'Bookmark', find: 'outline sections bookmarks' },
  { slug: 'split-in-half', name: 'Cut pages in half', desc: 'Turn a two-page scan or book spread into single pages.', brief: 'Two-page scans into single pages.', cat: 'organize', icon: 'SquareSplitHorizontal', find: 'split pages down the middle book scan spread two-page double halves a3 a4' },
  { slug: 'mix-pdf', name: 'Mix two PDFs', desc: 'Take pages in turn from two files, to join the fronts and backs of a scan.', brief: 'Join the fronts and backs of a scan.', cat: 'organize', icon: 'Shuffle', find: 'alternate mix interleave odd even duplex double-sided collate zip shuffle' },
  { slug: 'straighten-pdf', name: 'Straighten a scan', desc: 'Turn crooked scanned pages straight, and keep their text and quality.', brief: 'Level crooked scanned pages.', cat: 'organize', icon: 'Ruler', find: 'deskew skew tilt crooked slanted align level rotate degrees angle' },
  { slug: 'add-bookmarks', name: 'Add bookmarks', desc: 'Add, rename and nest the bookmarks that open a PDF’s pages.', brief: 'Links that open a PDF’s pages.', cat: 'organize', icon: 'BookMarked', find: 'edit outline table of contents chapters navigation toc' },
  { slug: 'n-up', name: 'Pages per sheet', desc: 'Print 2, 4, 6 or 9 pages on each sheet, or fold a booklet.', brief: 'Several pages on one sheet, or a booklet.', cat: 'organize', icon: 'Grid2x2', find: 'booklet n-up handout imposition print fold brochure letter a4' },
  { slug: 'repair', name: 'Repair PDF', desc: 'Recover pages from a file that won’t open.', brief: 'Rescue a file that won’t open.', cat: 'organize', icon: 'Wrench', find: 'fix damaged corrupt broken recover' },
  { slug: 'workflow', name: 'Workflow', desc: 'Put your steps in order once, then use them on all your files.', brief: 'Save your steps, then reuse them.', cat: 'organize', icon: 'Workflow', find: 'batch automate steps chain combine multiple tools action wizard macro' },

  { slug: 'edit', name: 'Edit PDF', desc: 'Add text, pictures, highlights, shapes and drawings.', brief: 'Add text, pictures and highlights.', cat: 'edit', icon: 'PencilLine', find: 'annotate write type draw highlight whiteout' },
  { slug: 'form-filler', name: 'Fill in a form', desc: 'Complete a PDF form’s fields and save it.', brief: 'Complete a form and save it.', cat: 'edit', icon: 'TextCursorInput', find: 'acroform fields fill' },
  { slug: 'ocr', name: 'OCR PDF', desc: 'Make scans searchable and copyable, in 22 languages.', brief: 'Make scans searchable.', cat: 'edit', icon: 'ScanText', find: 'scan recognize text image searchable urdu arabic', takes: ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'bmp'] },
  { slug: 'watermark', name: 'Watermark', desc: 'Stamp text or a logo across every page.', brief: 'Stamp text or a logo on every page.', cat: 'edit', icon: 'Stamp', find: 'confidential draft logo' },
  { slug: 'page-numbers', name: 'Page numbers', desc: 'Number the pages, where and how you like.', brief: 'Number the pages your way.', cat: 'edit', icon: 'Hash', find: 'pagination numbering' },
  { slug: 'crop', name: 'Crop pages', desc: 'Drag a box to trim margins you don’t need.', brief: 'Trim margins you don’t need.', cat: 'edit', icon: 'Crop', find: 'trim margins cut' },
  { slug: 'compare', name: 'Compare PDFs', desc: 'See every word that changed between two versions.', brief: 'See every word that changed.', cat: 'edit', icon: 'GitCompare', find: 'diff difference versions contract' },
  { slug: 'view', name: 'Read PDF', desc: 'A clean reader with search, thumbnails and zoom.', brief: 'Search, zoom and read in comfort.', cat: 'edit', icon: 'BookOpen', find: 'open viewer reader' },
  { slug: 'create-form', name: 'Create a fillable form', desc: 'Add boxes people can type in, tick and choose from.', brief: 'Add boxes people can fill in.', cat: 'edit', icon: 'ClipboardPen', find: 'acroform field maker builder make questionnaire checkbox dropdown radio' },
  { slug: 'header-footer', name: 'Header and footer', desc: 'Repeat a title, date or file name on every page.', brief: 'A title or date on every page.', cat: 'edit', icon: 'PanelTop', find: 'running title date' },
  { slug: 'overlay-pdf', name: 'Overlay two PDFs', desc: 'Put a letterhead behind a letter, or one PDF on top of another.', brief: 'Put a letterhead behind a letter.', cat: 'edit', icon: 'SquareStack', find: 'letterhead stationery background underlay stamp merge layers combine on top superimpose template' },
  { slug: 'bates-numbering', name: 'Bates numbering', desc: 'Put one running number across every page of many files.', brief: 'One running number across many files.', cat: 'edit', icon: 'ListOrdered', find: 'legal stamp discovery exhibit case number court disclosure sequential' },
  { slug: 'resize-pages', name: 'Resize pages', desc: 'Change every page to A4, Letter or a size of your own.', brief: 'Make every page A4, Letter or your size.', cat: 'edit', icon: 'Scaling', find: 'paper size a4 letter scale' },
  { slug: 'grayscale-pdf', name: 'Black and white', desc: 'Remove colour to save ink when printing.', brief: 'Remove colour to save ink.', cat: 'edit', icon: 'Contrast', find: 'grayscale greyscale monochrome ink' },
  { slug: 'invert-pdf', name: 'Invert colours', desc: 'Make white pages dark for reading, or dark slides light for printing.', brief: 'Dark pages for reading at night.', cat: 'edit', icon: 'SunMoon', find: 'dark mode night negative colors black background reverse light save ink' },
  { slug: 'remove-comments', name: 'Remove comments', desc: 'Take off notes, highlights, stamps and drawings, and keep the page.', brief: 'Take off notes and highlights.', cat: 'edit', icon: 'MessageSquareX', find: 'delete annotations markup highlights sticky notes clean strip marks unhighlight' },
  { slug: 'metadata', name: 'Document details', desc: 'Edit or wipe the hidden title, author and software info.', brief: 'Edit or wipe title and author.', cat: 'edit', icon: 'Tag', find: 'metadata properties author title remove hidden' },

  { slug: 'pdf-to-docx', name: 'PDF to Word', desc: 'Rebuild headings, lists and tables in an editable .docx.', brief: 'Get an editable Word file.', cat: 'from', icon: 'FileText', find: 'doc microsoft editable' },
  { slug: 'pdf-to-xlsx', name: 'PDF to Excel', desc: 'Pull tables into a spreadsheet you can edit.', brief: 'Pull tables into a spreadsheet.', cat: 'from', icon: 'Sheet', find: 'xls table spreadsheet data' },
  { slug: 'pdf-to-pptx', name: 'PDF to PowerPoint', desc: 'One slide per page, as pictures or editable text.', brief: 'One slide for each page.', cat: 'from', icon: 'Presentation', find: 'ppt slides' },
  { slug: 'pdf-to-images', name: 'PDF to image', desc: 'Save pages as JPG, PNG, WebP or TIFF.', cat: 'from', icon: 'Image', find: 'jpg jpeg png picture webp tiff tif' },
  { slug: 'extract-images', name: 'Extract images', desc: 'Save the original pictures placed in a PDF.', brief: 'Save the original pictures.', cat: 'from', icon: 'Images', find: 'photos pictures pull out' },
  { slug: 'pdf-to-txt', name: 'PDF to text', desc: 'Get the plain words, nothing else.', cat: 'from', icon: 'AlignLeft', find: 'txt plain copy' },
  { slug: 'pdf-to-markdown', name: 'PDF to Markdown', desc: 'Clean Markdown for notes, wikis and AI tools.', brief: 'For notes, wikis and AI tools.', cat: 'from', icon: 'Hash', find: 'md notion obsidian llm' },
  { slug: 'pdf-to-html', name: 'PDF to HTML', desc: 'A tidy web page that reads well on a phone.', brief: 'A web page that fits a phone.', cat: 'from', icon: 'Globe', find: 'web page' },
  { slug: 'pdf-to-epub', name: 'PDF to EPUB', desc: 'An e-book that reflows on any reader.', cat: 'from', icon: 'BookOpenText', find: 'ebook kindle kobo' },

  { slug: 'docx-to-pdf', name: 'Word to PDF', desc: 'Convert .docx documents with selectable text.', brief: 'Word files, with selectable text.', cat: 'to', icon: 'FileText', find: 'doc microsoft', takes: ['docx'] },
  { slug: 'excel-to-pdf', name: 'Excel to PDF', desc: 'Every sheet as a neat printed table.', cat: 'to', icon: 'Sheet', find: 'xls xlsx spreadsheet', takes: ['xlsx', 'xls', 'ods'] },
  { slug: 'pptx-to-pdf', name: 'PowerPoint to PDF', desc: 'One page per slide, with text and pictures in place.', brief: 'One page for each slide.', cat: 'to', icon: 'Presentation', find: 'ppt slides', takes: ['pptx'] },
  { slug: 'image-to-pdf', name: 'Image to PDF', desc: 'Put photos or scans into one PDF.', cat: 'to', icon: 'ImagePlus', find: 'jpg png photo scan camera', takes: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif'] },
  { slug: 'html-to-pdf', name: 'HTML to PDF', desc: 'Turn markup or a saved page into a paginated PDF.', brief: 'Turn a saved page into a PDF.', cat: 'to', icon: 'Code', find: 'web code', takes: ['html', 'htm'] },
  { slug: 'txt-to-pdf', name: 'Text to PDF', desc: 'Plain text files, in any language.', cat: 'to', icon: 'AlignLeft', find: 'txt notepad', takes: ['txt', 'log'] },
  { slug: 'eml-to-pdf', name: 'Email to PDF', desc: 'Turn saved EML emails into PDFs, with their attachments.', brief: 'Saved emails, with attachments.', cat: 'to', icon: 'Mail', find: 'eml message outlook gmail thunderbird apple mail msg attachment', takes: ['eml'] },
  { slug: 'epub-to-pdf', name: 'EPUB to PDF', desc: 'Print or share an e-book as pages.', cat: 'to', icon: 'BookOpenText', find: 'ebook', takes: ['epub'] },
  { slug: 'mobi-to-pdf', name: 'MOBI to PDF', desc: 'Turn MOBI and AZW3 e-books into PDFs you can read anywhere.', brief: 'Kindle-style books, without copy protection.', cat: 'to', icon: 'BookOpen', find: 'kindle ebook book azw azw3 prc amazon', takes: ['mobi', 'azw3', 'azw', 'prc'] },
  { slug: 'tiff-to-pdf', name: 'TIFF to PDF', desc: 'Turn scans and faxes, one page or many, into a PDF.', brief: 'Scans and faxes, one page or many.', cat: 'to', icon: 'Printer', find: 'tif fax scan multipage ccitt lzw picture', takes: ['tif', 'tiff'] },
  { slug: 'rtf-to-pdf', name: 'RTF to PDF', desc: 'Turn Rich Text files from WordPad, TextEdit or Word into PDFs.', brief: 'Rich Text from WordPad or TextEdit.', cat: 'to', icon: 'FileType', find: 'rich text format wordpad textedit document', takes: ['rtf'] },
  { slug: 'odt-to-pdf', name: 'ODT to PDF', desc: 'Turn LibreOffice and OpenOffice documents into PDFs.', brief: 'LibreOffice documents.', cat: 'to', icon: 'FileType2', find: 'opendocument libreoffice openoffice writer text document', takes: ['odt', 'ott'] },
  { slug: 'odp-to-pdf', name: 'ODP to PDF', desc: 'Turn LibreOffice and OpenOffice slides into PDFs.', brief: 'LibreOffice slides.', cat: 'to', icon: 'MonitorPlay', find: 'opendocument libreoffice openoffice impress presentation slides', takes: ['odp', 'otp'] },
  { slug: 'markdown-to-pdf', name: 'Markdown to PDF', desc: 'Format .md notes as a clean document.', cat: 'to', icon: 'Hash', find: 'md notes', takes: ['md', 'markdown'] },
  { slug: 'csv-to-pdf', name: 'CSV to PDF', desc: 'Rows and columns as a printable table.', cat: 'to', icon: 'Table', find: 'data table tsv', takes: ['csv', 'tsv'] },
  { slug: 'json-to-pdf', name: 'JSON or XML to PDF', desc: 'Structured data as a readable report.', cat: 'to', icon: 'Braces', find: 'data report api', takes: ['json', 'xml'] },
  { slug: 'svg-pdf', name: 'SVG and PDF', desc: 'Convert SVG drawings to PDF, or PDF pages to SVG.', brief: 'Drawings to PDF, or pages to SVG.', cat: 'to', icon: 'Shapes', find: 'vector illustrator', takes: ['svg', 'pdf'] },
  { slug: 'scan-to-pdf', name: 'Scan to PDF', desc: 'Photograph paper pages and turn them into a clean PDF.', cat: 'to', icon: 'Camera', find: 'camera scanner photo document phone mobile picture receipt', takes: ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'] },

  { slug: 'sign', name: 'Sign PDF', desc: 'Draw, type or upload a signature and place it.', brief: 'Draw, type or upload a signature.', cat: 'secure', icon: 'Signature', find: 'esign signature initials date' },
  { slug: 'protect', name: 'Add a password', desc: 'Encrypt a PDF so only people with the password can open it.', brief: 'Lock a PDF so others can’t open it.', cat: 'secure', icon: 'Lock', find: 'protect encrypt lock aes' },
  { slug: 'unlock', name: 'Unlock PDF', desc: 'Remove a password you know.', cat: 'secure', icon: 'LockOpen', find: 'decrypt remove password' },
  { slug: 'redact', name: 'Redact PDF', desc: 'Black out private details so they’re truly gone.', brief: 'Black out private details for good.', cat: 'secure', icon: 'SquareDashed', find: 'censor hide black out blackout remove sensitive text' },
  { slug: 'verify-signature', name: 'Check a signature', desc: 'See if a digitally signed PDF was changed after signing.', brief: 'See if a signed PDF was changed.', cat: 'secure', icon: 'BadgeCheck', find: 'verify validate digital signature certificate signed authentic tampered altered pades', takes: ['pdf'] },
  { slug: 'check-redaction', name: 'Check a redacted PDF', desc: 'Find text and details still hiding under the black boxes.', brief: 'Find text hiding under black boxes.', cat: 'secure', icon: 'ScanSearch', find: 'redaction checker verify test hidden text black box inspect audit' },
  { slug: 'flatten-pdf', name: 'Flatten PDF', desc: 'Make form answers and comments a permanent part of the page.', brief: 'Make answers and notes permanent.', cat: 'secure', icon: 'Layers', find: 'lock form annotations' },
  { slug: 'pdf-to-pdfa', name: 'PDF to PDF/A', desc: 'Prepare a copy for long-term archiving.', brief: 'A copy for long-term archiving.', cat: 'secure', icon: 'Archive', find: 'archive iso compliance' },

  { slug: 'chat', path: '/chat', name: 'Chat with a PDF', desc: 'Ask questions and get answers from the document.', brief: 'Ask questions, get answers.', cat: 'ai', icon: 'MessageSquare', find: 'ask question summarize ai' },
  { slug: 'workspace', path: '/chat/workspace', name: 'Chat with several PDFs', desc: 'Compare and question many documents at once.', brief: 'Question many documents at once.', cat: 'ai', icon: 'Files', find: 'multi workspace ai' },
  { slug: 'summarize-pdf', name: 'Summarize PDF', desc: 'Get the main points of a document, with page numbers.', brief: 'The main points, with page numbers.', cat: 'ai', icon: 'ListChecks', find: 'summary summarise tldr key points overview ai' },
  { slug: 'translate', name: 'Translate PDF', desc: 'Read a document in another language.', brief: 'Read it in another language.', cat: 'ai', icon: 'Languages', find: 'language urdu arabic spanish' },
  { slug: 'contract-scanner', name: 'Contract check', desc: 'Flag risky clauses, or what changed in a revision.', brief: 'Spot risky clauses and changes.', cat: 'ai', icon: 'Scale', find: 'legal agreement risk redline' },
  { slug: 'invoice-extractor', name: 'Invoice to Excel', desc: 'Read an invoice’s lines and totals into a spreadsheet.', brief: 'Lines and totals in a spreadsheet.', cat: 'ai', icon: 'ReceiptText', find: 'receipt bill accounting' },
  { slug: 'study-ai', name: 'Flashcards and quiz', desc: 'Turn notes or a chapter into revision material.', brief: 'Revise from notes or a chapter.', cat: 'ai', icon: 'GraduationCap', find: 'study anki exam' },
];

/** Built, but kept off the whole site until it's been tried for real: scanning on an iPhone and an Android phone. Take one out of here to put it on the site. */
const WAITING = ['scan-to-pdf'];
export const TOOLS = BUILT.filter((t) => !WAITING.includes(t.slug));

export const toolPath = (t: Tool) => t.path ?? `/tools/${t.slug}`;
export const toolBySlug = (slug: string) => TOOLS.find((t) => t.slug === slug);
export const toolByPath = (path: string) => TOOLS.find((t) => toolPath(t) === path);
export const takes = (t: Tool) => t.takes ?? PDF;
export const extOf = (name: string) => name.split('.').pop()?.toLowerCase() ?? '';
export const toolsFor = (name: string) => TOOLS.filter((t) => takes(t).includes(extOf(name)));

/** The home page's first 12, most used first. Search leans towards them when two tools fit equally well. */
export const POPULAR = ['merge', 'compress', 'edit', 'sign', 'pdf-to-docx', 'split', 'organize', 'ocr', 'image-to-pdf', 'protect', 'redact', 'compare'];

/** Words people type that don't say which tool they want. */
const FILLER = new Set('a an the my your this that it i we want need how do can please to into as in on of for with from and or pdf pdfs file files document documents convert converter change make add put get turn free online tool'.split(' '));
const wordsOf = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}/]+/u).filter(Boolean);
/** How well a typed word fits a list of words: whole, its beginning, a longer form of one ("pages" for "page"), or somewhere inside. */
const fit = (w: string, list: string[]) => list.includes(w) ? 1 : list.some((x) => x.startsWith(w) || (x.length > 3 && w.startsWith(x) && w.length - x.length < 4)) ? 0.9 : w.length > 2 && list.some((x) => x.includes(w)) ? 0.5 : 0;
const INDEX = TOOLS.map((t) => ({ t, first: wordsOf(t.name)[0], name: wordsOf(t.name), find: [...wordsOf(t.find ?? ''), ...takes(t)], desc: wordsOf(t.desc) }));

export function searchTools(q: string): Tool[] {
  const typed = wordsOf(q), useful = typed.filter((w) => !FILLER.has(w)), words = useful.length ? useful : typed;
  if (!q.trim()) return TOOLS;
  // "Word to PDF" and "PDF to Word" hold the same words, so the order decides which way round.
  const at = typed.findIndex((w) => ['to', 'into', 'as', '2'].includes(w)), left = at < 0 ? [] : typed.slice(0, at), right = at < 0 ? [] : typed.slice(at + 1);
  const pdf = (l: string[]) => l.some((w) => w === 'pdf' || w === 'pdfs');
  const way = pdf(right) && !pdf(left) ? 'to' : right.length && !pdf(right) && left.every((w) => FILLER.has(w)) ? 'from' : '';
  const found = INDEX.map(({ t, first, name, find, desc }) => {
    const each = words.map((w) => Math.max(5 * fit(w, [first]), 4 * fit(w, name), 3 * fit(w, find), fit(w, desc)));
    return { t, hits: each.filter(Boolean).length, score: each.reduce((a, b) => a + b, 0) + (POPULAR.includes(t.slug) ? 1 : 0) + (t.cat === way ? 4 : 0) };
  });
  // When no tool fits every word, show the ones that fit the most.
  const most = Math.max(...found.map((f) => f.hits));
  return most ? found.filter((f) => f.hits === most).sort((a, b) => b.score - a.score).map((f) => f.t) : [];
}
