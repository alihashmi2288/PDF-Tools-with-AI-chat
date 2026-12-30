/** Settings kept in this browser only, and never sent anywhere. Reading or writing can be refused, as in some private windows. */
export function readSaved<T>(key: string): T | null { try { return JSON.parse(localStorage.getItem(`mittenfold-${key}`) ?? 'null') as T | null; } catch { return null; } }
export function writeSaved(key: string, value: unknown): boolean {
  try { if (value === null) localStorage.removeItem(`mittenfold-${key}`); else localStorage.setItem(`mittenfold-${key}`, JSON.stringify(value)); return true; } catch { return false; }
}
