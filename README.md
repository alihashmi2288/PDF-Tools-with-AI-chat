# Mittenfold

Free PDF tools that run inside the browser: merge, split, compress, organize, edit, sign, redact, compare, OCR and convert. Files stay on the user's device. The six **Ask AI** tools are the exception: they send a document's text to Google Gemini.

**Use it: https://mittenfold.com/**

## Run it

Node.js 20 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:3000.

### Settings (`.env.local`)

| Name | Needed for |
|---|---|
| `GEMINI_API_KEY` | Ask AI tools. Keep it server-side: never give it a `NEXT_PUBLIC_` prefix, which would publish the key to every visitor. |
| `GEMINI_MODEL` | Optional. Tried first; if Google has retired it, the app falls back to `gemini-3.5-flash-lite`, then `gemini-flash-latest`. |
| `NEXT_PUBLIC_SITE_URL` | The public address, for canonical links and the sitemap. |

## How it's put together

- `src/lib/tools.ts`: the one list of tools. Menus, search, home page, sitemap and routes all come from it.
- `src/lib/copy.ts`: each tool page's title, description, steps, limits and answers. Keep it true to what the tool does.
- `src/lib/specs.ts`: options and behaviour for tools that follow "choose files, set options, run".
- `src/lib/engine/`: the PDF work itself, with no UI code.
- `src/components/tool/`: the shared tool screen, plus the page organizer, editor and signing, redaction and crop, compare, reader and forms.
- `src/components/ai/`, `src/app/api/`, `src/lib/server/ai.ts`: AI screens and the checked, rate-limited routes behind them.
- `scripts/copy-vendor.mjs`: copies the PDF and OCR runtimes into `public/vendor` before `dev` and `build`, so nothing is loaded from a CDN except OCR language data.

**To add a simple tool**, add an entry to `tools.ts`, one to `specs.ts` and one to `copy.ts`.

## Test it

```bash
npm run build
npm test
```

The suite uses installed Google Chrome, opens the files each tool produces, and checks what is inside them.

## Known limits

- PDF to Word carries pictures over, but not charts drawn with lines or pictures that fill the page behind text.
- PDF/A output follows PDF/A-2b, but check it with a validator such as veraPDF where certification matters.
- The AI rate limit is kept in memory per server. Put a shared limiter in front of a busy public site.
