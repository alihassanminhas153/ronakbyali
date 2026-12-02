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
    .map((item) => {
      const name = String(item?.name ?? '').trim();
      const sizeOptions = Array.isArray(item?.sizeOptions)
        ? item.sizeOptions.map((option) => ({
            label: String(option?.label ?? '').trim(),
            width: Number(option?.width) || 0,
            height: Number(option?.height) || 0,
            priceDifference: Number(option?.priceDifference) || 0,
          })).filter((option) => option.label)
        : [];
      const standardSize = item?.standardSize && typeof item.standardSize === 'object'
        ? {
            label: String(item.standardSize.label || 'Standard').trim(),
            width: Number(item.standardSize.width) || 0,
            height: Number(item.standardSize.height) || 0,
          }
        : null;
      const values = standardSize && sizeOptions.length
        ? [standardSize.label, ...sizeOptions.map((option) => option.label)]
        : String(item?.value ?? '').split(',').map((v) => v.trim()).filter(Boolean);
      return { name, values, standardSize, sizeOptions };
    })
    .filter((item) => item.name && item.values.length);
}

export const isColorAttribute = (name) => /^(colou?rs?)$/i.test(String(name || '').trim());

export const isCssColor = (value) =>
  typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('color', String(value || ''));

export function getSizePriceDifference(attribute, value) {
  const standard = attribute?.standardSize;
  const selected = attribute?.sizeOptions?.find((option) => option.label === value);
  if (!standard || !selected) return 0;
  const standardArea = standard.width * standard.height;
  const selectedArea = selected.width * selected.height;
  if (!(standardArea > 0) || !(selectedArea > standardArea)) return 0;
  return Math.max(0, Math.min(1000000, Number(selected.priceDifference) || 0));
}

export function describeSize(attribute, value) {
  if (attribute?.standardSize?.label === value) {
    const { width, height } = attribute.standardSize;
    return width > 0 && height > 0 ? `${width} × ${height} in` : '';
  }
  const option = attribute?.sizeOptions?.find((item) => item.label === value);
  return option ? `${option.width} × ${option.height} in` : '';
}