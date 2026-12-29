# SEO plan for mittenfold.com (written when the address was pdf-kit-ai.vercel.app)

Audited 29 December 2026: 57 pages crawled, 8 specialist audits, Lighthouse, sitemap and index checks.

## Where the site stood

| Area | Result |
|---|---|
| Can Google crawl and index it? | Yes. All 57 pages load, canonicals are right, nothing is blocked |
| Sitemap | Valid and live, 57 URLs, listed in robots.txt |
| Lighthouse (phone) | SEO 100, accessibility 100, performance 73 to 93 |
| Content | Weak. Tool pages had about 45 words each |
| Structured data | On tool pages only, none on home or About |
| Links from other sites | None found. Normal for a new site |

## 1. In this change

| Fix | Why |
|---|---|
| Redacted, deleted and left-out pages could stay hidden inside a saved PDF | Privacy bug found during the audit |
| Steps, limits and answers on all 55 tool pages | Gives Google something to rank |
| Titles and headings in the words people search for | "Black and white" becomes "Convert a PDF to black and white" |
| Home heading says what the site is | The old one was a slogan only |
| Privacy page, fuller About page | Trust, and proof of the no-upload claim |
| Structured data on every page | Tells Google the site name, maker and page order |
| 1200 x 630 sharing image | Links look right on WhatsApp, LinkedIn and X |
| PDF engine loads on first touch, not during page load | The Merge page now loads about half the JavaScript (185 KB, was 370 KB) |
| Related tools vary by page | Better internal links |

## 2. Pages to focus on first

A new site can't win "merge PDF" or "compress PDF" yet. These are more realistic. This is judgement from search results; no search volumes were available.

| Page | Search to aim for |
|---|---|
| /tools/split-by-bookmarks | split PDF by bookmarks or chapters without Acrobat |
| /tools/ocr | Urdu OCR PDF, make a scanned PDF searchable |
| /tools/n-up | PDF booklet maker |
| /tools/pdf-to-pdfa | convert PDF to PDF/A without uploading |
| /tools/pdf-to-markdown | PDF to Markdown for Obsidian |
| /tools/redact | redact PDF without uploading |

## 3. For the owner

1. Add `https://mittenfold.com` in Search Console as a new property and submit `sitemap.xml`. The one sent before was for the old address.
2. Request indexing for the home page and the six pages above.
3. Link to the site from GitHub and LinkedIn.
4. Name: changed to Mittenfold on 29 December 2026, because "PDFKit" was already used by Apple and a popular code library.
5. Custom domain: done, mittenfold.com. Old links redirect to it.

### Basics checked again on 29 December 2026

All 59 pages load, each has its own title, description and one main heading, and there are no broken links. On a phone, Lighthouse gives 100 for SEO and accessibility, and 91 to 99 for speed (home, Redact, Compress). Added since the first audit: a "last changed" date for each page in the sitemap, and the new logo in the home page's structured data.

## 4. Later

- After 4 weeks, read Search Console: pages with impressions but few clicks need better titles.
- Check Urdu OCR quality on real scans before promoting it.
- List the site on tool directories, with an honest description.

## Skipped on purpose

- Local, maps, e-commerce and hreflang skills: the site isn't a shop, a local business or multi-language.
- Ahrefs, DataForSEO, Firecrawl, Profound, SE Ranking, Matomo and Bing: not connected, and not needed yet.
- FAQ markup and star ratings: Google no longer shows FAQ results, and there are no real reviews to mark up.
