# New tools: plan

Branch `new-tools`. The live version to go back to is `4af1391`. On that version all 257 tests passed (125 computer, 132 phone), and the build and lint were clean, so nothing was failing before this work.

Nothing is committed, pushed or published until the owner has checked it on the local site and said yes.

## Libraries

| Job | Choice | Why |
|---|---|---|
| TIFF reading | `utif2` 4.1 (MIT) | Reads every compression type asked for. Last updated in 2023, so our code checks the type first and names what it can't read. |
| Email reading | `postal-mime` 4.3 (MIT-0) and `dompurify` (already used) | Updated this month, no other packages. |
| Signatures | `pkijs` 4.0 and `asn1js` 4.1 (BSD-3) | Updated this autumn. Uses the browser's own cryptography. |
| MOBI and AZW3 | `@lingo-reader/mobi-parser` 0.4 (MIT) | Updated in November, 43 KB. |
| RTF | Our own reader | `rtf.js` was last updated in 2022, is a 2 MB download, and doesn't handle tables. |
| ODT and ODP | Our own reader | The files are ZIP and XML, which the app already opens for Word and EPUB. `webodf` is AGPL, so it's out. |
| Paper edges | Our own finder | `jscanify` needs OpenCV, about 14 MB on a phone, plus packages meant for servers. |

Nothing is AGPL or GPL. Everything is served from our own site and loads only when its tool is opened.

## Shared parts

Reused as they are: file picker, results and ZIP, progress and cancel, page view, error wording, text drawing in any script, HTML to PDF, the page copier, letter positions, form reading, AI route and limits.

Moved out so that new tools share them instead of copying: the file list (now with up and down buttons), the page thumbnail, the form drawn over a page.

Added once, for every new tool: a warning when a file is signed or very large, a list of files that failed, a check for letters no font on the device can draw, explicit related tools, and a background worker for heavy picture work.

## Tools

| Tool | How it works | Main risk, and the check |
|---|---|---|
| Bates numbering | Opens and counts every file first. Stamps each page as displayed. Extra space makes the page larger. | A gap or repeat. Read the text of every page of 25 mixed files. |
| Create a form | Real form fields. Fields already there are left alone unless edited. | Other PDF apps. Read back with a second PDF program and our own form tool. |
| Summarize | Same Gemini route, limits and notice as the others. Long files go in parts of whole pages, then are combined. | Skipped or invented pages. Page numbers are checked in code, and unread pages are named. |
| Add bookmarks | Reads and rewrites the outline. Existing positions are kept. | Split by chapter must read the result. |
| Split by size | Saves each part and measures it. | Every part is measured, and every page must appear once. |
| Split by text | Reads letters and their places. The plan is shown and can be changed. | 30 invoices, some with two pages. |
| Cut pages in half | Two copies of each page with different visible areas. | Rotated and cropped pages. |
| Mix pages | Works out the order, shows it, then saves. | Ten fronts and ten reversed backs. |
| Pages per sheet | Adds A4 or Letter, and right-to-left binding. | 8 and 10 page booklets. |
| Remove comments | Shares its code with "Remove all hidden details". | Nothing left anywhere in the file, not only on the page. |
| Straighten | Finds the tilt from the lines of text, then turns the content. | Within half a degree. Straight pages untouched. |
| Invert colours | A blend over the page, so text stays text. | Seen in two different PDF engines. |
| Overlay | Places one page on or behind another. | Letterhead behind ten pages. |
| TIFF | Black and white stays one bit per dot. | Every compression type, checked dot by dot. |
| Email | Cleaned, then laid out in a sealed frame that can't load anything. | No request and no script, checked on the network. |
| RTF, ODT, ODP | Turned into the same layout Word to PDF uses. | Files saved by real Word and PowerPoint. |
| Workflow | Runs the existing tools' own code, step by step. | No password stored. No file offered if a step failed. |
| Scan | Camera, edges, angle, shadows. | Needs a real iPhone and Android phone. |
| Signatures | Hash and signature checked separately. Reads only. | A changed file must never be called unchanged. |
| MOBI | Same page settings as EPUB to PDF. | Needs real books. Stays off the list until tried on some. |

## Rules that will not bend

- A file used in a browser tool never leaves the device. Every test fails if anything is sent.
- Passwords are never stored, not in a workflow and not in an exported file.
- The camera is allowed on the scan page only.
- A tool that isn't good enough stays out of the list, search, sitemap and count.

## Testing

Each tool gets automatic tests with made-up files: normal, one page, 200 pages, turned, mixed sizes, cropped, scan, locked, damaged and signed; English, accents, Urdu. Results are also opened in a second PDF engine (MuPDF). Then the whole old test set runs again, on computer and phone sizes, plus Firefox and WebKit.

Not possible on this computer, so the owner needs to try them: Acrobat Reader, macOS Preview, real Safari, a real iPhone and a real Android phone.
