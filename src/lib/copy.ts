/**
 * What each tool page says, for people and search engines. Read on the server only, so none of it adds to the JavaScript.
 * Every line describes what the code does. When a tool changes, change its entry too.
 */
export interface Copy {
  /** Page heading. Starts with a verb, because "How to …" is built from it. */
  h1: string;
  /** Browser title, without the site name. */
  title: string;
  /** Search result description, up to about 155 characters. */
  meta: string;
  steps: string[];
  /** Limits and details worth knowing before starting. */
  notes: string[];
  qa: [question: string, answer: string][];
}

export const COPY: Record<string, Copy> = {
  // ---------------------------------------------------------------- organize
  merge: {
    h1: 'Merge PDF files', title: 'Merge PDF files online, free',
    meta: 'Combine two or more PDFs into one file, in the order you choose. It runs in your browser, so your files aren’t uploaded.',
    steps: ['Choose two or more PDFs, or drop them on the page together.', 'Drag the files into the order you want. With three or more, you can also sort them by name.', 'Press Merge PDFs and download the combined file.'],
    notes: ['Pages keep their own size, so A4 and Letter can sit in the same file.', 'Bookmarks, and links that jump between pages, aren’t carried over. Links to websites are.', 'A password-protected PDF has to be unlocked first.'],
    qa: [['Is there a limit on how many PDFs I can merge?', 'No set limit. Your device does the work, so its memory decides how much is practical.'], ['Can I merge only some pages of a file?', 'Yes, with Organize pages. Open one PDF, add the others, delete the pages you don’t want and save.']],
  },
  split: {
    h1: 'Split a PDF into separate files', title: 'Split PDF online, free',
    meta: 'Split a PDF by page ranges, or every few pages, into separate files. It runs in your browser with no upload.',
    steps: ['Choose a PDF.', 'Type the ranges you want, such as 1-3, 4-6, 8-, or pick a number of pages per file.', 'Press Split PDF, then download the parts one by one or together as a ZIP.'],
    notes: ['Each range becomes its own file. “8-” means page 8 to the end.', 'Tick “Put all the ranges in one file instead” to pull several ranges into a single PDF.', 'Ranges can overlap, and 5-1 gives those pages in reverse.'],
    qa: [['How do I save every page as its own PDF?', 'Choose “Every few pages” and set pages per file to 1.'], ['Can I split at each chapter?', 'Yes, if the PDF has bookmarks. Split by chapter reads them and makes one file for each.']],
  },
  compress: {
    h1: 'Compress a PDF', title: 'Compress PDF online, free',
    meta: 'Make a PDF smaller, or get it under 200 KB, 500 KB, 1 MB or 2 MB, while text stays sharp. Your file isn’t uploaded.',
    steps: ['Choose one or more PDFs.', 'Pick a quality, or choose File size and say how big it may be.', 'Press Compress PDF. You’ll see the old and new size before you download.'],
    notes: ['Only pictures are reduced. Text and line drawings are left alone, so words stay sharp and searchable.', 'On an A4 page, the three levels allow pictures of roughly 220, 150 and 100 dpi.', 'You never get a bigger file. If nothing can be saved, you get the original back.'],
    qa: [['Why did my PDF hardly shrink?', 'It’s probably mostly text, or its pictures were already compressed. There’s little left to remove in either case.'], ['Can I compress a PDF to 200 KB or 1 MB?', 'Yes. Choose File size, then 200 KB, 500 KB, 1 MB, 2 MB or a size of your own. You get the best quality that fits.'], ['What if it can’t get that small?', 'You get the smallest version that can still be read, and the reason. Pictures are never blurred past reading just to hit a number.']],
  },
  organize: {
    h1: 'Organize PDF pages', title: 'Organize PDF pages: move, turn, add, delete',
    meta: 'Reorder, rotate, duplicate and delete PDF pages on one screen, and add blank pages or pages from other PDFs. No upload.',
    steps: ['Choose a PDF to see every page as a thumbnail.', 'Drag pages to move them. Click pages to select them, then turn, duplicate or delete them.', 'Add a blank page or another PDF if you need to, then press Save PDF.'],
    notes: ['Hold Shift and click to select a run of pages.', 'Undo steps back through your last 50 changes.', 'Pages from several PDFs can be mixed in any order.'],
    qa: [['How do I put a page from one PDF inside another?', 'Open the first PDF, press Add another PDF, drag the new page where it belongs and delete the rest.'], ['Where does a blank page go?', 'After the last page you’ve selected, or at the end if nothing is selected.']],
  },
  'extract-pages': {
    h1: 'Extract pages from a PDF', title: 'Extract pages from a PDF, free',
    meta: 'Click the PDF pages you need, or type their numbers, and save only those as one file or one file per page. No upload.',
    steps: ['Choose a PDF.', 'Click the pages to keep, or type them, such as 1-3, 7.', 'Press Extract pages and download the new PDF.'],
    notes: ['Your original file isn’t changed.', 'Tick “One file per page” to get each page as a separate PDF.', 'Pages you leave out are not kept anywhere inside the new file.'],
    qa: [['What’s the difference between extracting and splitting?', 'Extracting saves the pages you pick. Splitting cuts the whole document into several files.'], ['Is there a loss of quality?', 'No. Pages are copied as they are, with their text and pictures.']],
  },
  'delete-pages': {
    h1: 'Delete pages from a PDF', title: 'Delete pages from a PDF, free',
    meta: 'Remove pages from a PDF by clicking them or typing ranges like 1-3, 7. It runs in your browser, with nothing uploaded.',
    steps: ['Choose a PDF.', 'Click each page you want gone. It gets a red outline. You can also type page numbers.', 'Press Delete pages and download what’s left.'],
    notes: ['Hold Shift and click to mark a run of pages.', 'At least one page has to stay.', 'Deleted pages are taken out of the new file completely, not just hidden.'],
    qa: [['Can I get a deleted page back?', 'Your original file is untouched, so open it again. The new file doesn’t contain the deleted pages.'], ['How do I remove blank pages from a scan?', 'Look through the thumbnails, click the empty ones and delete them in one go.']],
  },
  'rearrange-pages': {
    h1: 'Rearrange PDF pages', title: 'Rearrange PDF pages by drag and drop',
    meta: 'Drag PDF pages into a new order, or reverse the whole document in one click. Works with a mouse, finger or keyboard.',
    steps: ['Choose a PDF.', 'Drag each page by its handle to where it belongs.', 'Press Save new order and download the PDF.'],
    notes: ['Reverse order flips the whole document, which helps with scans that came out back to front.', 'By keyboard: focus a page’s handle, press Space, move with the arrow keys, then press Space again.', 'Undo puts a page back if it lands in the wrong place.'],
    qa: [['Can I turn or delete pages here too?', 'This page only changes the order. Organize pages does all of it on one screen.'], ['Does rearranging change the pages themselves?', 'No. Text, pictures and page sizes stay the same. Bookmarks aren’t kept, because they’d point to the wrong places.']],
  },
  rotate: {
    h1: 'Rotate PDF pages', title: 'Rotate PDF pages and save',
    meta: 'Turn one page or the whole PDF left or right, and save it so it opens the right way up everywhere. No upload.',
    steps: ['Choose a PDF.', 'Click a page to turn it a quarter turn clockwise, or turn every page at once.', 'Press Save rotation and download the PDF.'],
    notes: ['Click a page twice to turn it upside down, or three times to turn it left.', 'Only the pages you turn are changed.', 'The turn is stored in the file, so it stays that way in other PDF readers.'],
    qa: [['Why does my PDF go back to sideways when I reopen it?', 'Many readers only turn the view on screen. This saves the turn in the file itself.'], ['Can I straighten a slightly crooked scan?', 'No. Pages turn in steps of 90 degrees.']],
  },
  'split-by-bookmarks': {
    h1: 'Split a PDF by bookmarks', title: 'Split PDF by bookmarks or chapters, free',
    meta: 'Split a PDF into one file per chapter using its own bookmarks. No Acrobat, no typing page ranges, and no upload.',
    steps: ['Choose a PDF that has bookmarks, such as an e-book, manual or report.', 'Check the list of chapters and the pages each one covers. Untick any you don’t need.', 'Press Split and download the chapters one by one or as a ZIP.'],
    notes: ['It uses top-level bookmarks. Sections nested inside a chapter stay in that chapter’s file.', 'Each file is numbered and named after its bookmark, such as “01 Introduction.pdf”.', 'Pages before the first bookmark, such as a cover and contents, become a file called “Front matter”.'],
    qa: [['How do I know whether my PDF has bookmarks?', 'Open it here. If there are none, you’ll be told straight away. In most PDF readers they appear in a side panel, often called Outline.'], ['What if my PDF has no bookmarks?', 'Use Split PDF and type the first and last page of each chapter, for example 1-24, 25-60.'], ['What if two bookmarks start on the same page?', 'They’re treated as one chapter, so you don’t get the same pages twice.'], ['Do I need Adobe Acrobat?', 'No. It works in your browser on a computer or phone.']],
  },
  'n-up': {
    h1: 'Make a PDF booklet or print several pages per sheet', title: 'PDF booklet maker and pages per sheet',
    meta: 'Turn a PDF into a fold-and-staple booklet, or print 2, 4, 6 or 9 pages on each A4 sheet. Free, with no upload.',
    steps: ['Choose a PDF.', 'Pick 2, 4, 6 or 9 pages per sheet, or Booklet. The preview shows the first sheet.', 'Press Create sheets, download the file and print it.'],
    notes: ['For a booklet, print on both sides and choose “flip on short edge”. Then stack the sheets, fold them in half and staple the fold.', 'A booklet’s page count is rounded up to a multiple of four, so there may be blank pages at the end.', 'Sheets are A4, turned upright or sideways to suit your pages.'],
    qa: [['Why are the booklet pages out of order on screen?', 'They’re arranged for folding. Page 1 sits beside the last page, so everything reads in order once the sheets are folded.'], ['Why is every other side upside down?', 'The printer flipped on the long edge. Print again with “flip on short edge”.'], ['Can I print on Letter paper?', 'The sheets are made for A4. Choose “fit to page” in your print window and they’ll scale to Letter.'], ['Can I remove the lines around the pages?', 'Yes. Untick “Draw a thin line around each page”. Booklets never have them.']],
  },
  repair: {
    h1: 'Repair a damaged PDF', title: 'Repair a damaged PDF online, free',
    meta: 'Try to recover a PDF that won’t open. The file’s structure is rebuilt, or readable pages are saved as images. No upload.',
    steps: ['Choose the PDF that won’t open.', 'Press Repair PDF.', 'Read the message, which says how the file was recovered, then download it.'],
    notes: ['The first attempt rebuilds the file and keeps text selectable.', 'If that fails, each readable page is saved as an image. You can see the pages, but not select the text.', 'Some files can’t be saved. If a download was cut short, the missing part was never there.'],
    qa: [['Why won’t my PDF open?', 'The usual causes are an interrupted download, a failing USB stick, or a file that isn’t really a PDF. If you can, get a fresh copy first.'], ['How do I make a recovered PDF searchable again?', 'If the pages were saved as images, run OCR PDF on the result.']],
  },

  // ---------------------------------------------------------------- edit
  edit: {
    h1: 'Edit a PDF', title: 'Edit PDF online, free: text, pictures, shapes',
    meta: 'Add text, pictures, highlights, shapes and drawings to a PDF, or cover and retype a line. Free, in your browser, no upload.',
    steps: ['Choose a PDF.', 'Pick a tool, such as Text, Highlight, Draw or Picture, then click or drag on the page.', 'Press Save PDF and download the result.'],
    notes: ['Change text covers a line and lets you type a new one on top. The old words are covered, not deleted.', 'White out also only covers. Use Redact PDF for anything private.', 'You can set the font, size, colour, thickness and opacity, and undo any step.'],
    qa: [['Can I edit the original text of a PDF?', 'You can replace a line with Change text. For heavy rewriting, convert with PDF to Word, edit there, then turn it back into a PDF.'], ['Can I write in Urdu or Arabic?', 'Yes. Text boxes accept any language your device can show.']],
  },
  view: {
    h1: 'Read a PDF in your browser', title: 'PDF reader online with search, free',
    meta: 'Open and read a PDF in your browser, with search, page thumbnails, zoom, full screen and print. Your file isn’t uploaded.',
    steps: ['Choose a PDF to open it.', 'Scroll, jump to a page number, or open the thumbnails.', 'Search for a word and step through the matches.'],
    notes: ['Zoom goes from 50% to 400%, and there’s a full screen view.', 'Searching needs real text. For a scan, run OCR PDF first.', 'The file stays on your device and isn’t kept after you close the page.'],
    qa: [['Do I need to install anything?', 'No. It runs in the browser on a computer, tablet or phone.'], ['Can I mark up the PDF while reading?', 'This page is for reading only. Use Edit PDF to highlight or add notes.']],
  },
  'form-filler': {
    h1: 'Fill in a PDF form', title: 'Fill in a PDF form online, free',
    meta: 'Fill in a PDF’s text boxes, tick boxes and menus in your browser, then save it. You can lock your answers. No upload.',
    steps: ['Choose a PDF form.', 'Type straight onto the page, or fill the fields in as a list.', 'Press Save form and download the completed PDF.'],
    notes: ['It works with PDFs that have real form fields, including tick boxes, menus and option buttons.', 'Lock the answers to make them a permanent part of the page.', 'Answers in scripts such as Urdu or Chinese are drawn onto the page, which locks the whole form.'],
    qa: [['Why can’t I click on anything in my form?', 'It has no fillable fields, probably because it was scanned or printed to PDF. Use Edit PDF to type on top of it.'], ['Can I sign the form too?', 'Yes. Save it here, then open it in Sign PDF.']],
  },
  ocr: {
    h1: 'Make a scanned PDF searchable with OCR', title: 'OCR PDF in 22 languages, with Urdu and Arabic',
    meta: 'Turn a scanned PDF or photo into searchable, copyable text in 22 languages, including Urdu, Arabic and Hindi. No upload.',
    steps: ['Choose a scanned PDF, or a photo of a page.', 'Pick the language it’s written in, and a second one if the page mixes two.', 'Press Read the text. Download the searchable PDF, or the words as a .txt file.'],
    notes: ['The pages look the same afterwards. The text is added invisibly on top, so you can search and copy it.', 'Languages: English, Urdu, Arabic, Hindi, Bengali, Persian, Spanish, French, German, Italian, Portuguese, Dutch, Polish, Russian, Ukrainian, Turkish, Chinese (Simplified and Traditional), Japanese, Korean, Vietnamese and Indonesian.', 'The first time you use a language, its data (2 to 15 MB) is downloaded to your browser. Your document isn’t sent anywhere.'],
    qa: [['How do I copy Urdu text from a scanned PDF?', 'Choose Urdu as the language and run it, then copy from the text shown or the .txt file. Check the result closely: flowing Nastaliq script is harder to read than plain printed letters.'], ['How do I get better results?', 'Use a sharp, upright scan with dark text on a light page. Around 300 dpi is a good target. Turn sideways pages with Rotate first.'], ['Can it read handwriting?', 'Not reliably. It’s made for printed text.'], ['Why can’t I select text in my PDF?', 'The pages are pictures of text, which is what a scanner makes. OCR adds the words back.']],
  },
  compare: {
    h1: 'Compare two PDF files', title: 'Compare two PDFs and see text changes',
    meta: 'See every word added or removed between two versions of a PDF, marked side by side. It runs in your browser, no upload.',
    steps: ['Choose the earlier version and the newer version.', 'Removed words are marked red on the left. Added words are marked green on the right.', 'Step through the changes with Next and Previous, or click one in the list.'],
    notes: ['It compares text only. Changed pictures, colours and layout aren’t reported.', 'Scans need OCR first, because they contain no text to compare.', 'The list shows the first 500 changes.'],
    qa: [['Can I use it to check a contract revision?', 'Yes. It shows exactly which words changed. To get an explanation of what a change means, try Contract check, which uses AI.'], ['I put the files in the wrong way round. What now?', 'Press Swap sides.']],
  },
  watermark: {
    h1: 'Add a watermark to a PDF', title: 'Add a watermark to a PDF, free',
    meta: 'Stamp text or a logo on every page of a PDF. Set its size, angle, strength and colour with a live preview. No upload.',
    steps: ['Choose a PDF.', 'Type your text, such as CONFIDENTIAL or DRAFT, or choose a picture.', 'Adjust the size, angle and strength while the preview updates, then press Add watermark.'],
    notes: ['The watermark goes on every page.', 'Tick “Repeat across the page” to tile it, which makes it harder to crop out.', 'A picture with a transparent background, such as a PNG logo, works best.'],
    qa: [['Can somebody remove the watermark?', 'With the right software, yes. It discourages copying but doesn’t prevent it.'], ['Can I watermark just one page?', 'Not directly. Extract that page, add the watermark, then put it back with Organize pages.']],
  },
  'page-numbers': {
    h1: 'Add page numbers to a PDF', title: 'Add page numbers to a PDF, free',
    meta: 'Number PDF pages in nine positions and five styles, from any starting number, with the first page left blank if you like.',
    steps: ['Choose a PDF.', 'Pick the position, style, font and size. The preview shows the result.', 'Press Add page numbers and download the PDF.'],
    notes: ['Styles include 1, Page 1, 1 / 12 and Page 1 of 12.', 'Start at any number, which helps when a document continues another one.', '“Leave the first page unnumbered” suits documents with a cover.'],
    qa: [['Can I change numbers that are already on the pages?', 'New numbers are added on top. Cover the old ones first with White out in Edit PDF.'], ['Can I number several PDFs as one document?', 'Merge them first, then add the numbers.']],
  },
  'header-footer': {
    h1: 'Add a header and footer to a PDF', title: 'Add a header and footer to a PDF, free',
    meta: 'Put a title, date, file name or page number at the top and bottom of every PDF page, in six positions. No upload.',
    steps: ['Choose a PDF.', 'Type into any of the six positions: left, centre or right, at the top or bottom.', 'Press Add header and footer and download the PDF.'],
    notes: ['Use {page}, {total}, {date} and {filename}, and they’re filled in for you.', 'You can skip the first page, set the text size and choose a colour.', 'The text is placed over the page, so check the preview if your pages have narrow margins.'],
    qa: [['How do I write “Page 2 of 10”?', 'Type Page {page} of {total} in the position you want.'], ['I only need page numbers. Is there a quicker way?', 'Yes, Page numbers has ready-made styles.']],
  },
  crop: {
    h1: 'Crop PDF pages', title: 'Crop PDF pages online, free',
    meta: 'Trim margins from a PDF by dragging a box, or type how much to cut from each side, for one page or all of them. No upload.',
    steps: ['Choose a PDF.', 'Drag a box around the part you want to keep and pull its corners to adjust it.', 'Choose whether to crop every page the same way, then press Crop PDF.'],
    notes: ['You can type an exact percentage to trim from each side.', 'Cropping hides the edges but doesn’t delete them. Use Redact PDF to remove something private.', 'Text stays selectable.'],
    qa: [['Can each page have a different crop?', 'Yes. Untick “Crop all pages the same way” and crop one page, then open the result again for the next.'], ['Does cropping make the file smaller?', 'No, because the hidden edges are still in the file. Use Compress PDF for that.']],
  },
  'resize-pages': {
    h1: 'Resize PDF pages', title: 'Resize PDF pages to A4 or Letter, free',
    meta: 'Change every page of a PDF to A4, Letter, Legal, A3, A5 or your own size in millimetres. Text stays sharp. No upload.',
    steps: ['Choose a PDF.', 'Pick a paper size, or Custom to type a width and height in millimetres.', 'Choose whether content scales to fit, keeps its size or stretches, then press Resize pages.'],
    notes: ['Scale to fit keeps the proportions and centres the content, so you may see wider margins.', 'Landscape pages can stay landscape.', 'Links and form fields aren’t kept, so do this before adding them.'],
    qa: [['How do I convert a Letter PDF to A4?', 'Choose A4 and leave the content on Scale to fit. Nothing is cut off.'], ['Will this make my file smaller?', 'No. This changes the paper size, not the file size. Use Compress PDF to shrink the file.']],
  },
  'grayscale-pdf': {
    h1: 'Convert a PDF to black and white', title: 'Convert PDF to black and white or grayscale',
    meta: 'Turn a colour PDF into shades of grey or pure black and white to save ink. It runs in your browser with no upload.',
    steps: ['Choose a PDF.', 'Pick Shades of grey, or Pure black and white and set how dark it should be.', 'Press Convert to black and white and download the PDF.'],
    notes: ['Pages are saved as images, so the text won’t be selectable afterwards.', 'Shades of grey suits photos. Pure black and white suits text, forms and faint scans.', 'Keep the original if you need to search it or copy from it.'],
    qa: [['How do I make the text selectable again?', 'Run OCR PDF on the black and white copy.'], ['My scan has a grey background. Can I clean it up?', 'Try Pure black and white and move the Darkness slider until the background disappears.']],
  },
  metadata: {
    h1: 'Edit or remove PDF metadata', title: 'Edit or remove PDF metadata, free',
    meta: 'See and change a PDF’s title and author, or remove all hidden details, comments, attached files and scripts at once. No upload.',
    steps: ['Choose a PDF to see the details stored in it.', 'Change any of them and press Save details, or press Remove all hidden details.', 'Read what was removed, then download the PDF.'],
    notes: ['These details often include the author’s name and the program that made the file.', 'The title here is what many readers and browsers show in the window or tab.', 'Removing everything takes out the title, author, comments, attached files, scripts, earlier versions and camera details inside photos.', 'Comments include highlights, notes and text boxes added on top of a page. What’s written on the page itself stays, and so do form entries, links and bookmarks.'],
    qa: [['Why remove metadata before sharing a PDF?', 'It can reveal a name or company you didn’t mean to share.'], ['Does it remove comments and hidden text?', '“Remove all hidden details” takes out comments. It doesn’t look for hidden text or black out private words. Use Redact PDF for that.']],
  },

  // ---------------------------------------------------------------- from pdf
  'pdf-to-docx': {
    h1: 'Convert PDF to Word', title: 'PDF to Word converter, free (.docx)',
    meta: 'Turn a PDF into an editable Word document with its headings, lists, tables and pictures. It runs in your browser with no upload.',
    steps: ['Choose a PDF.', 'Press Convert to Word.', 'Download the .docx and open it in Word, Google Docs or LibreOffice.'],
    notes: ['Headings, lists, tables, bold and italics are rebuilt as real Word formatting.', 'Pictures are placed close to where they were, between the same paragraphs. Charts and drawings made of lines aren’t carried over, nor is a picture that fills the page behind the text.', 'It’s made for editing the words, not for an exact copy of the page design.'],
    qa: [['Can I convert a scanned PDF to Word?', 'Run OCR PDF first, then convert the searchable copy.'], ['Why does the layout look different?', 'A PDF stores where each letter sits, not what is a paragraph or a table. That structure is worked out again, so complex pages may need tidying.']],
  },
  'pdf-to-xlsx': {
    h1: 'Convert PDF to Excel', title: 'PDF to Excel converter, free (.xlsx)',
    meta: 'Pull tables out of a PDF into an Excel file, with one sheet per page or everything on one sheet. No upload needed.',
    steps: ['Choose a PDF with tables in it.', 'Pick one sheet per page, or all pages on one sheet.', 'Press Convert to Excel and download the .xlsx file.'],
    notes: ['Amounts such as $4,800 become real numbers, so you can add them up.', 'Codes such as 007 stay as text and keep their zeros.', 'Columns are worked out from where the text sits, so check the result, especially with merged cells.'],
    qa: [['Can it read a scanned table?', 'Not directly. Run OCR PDF first, then check the numbers with care.'], ['Can I open the file in Google Sheets?', 'Yes. Google Sheets and LibreOffice both open .xlsx files.']],
  },
  'pdf-to-pptx': {
    h1: 'Convert PDF to PowerPoint', title: 'PDF to PowerPoint converter, free (.pptx)',
    meta: 'Turn each PDF page into a PowerPoint slide, as an exact picture or as editable text. Free, in your browser, no upload.',
    steps: ['Choose a PDF.', 'Pick Exact pictures or Editable text.', 'Press Convert to PowerPoint and download the .pptx file.'],
    notes: ['Exact pictures look just like the PDF, but the words can’t be edited.', 'Editable text gives you text boxes, without pictures or backgrounds.', 'Slides take the size of the first page.'],
    qa: [['Which option should I pick?', 'Exact pictures for presenting, Editable text for reusing the words.'], ['Can I get both the look and editable text?', 'Not in one file. Make both versions and copy what you need between them.']],
  },
  'pdf-to-images': {
    h1: 'Convert PDF to JPG, PNG or WebP', title: 'PDF to JPG or PNG converter, free',
    meta: 'Save PDF pages as JPG, PNG or WebP images at up to 300 dpi. Convert every page or only the ones you type. No upload.',
    steps: ['Choose a PDF.', 'Pick JPG, PNG or WebP, and a quality: Screen, Good or Print.', 'Type the pages you want, or leave it empty for all, then press Convert to images.'],
    notes: ['The quality levels are 96, 150 and 300 dpi. Very large pages are scaled down to fit in memory.', 'JPG suits photos. PNG keeps text and line art crisp.', 'Several images download together as a ZIP.'],
    qa: [['How do I turn just one page into a JPG?', 'Type its number in the Pages box, for example 3.'], ['How do I get the photos inside a PDF instead of whole pages?', 'Use Extract images, which saves each picture on its own.']],
  },
  'extract-images': {
    h1: 'Extract images from a PDF', title: 'Extract images from a PDF, free',
    meta: 'Save the pictures inside a PDF as separate PNG files at their stored size. Tiny icons can be skipped. No upload.',
    steps: ['Choose a PDF.', 'Set the smallest size you care about, to skip icons and lines.', 'Press Find images and download them one by one or as a ZIP.'],
    notes: ['Pictures are saved as PNG at the size stored in the PDF, not the size shown on the page.', 'A logo repeated on every page is saved once.', 'Charts and drawings made of lines aren’t pictures, so they won’t appear.'],
    qa: [['Why were no images found?', 'What you see may be a drawing rather than a picture. Use PDF to image to save the whole page.'], ['Can I get images from a scanned PDF?', 'Yes. Each scanned page is usually one big picture, so you’ll get one image per page.']],
  },
  'pdf-to-txt': {
    h1: 'Convert PDF to text', title: 'PDF to text converter, free (.txt)',
    meta: 'Get the plain text out of a PDF as a .txt file or copy it straight away. It runs in your browser, with no upload.',
    steps: ['Choose a PDF.', 'Tick the box if you want a mark where each page starts.', 'Press Get the text, then copy it or download the .txt file.'],
    notes: ['Fonts, colours and pictures are left out. You get only the words.', 'You also see the word count.', 'Scans have no text inside, so run OCR PDF on them first.'],
    qa: [['How do I keep headings and tables?', 'Use PDF to Markdown or PDF to Word instead.'], ['How do I count the words in a PDF?', 'Convert it here. The word count appears with the result.']],
  },
  'pdf-to-markdown': {
    h1: 'Convert PDF to Markdown', title: 'PDF to Markdown converter, free (.md)',
    meta: 'Convert a PDF to clean Markdown with headings, lists and tables, for Obsidian, Notion, GitHub or AI tools. No upload.',
    steps: ['Choose a PDF.', 'Press Convert to Markdown.', 'Copy the Markdown, or download it as a .md file.'],
    notes: ['Headings get #, ## or ### based on their size in the PDF.', 'Tables become Markdown tables, which Obsidian, GitHub and Notion can show.', 'Pictures aren’t included. Get them with Extract images.'],
    qa: [['Why use Markdown with ChatGPT, Claude or other AI tools?', 'It’s plain text that still shows what is a heading, a list or a table, so the structure isn’t lost when you paste it.'], ['Can I use the file in Obsidian?', 'Yes. Save the .md file into your vault folder and it appears as a note.'], ['Does it work on scanned PDFs?', 'Run OCR PDF first, then convert the searchable copy.'], ['Why is a heading or table wrong?', 'PDFs don’t say what is a heading or a table, so it’s judged from size and position. Unusual layouts may need a quick fix by hand.']],
  },
  'pdf-to-html': {
    h1: 'Convert PDF to HTML', title: 'PDF to HTML converter, free',
    meta: 'Turn a PDF into one tidy HTML page with real headings, lists and tables that reads well on a phone. No upload.',
    steps: ['Choose a PDF.', 'Press Convert to HTML.', 'Download the .html file and open it in any browser.'],
    notes: ['You get one file with its styles inside.', 'Text reflows to fit the screen, and follows the reader’s light or dark setting.', 'Pictures and the exact page layout aren’t kept.'],
    qa: [['Can I put the page on my website?', 'Yes. It’s ordinary HTML that you can edit and publish.'], ['Why doesn’t it look like the PDF?', 'It’s built for reading on any screen. To keep the exact look, use PDF to image.']],
  },
  'pdf-to-epub': {
    h1: 'Convert PDF to EPUB', title: 'PDF to EPUB converter, free',
    meta: 'Turn a PDF into an EPUB e-book whose text resizes to fit your e-reader or phone. Set the title and author. No upload.',
    steps: ['Choose a PDF.', 'Check the book title and add an author.', 'Press Convert to EPUB and download the e-book.'],
    notes: ['The text reflows, so you can change its size on your reader.', 'Pictures aren’t included, so it suits novels, essays and reports better than illustrated books.', 'Scans need OCR first.'],
    qa: [['Can I read it on a Kindle?', 'Yes. Amazon’s Send to Kindle accepts EPUB files. Kobo, Apple Books and most reading apps open them directly.'], ['Why is EPUB better than PDF on a small screen?', 'A PDF page has a fixed size, so you have to zoom. EPUB text wraps to fit.']],
  },

  // ---------------------------------------------------------------- to pdf
  'image-to-pdf': {
    h1: 'Convert JPG and other images to PDF', title: 'JPG to PDF: images to one PDF, free',
    meta: 'Combine JPG, PNG, WebP, GIF, BMP or AVIF images into one PDF. Choose page size and margins. Your photos aren’t uploaded.',
    steps: ['Choose your images, or drop them on the page together.', 'Drag them into order, then pick a page size and margins.', 'Press Create PDF and download it.'],
    notes: ['Each image gets its own page.', '“Same as each image” makes the page fit the picture, with no white border.', 'Photos taken sideways on a phone are turned the right way up.'],
    qa: [['Can I use HEIC photos from an iPhone?', 'Not directly. Save or export them as JPG first.'], ['How do I turn photos of documents into searchable text?', 'Make the PDF here, then run OCR PDF on it.']],
  },
  'docx-to-pdf': {
    h1: 'Convert Word to PDF', title: 'Word to PDF converter, free (.docx)',
    meta: 'Convert .docx files to PDF with selectable text. Headings, lists, tables and pictures are kept. No upload, no Word needed.',
    steps: ['Choose one or more .docx files.', 'Pick the paper size, orientation and margins.', 'Press Convert to PDF and download the result.'],
    notes: ['Headings, lists, tables and pictures are kept.', 'Columns, headers, footers and exact fonts aren’t, so pages may break in different places.', 'If you have Word and need a perfect match, use its own Save as PDF.'],
    qa: [['Can I convert an old .doc file?', 'Open it in Word, Google Docs or LibreOffice, save it as .docx, then convert it here.'], ['Is my document uploaded?', 'No. It’s read and converted inside your browser.']],
  },
  'excel-to-pdf': {
    h1: 'Convert Excel to PDF', title: 'Excel to PDF converter, free (XLSX, XLS, ODS)',
    meta: 'Turn XLSX, XLS or ODS spreadsheets into a PDF with neat tables, one section per sheet. Runs in your browser, no upload.',
    steps: ['Choose one or more spreadsheets.', 'Pick the paper and orientation, and say whether the first row is a heading.', 'Press Convert to PDF and download it.'],
    notes: ['Every visible sheet is included and starts on a new page. Hidden sheets are left out.', 'Wide tables turn sideways automatically and shrink to fit the page.', 'Charts and cell colours aren’t carried over. You get the data as a clean table.'],
    qa: [['How do I stop columns being cut off?', 'You don’t need to do anything. Tables too wide for the paper are scaled down to fit. A3 or Landscape keeps the text larger.'], ['Can I convert only one sheet?', 'Hide the other sheets in your spreadsheet first, then save and convert it.']],
  },
  'pptx-to-pdf': {
    h1: 'Convert PowerPoint to PDF', title: 'PowerPoint to PDF converter, free (.pptx)',
    meta: 'Convert .pptx slides to PDF, one page per slide, with text, shapes, tables and pictures in place. No upload.',
    steps: ['Choose one or more .pptx files.', 'Press Convert to PDF.', 'Download the PDF and check each slide.'],
    notes: ['Text, shapes, tables and pictures are kept in position.', 'Charts, SmartArt and animations aren’t drawn.', 'For slides full of charts, PowerPoint’s own Save as PDF is the better choice.'],
    qa: [['Can I convert an old .ppt file?', 'Save it as .pptx in PowerPoint, Google Slides or LibreOffice first.'], ['How do I print several slides on one page?', 'Convert the slides here, then use Pages per sheet.']],
  },
  'html-to-pdf': {
    h1: 'Convert HTML to PDF', title: 'HTML to PDF converter, free',
    meta: 'Paste HTML or open a saved page and get a PDF with selectable text and your styles. Runs in your browser. Scripts never run.',
    steps: ['Paste your HTML, or choose an .html file.', 'Pick the paper size, orientation and margins.', 'Press Convert to PDF and download it.'],
    notes: ['Styles written inside the page are kept. Scripts are never run.', 'It takes HTML code or a file, not a web address.', 'If the HTML links to pictures or stylesheets on other sites, your browser fetches them from there.'],
    qa: [['How do I save a web page as a PDF?', 'For a live page, your browser’s Print, then Save as PDF is simplest. Use this for HTML you wrote or saved.'], ['Can I use it for invoices?', 'Yes. Press “Try an example invoice” for a layout to start from.']],
  },
  'markdown-to-pdf': {
    h1: 'Convert Markdown to PDF', title: 'Markdown to PDF converter, free (.md)',
    meta: 'Turn .md files into a clean, formatted PDF with headings, lists, tables and code blocks. Runs in your browser, no upload.',
    steps: ['Choose one or more .md files.', 'Pick the paper size, orientation and margins.', 'Press Convert to PDF and download it.'],
    notes: ['It supports GitHub-style Markdown, including tables.', 'The text in the PDF is real text that you can search and copy.', 'Pictures stored beside your .md file can’t be found, because the browser only sees the file you chose.'],
    qa: [['Can I convert Obsidian or Notion notes?', 'Yes. Obsidian notes are already .md files, and Notion can export pages as Markdown.'], ['Can I convert several notes at once?', 'Yes. Each becomes its own PDF. Join them afterwards with Merge PDF.']],
  },
  'txt-to-pdf': {
    h1: 'Convert text to PDF', title: 'Text to PDF converter, free (.txt)',
    meta: 'Turn .txt and .log files into a PDF in any language. Choose paper, margins and a fixed-width font. No upload.',
    steps: ['Choose one or more .txt or .log files.', 'Pick the paper and margins. Tick the box for a fixed-width font if the text is lined up with spaces.', 'Press Convert to PDF and download it.'],
    notes: ['Line breaks and spacing stay as they are in your file.', 'The fixed-width font keeps logs, code and simple tables lined up.', 'Urdu, Arabic and other right-to-left text runs in the right direction.'],
    qa: [['Can I add headings or bold text?', 'Plain text has no formatting. Write it as Markdown and use Markdown to PDF.'], ['Can I convert several files into one PDF?', 'Each file becomes its own PDF. Join them afterwards with Merge PDF.']],
  },
  'csv-to-pdf': {
    h1: 'Convert CSV to PDF', title: 'CSV to PDF table converter, free',
    meta: 'Turn a CSV or TSV file into a PDF table that’s ready to print. Wide tables turn sideways and fit the page. No upload.',
    steps: ['Choose one or more .csv or .tsv files.', 'Pick the paper, and say whether the first row is a heading.', 'Press Convert to PDF and download the table.'],
    notes: ['Tables with more than seven columns are turned sideways automatically.', 'Numbers line up on the right, as in a spreadsheet.', 'Empty rows are skipped.'],
    qa: [['Why does my CSV look broken in Excel but fine here?', 'Excel guesses the separator and the character set, and sometimes gets them wrong. Here the separator is detected and the text is read as UTF-8.'], ['Can I choose which columns to include?', 'Not here. Remove the columns in a spreadsheet first.']],
  },
  'json-to-pdf': {
    h1: 'Convert JSON or XML to PDF', title: 'JSON to PDF and XML to PDF converter, free',
    meta: 'Paste JSON or XML, or open a file, and get a readable PDF table with your own title. Your data stays in your browser.',
    steps: ['Paste your JSON or XML, or choose a file.', 'Give the report a title and pick the paper.', 'Press Create report and download the PDF.'],
    notes: ['A list of records becomes a table with one column for each field.', 'A single object becomes a two-column list of fields and values.', 'Deeply nested values are printed as JSON inside their cell.'],
    qa: [['What if my JSON has a mistake in it?', 'You’ll see a message saying what’s wrong, so you can fix it and try again.'], ['Is it safe to paste private data?', 'It’s turned into a PDF inside your browser and isn’t sent anywhere.']],
  },
  'epub-to-pdf': {
    h1: 'Convert EPUB to PDF', title: 'EPUB to PDF converter, free',
    meta: 'Turn an EPUB e-book into a PDF with its pictures, in A5, A4 or another paper size. Runs in your browser, no upload.',
    steps: ['Choose one or more EPUB books.', 'Pick a paper size. A5 is close to a paperback.', 'Press Convert to PDF and download it.'],
    notes: ['Pictures are kept, and each section starts on a new page.', 'The book’s own fonts and styling are replaced with a plain, readable layout.', 'Copy-protected (DRM) books can’t be converted.'],
    qa: [['Why won’t my bought e-book convert?', 'Many shops sell books with copy protection, which only their own apps can open. Books without DRM convert normally.'], ['How do I print it as a booklet?', 'Convert it to A5, then choose Booklet in Pages per sheet.']],
  },
  'svg-pdf': {
    h1: 'Convert SVG to PDF, or PDF to SVG', title: 'SVG to PDF and PDF to SVG converter, free',
    meta: 'Convert SVG drawings to PDF, or save each PDF page as an SVG with its letters as outlines. No upload.',
    steps: ['Choose SVG files, PDFs or both.', 'Press Convert.', 'Download the PDF, or one SVG for each PDF page.'],
    notes: ['Several SVG files are combined into one PDF.', 'When going from PDF to SVG, letters become outlines, so the drawing looks right without the fonts installed.', 'Because of that, text in the SVG can’t be edited as words.'],
    qa: [['Can I open the SVG in Illustrator, Inkscape or Figma?', 'Yes. SVG is a standard format that all three can import.'], ['Can I change the words in the SVG?', 'Not as text, because they’re shapes. To edit wording, start from the original file or use PDF to Word.']],
  },

  // ---------------------------------------------------------------- secure
  sign: {
    h1: 'Sign a PDF', title: 'Sign PDF online, free, with no upload',
    meta: 'Draw, type or upload your signature and place it on a PDF. Add dates and ticks. Your document isn’t uploaded.',
    steps: ['Choose a PDF and press Add signature.', 'Draw it, type your name, or upload a photo of your signature.', 'Drag it into place, add a date or tick if needed, then press Finish and sign.'],
    notes: ['With a photo, the paper background can be removed so only the ink shows.', 'You can place the signature again, or put it on every page at once.', 'This puts a picture of your signature on the page. It isn’t a certificate-based digital signature.'],
    qa: [['Is a signature like this legally valid?', 'Many everyday agreements accept a simple electronic signature, but the rules depend on the country and the document. For anything important, ask whoever needs the document what they accept.'], ['Can I send it to someone else to sign?', 'There’s no sending here. Sign it, download it and email it yourself. They can open it on this page and add theirs.']],
  },
  redact: {
    h1: 'Redact a PDF', title: 'Redact PDF without uploading it, free',
    meta: 'Black out private details in a PDF and remove the text underneath, not just cover it. It runs in your browser, no upload.',
    steps: ['Choose a PDF, or several to work through together.', 'Drag over anything private, or search for a name or phrase. Emails, phone, card, bank, passport and ID numbers and dates of birth can be suggested for you.', 'Check every page and remove or add marks, then press Redact PDF and download the new file.'],
    notes: ['Each marked page is turned into an image, so nothing is left under the black boxes. You can have the finished pages read with OCR to make their text searchable again.', 'Comments, links, attached files, scripts, bookmarks and hidden details are taken out of the whole file. Form entries become ordinary page text.', 'Before you can download, the finished file is searched for the words you marked. If one is still there, you’re told where.', 'With several files, you check each one, then download those that passed as one ZIP. You can also get a report, as a PDF or CSV, that leaves out the private words.', 'Automatic marking can miss things, so read through the pages yourself before saving.'],
    qa: [['Why isn’t a black box in a PDF editor enough?', 'A drawn box only sits on top. The words are still in the file and can often be copied out. Here, the marked page is rebuilt without them.'], ['Can I redact a scanned PDF?', 'Yes, by dragging boxes. Search only works if the PDF has real text, so for a scan run OCR PDF first or mark it by hand.'], ['Can I redact a signed PDF?', 'Yes, but any change to a signed PDF makes its digital signature invalid. You’ll see a warning first.'], ['Can I save the names I redact often?', 'Yes. Save them as a list and use it on any file. Lists stay in this browser, so other people who use it can see them.'], ['Does it work without a connection?', 'Yes. Once the page says “Ready to use offline”, you can disconnect and redact. Only the searchable text option needs a connection, the first time you use a language.'], ['Is my document sent to a server?', 'No. It’s opened, marked and saved inside your browser.'], ['Can I undo a redaction later?', 'Not in the saved file. Keep your original somewhere safe.']],
  },
  'check-redaction': {
    h1: 'Check a redacted PDF', title: 'Check a redacted PDF for hidden text, free',
    meta: 'See whether a redacted PDF still holds text under its black boxes, or comments, attachments and hidden details. No upload.',
    steps: ['Choose a PDF that has been redacted, by you or by someone else.', 'Read what was found, page by page.', 'If something is wrong, press Open in Redact PDF to remove it properly.'],
    notes: ['It looks for text under black boxes and dark highlights, text that can’t be seen, comments, form entries, attached files, scripts, bookmarks and hidden details.', 'Not everything it lists is a mistake. A title or a comment may be harmless, so read each one and decide.', 'It checks how the file is built, not what the words mean. A name nobody covered won’t be reported.', 'The document is only read. Nothing in it is changed.'],
    qa: [['If nothing is found, is the PDF safe to share?', 'Not necessarily. It means none of these common problems were found. Read every page yourself before you share it.'], ['How can text be under a black box?', 'Many programs draw a box on top of the page and leave the words in the file. Selecting and copying that area can bring them back.'], ['Can it check a scanned PDF?', 'Partly. It can find a box laid over a scan, and searchable text left behind it. It can’t read the picture itself.'], ['Is my document sent to a server?', 'No. It’s checked inside your browser.']],
  },
  protect: {
    h1: 'Password protect a PDF', title: 'Password protect a PDF, free',
    meta: 'Lock a PDF with a password using AES-256 encryption, and choose whether printing and copying are allowed. No upload.',
    steps: ['Choose a PDF.', 'Type a password twice, and pick what readers may do.', 'Press Add password and download the protected copy.'],
    notes: ['The password can’t be recovered, by you or by this site. Keep it somewhere safe.', 'The file is encrypted with AES-256.', 'Limits on printing and copying are requests that PDF readers are meant to respect. The password itself is what keeps people out.'],
    qa: [['How do I choose a good password?', 'Use a long one, such as four or more random words, and don’t reuse it elsewhere.'], ['How should I send the password?', 'Separately from the file. If you email the PDF, send the password by phone or message.']],
  },
  unlock: {
    h1: 'Remove a password from a PDF', title: 'Unlock PDF: remove a password you know',
    meta: 'Remove the password from a PDF you can already open, so it stops asking every time. It runs in your browser, no upload.',
    steps: ['Choose the protected PDF.', 'Type its password.', 'Press Unlock PDF and download a copy without one.'],
    notes: ['You need to know the password. This doesn’t guess or crack it.', 'Your password isn’t sent anywhere. The file is unlocked on your device.', 'The original stays protected. You get a new, open copy.'],
    qa: [['I forgot the password. Can you open my PDF?', 'No. Ask whoever sent it. For bank statements and payslips, the email often explains how the password is made up.'], ['Why do other tools here ask me to unlock first?', 'They can’t read an encrypted file. Unlock it, make your changes, then add a password again.']],
  },
  'flatten-pdf': {
    h1: 'Flatten a PDF', title: 'Flatten PDF forms and comments, free',
    meta: 'Make form answers and comments a permanent part of the page, so they print properly and can’t be changed. No upload.',
    steps: ['Choose one or more PDFs.', 'Press Flatten PDF.', 'Download the flattened files.'],
    notes: ['Fields stop being editable, but the answers stay visible.', 'Links still work, and normal text stays selectable.', 'You can’t reverse it, so keep the original if you may need to change an answer.'],
    qa: [['When should I flatten a PDF?', 'Before sending a finished form, or when answers or notes vanish when somebody else prints or opens the file.'], ['Is flattening the same as protecting?', 'No. Anyone can still open the file and draw on it. Add a password to control who can open it.']],
  },
  'pdf-to-pdfa': {
    h1: 'Convert PDF to PDF/A', title: 'PDF to PDF/A converter, free, no upload',
    meta: 'Create a PDF/A-2b copy of a PDF for long-term archiving, without uploading it. See what changes and how to check it.',
    steps: ['Choose a PDF.', 'Check the title and add an author if you like.', 'Press Create PDF/A, download the copy, and check it if an authority requires it.'],
    notes: ['The result follows PDF/A-2b, the level concerned with keeping the look of the pages.', 'If the PDF uses fonts it doesn’t contain, pages are saved as images, because PDF/A doesn’t allow outside fonts. You’ll be told when that happens.', 'Scripts and attachments are removed, and form answers become part of the page, as an archive copy can’t depend on them.'],
    qa: [['What is PDF/A?', 'A version of PDF made for archiving. Everything needed to show the pages is inside the file, so it should look the same in many years’ time.'], ['How do I check that the file is valid PDF/A?', 'Open it in veraPDF, a free validator. Do this if a court, university or government office asked for PDF/A.'], ['Can I convert a scanned PDF?', 'Yes. Run OCR PDF first if you also want the text to be searchable.'], ['Does the quality drop?', 'Normally not, because pages are kept as they are. If they have to be saved as images, that’s done at 220 dpi and the text is no longer selectable.']],
  },

  // ---------------------------------------------------------------- ai
  chat: {
    h1: 'Chat with a PDF', title: 'Chat with a PDF using AI, free',
    meta: 'Ask questions about a PDF and get answers with page numbers you can check. Uses Google Gemini. No account needed.',
    steps: ['Choose a PDF. Its text is sent to Google Gemini.', 'Ask a question, or start with a suggested one, such as a five-point summary.', 'Click a page number in the answer to see where it came from.'],
    notes: ['Answers can be wrong. Use the page numbers to check anything that matters.', 'About 400,000 characters can be read at once. With a longer document, you’re told how much was read.', 'You can ask in your own language, whatever language the PDF is in.'],
    qa: [['Is my PDF uploaded?', 'The file itself stays on your device. Its text, its name and your questions are sent through this site to Google Gemini. Mittenfold doesn’t store them.'], ['Can I chat with a scanned PDF?', 'Run OCR PDF first, so there’s text to read.']],
  },
  workspace: {
    h1: 'Chat with several PDFs at once', title: 'Chat with multiple PDFs using AI, free',
    meta: 'Ask one question across up to 20 PDFs. Each answer names the file and page it came from. Uses Google Gemini, no account.',
    steps: ['Choose up to 20 PDFs. Their text is sent to Google Gemini.', 'Ask how they differ, whether they disagree, or for a comparison table.', 'Click a source in the answer to open that file at that page.'],
    notes: ['All the documents share one limit of about 400,000 characters. If they go over it, you’re told how much was read.', 'You can add or remove files during the conversation.', 'Answers can be wrong, so check the cited pages.'],
    qa: [['What is this good for?', 'Comparing quotes, checking reports against each other, or finding which of many files mentions something.'], ['How is it different from Compare PDFs?', 'Compare PDFs shows exact word changes between two versions and doesn’t use AI. This answers questions about the meaning.']],
  },
  translate: {
    h1: 'Translate a PDF', title: 'Translate a PDF online with AI, free',
    meta: 'Translate a PDF into 28 languages, including Urdu, Arabic and Spanish. Read it beside the original and download a new PDF.',
    steps: ['Choose a PDF. Its text is sent to Google Gemini.', 'Pick the language to translate into and press Translate.', 'Read it beside the original, copy it or download it as a new PDF.'],
    notes: ['The words and headings are translated, but the original layout and pictures aren’t kept.', 'Urdu, Arabic, Persian, Hebrew, Pashto and Sindhi are set right to left.', 'Very long documents need splitting into parts of about 200 pages.'],
    qa: [['Can I use the translation for official purposes?', 'Offices that ask for a certified translation need one from a qualified translator. Use this to understand a document.'], ['Can it translate a scanned PDF?', 'Run OCR PDF first, choosing the language of the scan.']],
  },
  'contract-scanner': {
    h1: 'Check a contract for risky clauses', title: 'AI contract check: find risky clauses, free',
    meta: 'Get a first read of a PDF contract: risky clauses, why they matter and what to ask for. Uses Google Gemini. Not legal advice.',
    steps: ['Choose the contract, or both versions to see what changed. The text is sent to Google Gemini.', 'Say which side you’re on, such as the tenant or the supplier.', 'Press Check contract and read each point beside the quoted clause.'],
    notes: ['Each clause is marked High risk, Worth raising or Minor, with its page number.', 'You also get a list of fair terms and questions to take to a lawyer.', 'This is a quick first read by an AI and can miss things. It isn’t legal advice.'],
    qa: [['Should I still see a lawyer?', 'For anything that matters, yes. The list of questions can help you use their time well.'], ['Is a confidential contract safe to use here?', 'Its text is sent to Google Gemini, so check first whether you’re allowed to share it. To see changes without sending anything, use Compare PDFs.']],
  },
  'invoice-extractor': {
    h1: 'Convert a PDF invoice to Excel', title: 'PDF invoice to Excel with AI, free',
    meta: 'Read the supplier, lines, tax and total from up to 20 PDF invoices, correct anything, then download one Excel file. Uses AI.',
    steps: ['Choose one invoice, or up to 20. Their text is sent to Google Gemini when you press Read.', 'Check the lines and totals of each one on screen, and fix anything that was misread.', 'Download the Excel file. For a single invoice there’s CSV too.'],
    notes: ['You’re warned when the lines, tax and total don’t add up.', 'It reads the supplier, tax number, invoice number, dates, currency and every line.', 'Always check the numbers against the original.'],
    qa: [['Can it read a scanned or photographed invoice?', 'Run OCR PDF on it first, then open the searchable copy here.'], ['Can I process many invoices at once?', 'Yes, up to 20 at a time. You check each one, then get one Excel file with a summary sheet and a sheet of every item.']],
  },
  'study-ai': {
    h1: 'Make flashcards and a quiz from a PDF', title: 'AI flashcard and quiz maker from a PDF, free',
    meta: 'Turn lecture notes or a chapter into flashcards, a quiz and key points. Export the cards to Anki. Uses Google Gemini.',
    steps: ['Choose your notes or a chapter as a PDF. The text is sent to Google Gemini.', 'Pick a level and how many cards you want: 8, 12, 20 or 30.', 'Study the cards, take the quiz, or download the cards for Anki.'],
    notes: ['Quiz answers come with a short explanation.', 'One chapter at a time gives more useful cards than a whole book.', 'AI can make mistakes, so check surprising answers in your notes.'],
    qa: [['How do I get the cards into Anki?', 'Press For Anki to download a text file, then choose Import in Anki. The front and back are separated by a tab.'], ['Will my cards be saved here?', 'No. They’re gone when you close the page, so download them first.']],
  },
};
