// src/lib/productAttributes.js
//
// Optional "extra details" of a product (size, color, ...), saved as JSON text in products.extraAttributes:
//   [{ "name": "Size", "value": "Small (S), Medium (M)" }]

export function parseProductAttributes(raw) {
  let list = raw;
  if (typeof raw === 'string') {
    try { list = JSON.parse(raw || '[]'); } catch { list = []; }
  }
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => ({
      name: String(item?.name ?? '').trim(),
      values: String(item?.value ?? '').split(',').map((v) => v.trim()).filter(Boolean),
    }))
    .filter((item) => item.name && item.values.length);
}

export const isColorAttribute = (name) => /^(colou?rs?)$/i.test(String(name || '').trim());

export const isCssColor = (value) =>
  typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('color', String(value || ''));