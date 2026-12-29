# Mittenfold: three releases

Live version before this work: commit `395cb5c`, tagged `before-mittenfold`. To go back, promote that deployment in Vercel, or redeploy the tag.

## What was tested first

The version before this work passed 157 of 158 tests and the build. The other test timed out on a busy computer and passed on 52 repeats, so nothing was reliably failing.

## Causes, confirmed on the old version with made-up files

| Problem | What the old version did | Why |
|---|---|---|
| Comments left in | Name still in a comment and an email link on page 2 | Pages without marks were copied with their comments |
| Form entries missed | "Not found", so the file couldn't be redacted | Only page text was searched, and form entries aren't page text |
| Boxes off | Box started late or cut into the next words | Box position assumed every letter is equally wide |
| Split names missed | Name over two lines not marked | Each line was searched alone |
| Hidden data | Name still in 3 places inside the file | Page-level scripts and private data were copied along |
| Text outside the visible page | Name still in the file (not on the original list) | Cropped-off text was copied with the page |
| File size | 60 pages became 34 MB | Every page saved as a high-quality photo |
| Offline | Failed with the internet off | Parts were only fetched when first needed |

## Release 1: name and Redact

- [ ] Mittenfold everywhere, letter M logo, one address setting
- [ ] Redact: read exact letter positions, forms, comments, hidden data, patterns, final check, offline, size, searchable text

## Release 2: more redaction

- [ ] Many files at once, saved lists, report

## Release 3: other features

- [ ] Check a redacted PDF
- [ ] Remove all hidden details, compress to a size, many invoices, pictures in Word

## Waiting on the owner

- `mittenfold.com` isn't registered yet, so the address stays `pdf-kit-ai.vercel.app`. Once the domain is connected in Vercel, the site picks it up on the next deploy, and the redirects can be added.
- No support email was given, so the contact details on the About page are unchanged.
