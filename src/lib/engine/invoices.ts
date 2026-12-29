import type { Output } from './basics';

export interface Line { description: string; quantity: number; unitPrice: number; total: number }
export interface Invoice { vendor: string; vendorTaxId: string; customer: string; number: string; date: string; due: string; currency: string; items: Line[]; subtotal: number; tax: number; discount: number; shipping: number; total: number }
export const HEAD: [keyof Invoice, string][] = [['vendor', 'Supplier'], ['vendorTaxId', 'Tax number'], ['customer', 'Billed to'], ['number', 'Invoice number'], ['date', 'Date'], ['due', 'Due'], ['currency', 'Currency']];
/** Most invoices read in one go. */
export const MOST = 20;
export const cents = (n: number) => Math.round(n * 100) / 100;
/** What the lines add up to, and whether that disagrees with the printed total. */
export const sums = (v: Invoice) => { const sum = cents(v.items.reduce((s, i) => s + i.total, 0)), expect = cents(sum + v.tax + v.shipping - v.discount); return { sum, expect, off: v.items.length > 0 && Math.abs(expect - v.total) > 0.02 }; };

const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
type Row = (string | number)[];
const wide = (...n: number[]) => n.map((wch) => ({ wch }));

/** One invoice laid out like the paper one. */
export async function oneSheet(v: Invoice, name: string, type: 'xlsx' | 'csv'): Promise<Output> {
  const X = await import('xlsx');
  const rows: Row[] = [...HEAD.map(([k, l]) => [l, v[k] as string]), [], ['Description', 'Quantity', 'Unit price', 'Total'], ...v.items.map((i) => [i.description, i.quantity, i.unitPrice, i.total]), [], ['Subtotal', '', '', sums(v).sum], ['Discount', '', '', -v.discount], ['Shipping', '', '', v.shipping], ['Tax', '', '', v.tax], ['Total', '', '', v.total]];
  const ws = X.utils.aoa_to_sheet(rows); ws['!cols'] = wide(44, 22, 14, 14);
  const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, 'Invoice');
  const data = X.write(wb, { type: 'array', bookType: type });
  return { name: `${name}.${type}`, blob: type === 'csv' ? new Blob(['\ufeff', data], { type: 'text/csv;charset=utf-8' }) : new Blob([data], { type: TYPE }) };
}

/** Many invoices in one workbook: a line for each invoice, then every item from all of them. One that couldn't be read is listed, not dropped. */
export async function manySheets(list: { name: string; inv?: Invoice }[]): Promise<Output> {
  const X = await import('xlsx'), wb = X.utils.book_new();
  const top: Row[] = [['File', ...HEAD.map(([, l]) => l), 'Lines add up to', 'Discount', 'Shipping', 'Tax', 'Total', 'To check']], items: Row[] = [['File', 'Supplier', 'Invoice number', 'Date', 'Description', 'Quantity', 'Unit price', 'Total', 'Currency']];
  for (const { name, inv: v } of list) {
    if (!v) { top.push([name, ...HEAD.map(() => ''), '', '', '', '', '', 'This invoice couldn’t be read']); continue; }
    const { sum, expect, off } = sums(v);
    top.push([name, ...HEAD.map(([k]) => v[k] as string), sum, v.discount, v.shipping, v.tax, v.total, off ? `Lines, tax and shipping come to ${expect.toFixed(2)}` : '']);
    items.push(...v.items.map((i) => [name, v.vendor, v.number, v.date, i.description, i.quantity, i.unitPrice, i.total, v.currency]));
  }
  const a = X.utils.aoa_to_sheet(top), b = X.utils.aoa_to_sheet(items);
  a['!cols'] = wide(28, 26, 16, 26, 16, 12, 12, 10, 14, 11, 11, 11, 12, 40); b['!cols'] = wide(28, 26, 16, 12, 44, 10, 12, 12, 10);
  X.utils.book_append_sheet(wb, a, 'Summary'); X.utils.book_append_sheet(wb, b, 'All items');
  return { name: 'invoices.xlsx', blob: new Blob([X.write(wb, { type: 'array', bookType: 'xlsx' })], { type: TYPE }) };
}
