/**
 * The three typefaces a page may be laid out in. They share their widths with the fonts built into every PDF reader,
 * so words end up exactly where the layout put them.
 */
export function plainFont(names: string): string {
  const list = names.toLowerCase().replace(/["']/g, '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!list.length || /^(inherit|initial|unset|revert)$/.test(list[0]) || list[0].startsWith('var(')) return names;
  for (const n of list) {
    if (/mono|courier|consol|menlo|typewriter|lucida console|fixed/.test(n)) return "'Courier New',monospace";
    if (/sans|arial|helvet|calibri|verdana|tahoma|segoe|roboto|aptos|trebuchet|gothic|inter|lato|system|noto (naskh|nastaliq)|jameel|open|ubuntu|futura|impact|comic/.test(n)) return 'Arial,sans-serif';
    if (/times|roman|serif|georgia|garamond|cambria|palatino|book|baskerville|century|constantia|didot|bodoni|minion|caslon|antiqua/.test(n)) return "'Times New Roman',serif";
  }
  return 'Arial,sans-serif';
}
/** The same, for every font named in a piece of CSS. */
export const plainFonts = (css: string) => css
  .replace(/(font-family\s*:\s*)([^;}!]+)/gi, (_, a: string, b: string) => a + plainFont(b))
  .replace(/(\bfont\s*:[^;}]*?[\d.]+(?:px|pt|em|rem|%|ex|pc)(?:\s*\/\s*[\d.]+[a-z%]*)?\s+)([^;}!]+)/gi, (_, a: string, b: string) => a + plainFont(b));
