import { arr, askJson, doc, form, list, N, needText, num, route, S, str } from '@/lib/server/ai';

export const maxDuration = 120;
export const POST = route(async (body) => {
  const d = await askJson(`${doc(needText(body.text), 'invoice')}

Copy the details of this invoice or receipt exactly as printed. Leave a field empty, or 0 for amounts, when it isn't there; don't calculate or guess. Numbers without currency signs or thousands separators.
Reply with JSON: {"vendor":"","vendorTaxId":"","customer":"","number":"","date":"","due":"","currency":"USD","items":[{"description":"","quantity":1,"unitPrice":0,"total":0}],"subtotal":0,"tax":0,"discount":0,"shipping":0,"total":0}`, form({ vendor: S, vendorTaxId: S, customer: S, number: S, date: S, due: S, currency: S, items: list(form({ description: S, quantity: N, unitPrice: N, total: N })), subtotal: N, tax: N, discount: N, shipping: N, total: N }));
  const s = (k: string) => str(d[k], 300);
  return {
    vendor: s('vendor'), vendorTaxId: s('vendorTaxId'), customer: s('customer'), number: s('number'), date: s('date'), due: s('due'), currency: s('currency'),
    items: arr(d.items).slice(0, 1000).map((i) => ({ description: str(i?.description, 500), quantity: num(i?.quantity), unitPrice: num(i?.unitPrice), total: num(i?.total) })),
    subtotal: num(d.subtotal), tax: num(d.tax), discount: Math.abs(num(d.discount)), shipping: num(d.shipping), total: num(d.total),
  };
});
