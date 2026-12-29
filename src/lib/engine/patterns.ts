import type { Flow } from './letters';

/** Details that can be marked automatically. They are suggestions: a person has to check them. */
export interface Pattern { id: string; name: string; one: string; find: (f: Flow) => [number, number][] }

type Ok = (value: string, before: string, after: string) => boolean;
/** Matches a pattern. When it has a group, only the last group is marked, so a label such as "DOB" stays readable. */
const by = (rules: [RegExp, Ok?][]) => (f: Flow) => {
  const out: [number, number][] = [];
  for (const [re, ok] of rules) for (const m of f.text.matchAll(re)) {
    if (m.index >= f.own) continue; // judged by where the label starts, so a value on the next line still counts
    const v = m.at(-1) ?? m[0], end = m.index + m[0].length, start = m.length > 1 ? end - v.length : m.index;
    if (!ok || ok(v, f.text.slice(Math.max(0, start - 32), start), f.text.slice(end, end + 12))) out.push([start, end]);
  }
  return out;
};

const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DATE = `(?:\\d{1,2}[-/. ]\\d{1,2}[-/. ]\\d{2,4}|\\d{4}[-/. ]\\d{1,2}[-/. ]\\d{1,2}|\\d{1,2}(?:st|nd|rd|th)?[ -]?(?:of )?${MONTH}[ -,.]*\\d{2,4}|${MONTH}[ .]*\\d{1,2}(?:st|nd|rd|th)?,? *\\d{2,4})`;
/** Only a whole date, or one with a four-digit year, so phone numbers written in pairs aren't taken for dates. */
const DATED = new RegExp(`^(?:${DATE})$|^(?:\\d{1,2}[-. ]\\d{1,2}[-. ](?:19|20)\\d{2}|(?:19|20)\\d{2}[-. ]\\d{1,2}[-. ]\\d{1,2})\\b`, 'i');
const SAP = '[\\s:.#\\-–(]*';

/** Tells a phone number from the dates, prices and reference numbers that look like one. */
const phone: Ok = (v, before, after) => {
  const d = v.replace(/\D/g, '');
  if (d.length < 9 || d.length > 15) return false;
  if (/^[+(]|^00/.test(v)) return true;
  if (/(?:phone|tel|mob(?:ile)?|cell|call|fax|whatsapp|contact)[\w\s:.()-]{0,12}$/i.test(before)) return true;
  if (DATED.test(v) || /^(?:19|20)\d{2}[-. ]/.test(v)) return false;                 // a date, or a number that starts with a year
  if (/[$€£¥₹%]\s?$|(?:usd|eur|gbp|pkr|inr|rs)\.?\s?$/i.test(before) || /^[.,]\d|^\s?(?:[$€£¥₹%]|usd|eur|gbp|pkr|inr|units?|in total)/i.test(after)) return false;
  if (/^(?:\d{3}-\d{2}-\d{4}|\d{5}-\d{7}-\d)$/.test(v) || /\b[A-Z]{2}\d{2} ?[A-Z\d ]*$/.test(before)) return false; // an ID number, or the end of an IBAN
  if (/^\d{1,3}(?:[. ]\d{3})+$/.test(v) && /[.]/.test(v)) return false;               // 12.500.000
  if (/[A-Za-z:/#-]$/.test(before) || /^[-/][A-Za-z\d]/.test(after)) return false;     // part of a longer reference
  if (/(?:case|claim|docket|file|ref(?:erence)?|matter|invoice|order|account|acct|a\/c|passport|clause|section|pages?)[\s.:#]*(?:nos?|numbers?|id)?[\s.:#]*$/i.test(before)) return false;
  return true;
};

export const PATTERNS: Pattern[] = [
  { id: 'email', name: 'Email addresses', one: 'Email address', find: by([[/[\p{L}\p{N}_.+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu]]) },
  { id: 'phone', name: 'Phone numbers', one: 'Phone number', find: by([[/(?:\+ ?|\b00|\(|\b)\d[\d ().-]{6,17}\d\b/g, phone]]) },
  { id: 'card', name: 'Card numbers and IBANs', one: 'Card number or IBAN', find: by([[/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g, (v) => (v.match(/\d/g)?.length ?? 0) > 9], [/\b\d{4}(?:[ -]?\d{4}){2,4}\b/g], [/\b3[47]\d{2}[ -]?\d{6}[ -]?\d{5}\b/g]]) },
  { id: 'id', name: 'ID numbers', one: 'ID number', find: by([[/\b\d{5}-\d{7}-\d\b/g], [/\b\d{3}-\d{2}-\d{4}\b/g]]) },
  { id: 'passport', name: 'Passport numbers', one: 'Passport number', find: by([
    [new RegExp(`passport${SAP}(?:nos?|numbers?|num)?${SAP}((?=[A-Z0-9]*\\d{4})[A-Z0-9]{6,10})\\b`, 'gi')],
    [/\b[A-Z]{1,2}\d{7}\b/g], [/\b[A-Z]\d{8}\b/g],
    [/\bP[A-Z<][A-Z]{3}[A-Z]+<[A-Z<]{12,}/g], [/\b[A-Z0-9<]{9}\d[A-Z<]{3}\d{7}[MFX<]\d{7}[A-Z0-9<]{8,}/g],
  ]) },
  { id: 'nino', name: 'UK National Insurance numbers', one: 'National Insurance number', find: by([[/\b[A-Z]{2} ?\d{2} ?\d{2} ?\d{2} ?[A-D]\b/gi]]) },
  { id: 'bank', name: 'Bank account numbers', one: 'Bank account number', find: by([
    [new RegExp(`\\b(?:account|acct|acc|a/c|konto|routing)\\b${SAP}(?:nos?|numbers?|num)?\\b${SAP}(\\d[\\d -]{4,20}\\d)\\b`, 'gi')],
    [new RegExp(`\\bsort code${SAP}(\\d{2}[- ]?\\d{2}[- ]?\\d{2})\\b`, 'gi')],
  ]) },
  { id: 'dob', name: 'Dates of birth', one: 'Date of birth', find: by([[new RegExp(`\\b(?:d\\.? ?o\\.? ?b\\b|date of birth|birth ?da(?:te|y)|born(?: on)?)(?:\\s*\\([^)\\n]{0,20}\\))?${SAP}(${DATE})\\b`, 'gi')]]) },
];
