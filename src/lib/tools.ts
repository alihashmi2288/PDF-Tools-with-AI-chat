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
  { slug: 'merge', name: 'Merge PDF', desc: 'Join several PDFs into one, in the order you choose.', cat: 'organize', icon: 'Combine', find: 'combine join together' },
  { slug: 'split', name: 'Split PDF', desc: 'Cut one PDF into several, by range or every few pages.', cat: 'organize', icon: 'SquareSplitVertical', find: 'separate divide cut' },
  { slug: 'split-by-size', name: 'Split by file size', desc: 'Cut a big PDF into parts small enough to email.', cat: 'organize', icon: 'Weight', find: 'mb megabytes limit attachment email smaller parts' },
  { slug: 'split-by-text', name: 'Split by text', desc: 'Start a new file wherever certain words appear, such as “Invoice No”.', cat: 'organize', icon: 'TextSearch', find: 'invoice separate statements payslips content keyword word batch' },
  { slug: 'split-in-half', name: 'Cut pages in half', desc: 'Turn a two-page scan or book spread into single pages.', cat: 'organize', icon: 'SquareSplitHorizontal', find: 'split pages down the middle book scan spread two-page double halves a3 a4' },
  { slug: 'mix-pdf', name: 'Mix two PDFs', desc: 'Take pages in turn from two files, to join the fronts and backs of a scan.', cat: 'organize', icon: 'Shuffle', find: 'alternate mix interleave odd even duplex double-sided collate zip shuffle' },
  { slug: 'compress', name: 'Compress PDF', desc: 'Shrink the pictures inside a PDF while text stays sharp.', cat: 'organize', icon: 'Minimize2', find: 'reduce size smaller shrink optimize email' },
  { slug: 'organize', name: 'Organize pages', desc: 'Reorder, rotate, duplicate, delete and add pages in one place.', cat: 'organize', icon: 'LayoutGrid', find: 'arrange sort insert blank page' },
  { slug: 'extract-pages', name: 'Extract pages', desc: 'Pick the pages you need and save only those.', cat: 'organize', icon: 'FileOutput', find: 'pull out save pages' },
  { slug: 'delete-pages', name: 'Delete pages', desc: 'Click the pages you don’t want and remove them.', cat: 'organize', icon: 'Trash2', find: 'remove' },
  { slug: 'rearrange-pages', name: 'Rearrange pages', desc: 'Drag pages into a new order.', cat: 'organize', icon: 'ArrowUpDown', find: 'reorder move sort' },
  { slug: 'rotate', name: 'Rotate pages', desc: 'Turn sideways or upside-down pages the right way up.', cat: 'organize', icon: 'RotateCw', find: 'turn landscape portrait' },
  { slug: 'straighten-pdf', name: 'Straighten a scan', desc: 'Turn crooked scanned pages straight, and keep their text and quality.', cat: 'organize', icon: 'Ruler', find: 'deskew skew tilt crooked slanted align level rotate degrees angle' },
  { slug: 'split-by-bookmarks', name: 'Split by chapter', desc: 'Use the PDF’s own bookmarks to make one file per chapter.', cat: 'organize', icon: 'Bookmark', find: 'outline sections bookmarks' },
  { slug: 'add-bookmarks', name: 'Add bookmarks', desc: 'Add, rename and nest the bookmarks that open a PDF’s pages.', cat: 'organize', icon: 'BookMarked', find: 'edit outline table of contents chapters navigation toc' },
  { slug: 'n-up', name: 'Pages per sheet', desc: 'Print 2, 4, 6 or 9 pages on each sheet, or fold a booklet.', cat: 'organize', icon: 'Grid2x2', find: 'booklet n-up handout imposition print fold brochure letter a4' },
  { slug: 'repair', name: 'Repair PDF', desc: 'Recover pages from a file that won’t open.', cat: 'organize', icon: 'Wrench', find: 'fix damaged corrupt broken recover' },
  { slug: 'workflow', name: 'Workflow', desc: 'Put your steps in order once, then use them on all your files.', cat: 'organize', icon: 'Workflow', find: 'batch automate steps chain combine multiple tools action wizard macro' },

  { slug: 'edit', name: 'Edit PDF', desc: 'Add text, pictures, highlights, shapes and drawings.', cat: 'edit', icon: 'PencilLine', find: 'annotate write type draw highlight whiteout' },
  { slug: 'view', name: 'Read PDF', desc: 'A clean reader with search, thumbnails and zoom.', cat: 'edit', icon: 'BookOpen', find: 'open viewer reader' },
  { slug: 'create-form', name: 'Create a fillable form', desc: 'Add boxes people can type in, tick and choose from.', cat: 'edit', icon: 'ClipboardPen', find: 'acroform field maker builder make questionnaire checkbox dropdown radio' },
  { slug: 'form-filler', name: 'Fill in a form', desc: 'Complete a PDF form’s fields and save it.', cat: 'edit', icon: 'TextCursorInput', find: 'acroform fields fill' },
  { slug: 'ocr', name: 'OCR PDF', desc: 'Make scans searchable and copyable, in 22 languages.', cat: 'edit', icon: 'ScanText', find: 'scan recognize text image searchable urdu arabic', takes: ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'bmp'] },
  { slug: 'compare', name: 'Compare PDFs', desc: 'See every word that changed between two versions.', cat: 'edit', icon: 'GitCompare', find: 'diff difference versions contract' },
  { slug: 'watermark', name: 'Watermark', desc: 'Stamp text or a logo across every page.', cat: 'edit', icon: 'Stamp', find: 'confidential draft logo' },
  { slug: 'overlay-pdf', name: 'Overlay two PDFs', desc: 'Put a letterhead behind a letter, or one PDF on top of another.', cat: 'edit', icon: 'SquareStack', find: 'letterhead stationery background underlay stamp merge layers combine on top superimpose template' },
  { slug: 'page-numbers', name: 'Page numbers', desc: 'Number the pages, where and how you like.', cat: 'edit', icon: 'Hash', find: 'pagination numbering' },
  { slug: 'bates-numbering', name: 'Bates numbering', desc: 'Put one running number across every page of many files.', cat: 'edit', icon: 'ListOrdered', find: 'legal stamp discovery exhibit case number court disclosure sequential' },
  { slug: 'header-footer', name: 'Header and footer', desc: 'Repeat a title, date or file name on every page.', cat: 'edit', icon: 'PanelTop', find: 'running title date' },
  { slug: 'crop', name: 'Crop pages', desc: 'Drag a box to trim margins you don’t need.', cat: 'edit', icon: 'Crop', find: 'trim margins cut' },
  { slug: 'resize-pages', name: 'Resize pages', desc: 'Change every page to A4, Letter or a size of your own.', cat: 'edit', icon: 'Scaling', find: 'paper size a4 letter scale' },
  { slug: 'grayscale-pdf', name: 'Black and white', desc: 'Remove colour to save ink when printing.', cat: 'edit', icon: 'Contrast', find: 'grayscale greyscale monochrome ink' },
  { slug: 'invert-pdf', name: 'Invert colours', desc: 'Make white pages dark for reading, or dark slides light for printing.', cat: 'edit', icon: 'SunMoon', find: 'dark mode night negative colors black background reverse light save ink' },
  { slug: 'remove-comments', name: 'Remove comments', desc: 'Take off notes, highlights, stamps and drawings, and keep the page.', cat: 'edit', icon: 'MessageSquareX', find: 'delete annotations markup highlights sticky notes clean strip marks unhighlight' },
  { slug: 'metadata', name: 'Document details', desc: 'Edit or wipe the hidden title, author and software info.', cat: 'edit', icon: 'Tag', find: 'metadata properties author title remove hidden' },

  { slug: 'pdf-to-docx', name: 'PDF to Word', desc: 'Rebuild headings, lists and tables in an editable .docx.', cat: 'from', icon: 'FileText', find: 'doc microsoft editable' },
  { slug: 'pdf-to-xlsx', name: 'PDF to Excel', desc: 'Pull tables into a spreadsheet you can edit.', cat: 'from', icon: 'Sheet', find: 'xls table spreadsheet data' },
  { slug: 'pdf-to-pptx', name: 'PDF to PowerPoint', desc: 'One slide per page, as pictures or editable text.', cat: 'from', icon: 'Presentation', find: 'ppt slides' },
  { slug: 'pdf-to-images', name: 'PDF to image', desc: 'Save pages as JPG, PNG, WebP or TIFF.', cat: 'from', icon: 'Image', find: 'jpg jpeg png picture webp tiff tif' },
  { slug: 'extract-images', name: 'Extract images', desc: 'Save the original pictures placed in a PDF.', cat: 'from', icon: 'Images', find: 'photos pictures pull out' },
  { slug: 'pdf-to-txt', name: 'PDF to text', desc: 'Get the plain words, nothing else.', cat: 'from', icon: 'AlignLeft', find: 'txt plain copy' },
  { slug: 'pdf-to-markdown', name: 'PDF to Markdown', desc: 'Clean Markdown for notes, wikis and AI tools.', cat: 'from', icon: 'Hash', find: 'md notion obsidian llm' },
  { slug: 'pdf-to-html', name: 'PDF to HTML', desc: 'A tidy web page that reads well on a phone.', cat: 'from', icon: 'Globe', find: 'web page' },
  { slug: 'pdf-to-epub', name: 'PDF to EPUB', desc: 'An e-book that reflows on any reader.', cat: 'from', icon: 'BookOpenText', find: 'ebook kindle kobo' },

  { slug: 'image-to-pdf', name: 'Image to PDF', desc: 'Put photos or scans into one PDF.', cat: 'to', icon: 'ImagePlus', find: 'jpg png photo scan camera', takes: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif'] },
  { slug: 'tiff-to-pdf', name: 'TIFF to PDF', desc: 'Turn scans and faxes, one page or many, into a PDF.', cat: 'to', icon: 'Printer', find: 'tif fax scan multipage ccitt lzw picture', takes: ['tif', 'tiff'] },
  { slug: 'scan-to-pdf', name: 'Scan to PDF', desc: 'Photograph paper pages and turn them into a clean PDF.', cat: 'to', icon: 'Camera', find: 'camera scanner photo document phone mobile picture receipt', takes: ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'] },
  { slug: 'eml-to-pdf', name: 'Email to PDF', desc: 'Turn saved EML emails into PDFs, with their attachments.', cat: 'to', icon: 'Mail', find: 'eml message outlook gmail thunderbird apple mail msg attachment', takes: ['eml'] },
  { slug: 'rtf-to-pdf', name: 'RTF to PDF', desc: 'Turn Rich Text files from WordPad, TextEdit or Word into PDFs.', cat: 'to', icon: 'FileType', find: 'rich text format wordpad textedit document', takes: ['rtf'] },
  { slug: 'odt-to-pdf', name: 'ODT to PDF', desc: 'Turn LibreOffice and OpenOffice documents into PDFs.', cat: 'to', icon: 'FileType2', find: 'opendocument libreoffice openoffice writer text document', takes: ['odt', 'ott'] },
  { slug: 'odp-to-pdf', name: 'ODP to PDF', desc: 'Turn LibreOffice and OpenOffice slides into PDFs.', cat: 'to', icon: 'MonitorPlay', find: 'opendocument libreoffice openoffice impress presentation slides', takes: ['odp', 'otp'] },
  { slug: 'docx-to-pdf', name: 'Word to PDF', desc: 'Convert .docx documents with selectable text.', cat: 'to', icon: 'FileText', find: 'doc microsoft', takes: ['docx'] },
  { slug: 'excel-to-pdf', name: 'Excel to PDF', desc: 'Every sheet as a neat printed table.', cat: 'to', icon: 'Sheet', find: 'xls xlsx spreadsheet', takes: ['xlsx', 'xls', 'ods'] },
  { slug: 'pptx-to-pdf', name: 'PowerPoint to PDF', desc: 'One page per slide, with text and pictures in place.', cat: 'to', icon: 'Presentation', find: 'ppt slides', takes: ['pptx'] },
  { slug: 'html-to-pdf', name: 'HTML to PDF', desc: 'Turn markup or a saved page into a paginated PDF.', cat: 'to', icon: 'Code', find: 'web code', takes: ['html', 'htm'] },
  { slug: 'markdown-to-pdf', name: 'Markdown to PDF', desc: 'Format .md notes as a clean document.', cat: 'to', icon: 'Hash', find: 'md notes', takes: ['md', 'markdown'] },
  { slug: 'txt-to-pdf', name: 'Text to PDF', desc: 'Plain text files, in any language.', cat: 'to', icon: 'AlignLeft', find: 'txt notepad', takes: ['txt', 'log'] },
  { slug: 'csv-to-pdf', name: 'CSV to PDF', desc: 'Rows and columns as a printable table.', cat: 'to', icon: 'Table', find: 'data table tsv', takes: ['csv', 'tsv'] },
  { slug: 'json-to-pdf', name: 'JSON or XML to PDF', desc: 'Structured data as a readable report.', cat: 'to', icon: 'Braces', find: 'data report api', takes: ['json', 'xml'] },
  { slug: 'epub-to-pdf', name: 'EPUB to PDF', desc: 'Print or share an e-book as pages.', cat: 'to', icon: 'BookOpenText', find: 'ebook', takes: ['epub'] },
  { slug: 'mobi-to-pdf', name: 'MOBI to PDF', desc: 'Turn MOBI and AZW3 e-books into PDFs you can read anywhere.', cat: 'to', icon: 'BookOpen', find: 'kindle ebook book azw azw3 prc amazon', takes: ['mobi', 'azw3', 'azw', 'prc'] },
  { slug: 'svg-pdf', name: 'SVG and PDF', desc: 'Convert SVG drawings to PDF, or PDF pages to SVG.', cat: 'to', icon: 'Shapes', find: 'vector illustrator', takes: ['svg', 'pdf'] },

  { slug: 'sign', name: 'Sign PDF', desc: 'Draw, type or upload a signature and place it.', cat: 'secure', icon: 'Signature', find: 'esign signature initials date' },
  { slug: 'redact', name: 'Redact PDF', desc: 'Black out private details so they’re truly gone.', cat: 'secure', icon: 'SquareDashed', find: 'censor hide black out remove sensitive' },
  { slug: 'check-redaction', name: 'Check a redacted PDF', desc: 'Find text and details still hiding under the black boxes.', cat: 'secure', icon: 'ScanSearch', find: 'redaction checker verify test hidden text black box inspect audit' },
  { slug: 'verify-signature', name: 'Check a signature', desc: 'See if a digitally signed PDF was changed after signing.', cat: 'secure', icon: 'BadgeCheck', find: 'verify validate digital signature certificate signed authentic tampered altered pades', takes: ['pdf'] },
  { slug: 'protect', name: 'Add a password', desc: 'Encrypt a PDF so only people with the password can open it.', cat: 'secure', icon: 'Lock', find: 'protect encrypt lock aes' },
  { slug: 'unlock', name: 'Unlock PDF', desc: 'Remove a password you know.', cat: 'secure', icon: 'LockOpen', find: 'decrypt remove password' },
  { slug: 'flatten-pdf', name: 'Flatten PDF', desc: 'Make form answers and comments a permanent part of the page.', cat: 'secure', icon: 'Layers', find: 'lock form annotations' },
  { slug: 'pdf-to-pdfa', name: 'PDF to PDF/A', desc: 'Prepare a copy for long-term archiving.', cat: 'secure', icon: 'Archive', find: 'archive iso compliance' },

  { slug: 'chat', path: '/chat', name: 'Chat with a PDF', desc: 'Ask questions and get answers from the document.', cat: 'ai', icon: 'MessageSquare', find: 'ask question summarize ai' },
  { slug: 'workspace', path: '/chat/workspace', name: 'Chat with several PDFs', desc: 'Compare and question many documents at once.', cat: 'ai', icon: 'Files', find: 'multi workspace ai' },
  { slug: 'summarize-pdf', name: 'Summarize PDF', desc: 'Get the main points of a document, with page numbers.', cat: 'ai', icon: 'ListChecks', find: 'summary summarise tldr key points overview ai' },
  { slug: 'translate', name: 'Translate PDF', desc: 'Read a document in another language.', cat: 'ai', icon: 'Languages', find: 'language urdu arabic spanish' },
  { slug: 'contract-scanner', name: 'Contract check', desc: 'Flag risky clauses, or what changed in a revision.', cat: 'ai', icon: 'Scale', find: 'legal agreement risk redline' },
  { slug: 'invoice-extractor', name: 'Invoice to Excel', desc: 'Read an invoice’s lines and totals into a spreadsheet.', cat: 'ai', icon: 'ReceiptText', find: 'receipt bill accounting' },
  { slug: 'study-ai', name: 'Flashcards and quiz', desc: 'Turn notes or a chapter into revision material.', cat: 'ai', icon: 'GraduationCap', find: 'study anki exam' },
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

export function searchTools(q: string): Tool[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return TOOLS;
  const score = (t: Tool) => {
    const name = t.name.toLowerCase(), all = `${name} ${t.desc.toLowerCase()} ${t.find ?? ''} ${takes(t).join(' ')}`;
    return words.every((w) => all.includes(w)) ? words.reduce((s, w) => s + (name.startsWith(w) ? 4 : name.includes(w) ? 3 : t.find?.includes(w) ? 2 : 1), 0) : 0;
  };
  return TOOLS.map((t) => [t, score(t)] as const).filter(([, s]) => s).sort((a, b) => b[1] - a[1]).map(([t]) => t);
}
