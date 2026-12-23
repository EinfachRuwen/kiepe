// Umsetzung der reinen Helfer aus web/src/lib/device.ts (Scanner, Sprache und Mitteilungen liegen in src/features).
export async function lookupProduct(ean: string): Promise<string | null> {
  try {
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(ean)}.json?fields=product_name_de,product_name,generic_name_de,brands`, { credentials: 'omit' });
    if (!r.ok) return null;
    const p = (await r.json()).product;
    return p ? p.generic_name_de || p.product_name_de || p.product_name || null : null;
  } catch { return null; }
}
export function formatMoney(cents: number | null | undefined, currency = 'EUR', lang = 'de'): string {
  if (cents === null || cents === undefined) return '';
  try { return new Intl.NumberFormat(lang === 'en' ? 'en-GB' : 'de-DE', { style: 'currency', currency }).format(cents / 100); }
  catch { return `${(cents / 100).toFixed(2).replace('.', lang === 'en' ? '.' : ',')} ${currency === 'EUR' ? '€' : currency}`; }
}
export function parseMoney(s: string): number | null {
  const v = parseFloat(s.replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
  return Number.isFinite(v) ? Math.round(v * 100) : null;
}
