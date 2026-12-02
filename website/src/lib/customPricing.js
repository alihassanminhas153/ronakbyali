// src/lib/customPricing.js
//
// Pricing for customizations:
//   fixed    -> a flat price added per item
//   perUnit  -> a rate charged for every unit measured
//   text     -> customer-provided text, with an optional flat price
// Area units ("sq inch", "sq cm", "sq ft") are measured as width x height, other units as one number.
// Stored inside the products.customOptions JSON text, so no new column is needed for this part.

export const UNIT_PRESETS = [
  { value: 'sq inch', label: 'Square inch' },
  { value: 'sq cm', label: 'Square cm' },
  { value: 'sq ft', label: 'Square foot' },
  { value: 'inch', label: 'Inch' },
  { value: 'cm', label: 'Centimeter' },
  { value: 'ft', label: 'Foot' },
  { value: 'meter', label: 'Meter' },
  { value: 'piece', label: 'Piece' },
  { value: 'gram', label: 'Gram' },
];

export const MAX_CUSTOM_TEXT_LENGTH = 120;

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export const isAreaUnit = (unit) => /^sq\s/i.test(String(unit || '').trim());
export const lengthUnitOf = (unit) => String(unit || '').trim().replace(/^sq\s+/i, '');

export function normalizeOption(raw, index = 0) {
  const type = ['perUnit', 'text', 'design'].includes(raw?.type) ? raw.type : 'fixed';
  const price = Number(raw?.price);
  const standardWidth = Number(raw?.standardWidth);
  const standardHeight = Number(raw?.standardHeight);
  const chargeBeyondStandard = Boolean(raw?.chargeBeyondStandard) && isAreaUnit(raw?.unit);
  return {
    ...raw,
    id: String(raw?.id || `opt-${index}`),
    label: String(raw?.label || '').trim(),
    price: Number.isFinite(price) ? price : 0,
    type,
    unit: type === 'perUnit' ? String(raw?.unit || '').trim() : '',
    chargeBeyondStandard,
    standardWidth: Number.isFinite(standardWidth) && standardWidth > 0 ? standardWidth : 0,
    standardHeight: Number.isFinite(standardHeight) && standardHeight > 0 ? standardHeight : 0,
  };
}

export function parseCustomOptions(raw) {
  let list = raw;
  if (typeof raw === 'string') {
    try { list = JSON.parse(raw || '[]'); } catch { list = []; }
  }
  if (!Array.isArray(list)) return [];
  return list.filter((item) => item && String(item.label || '').trim()).map(normalizeOption);
}

// how many units the customer entered: { a, b } -> width x height for area units, `a` otherwise
export function measureOf(option, entry) {
  const a = Number(entry?.a);
  const b = Number(entry?.b);
  if (!Number.isFinite(a) || a <= 0 || a > 100000) return 0;
  if (isAreaUnit(option.unit)) {
    if (!Number.isFinite(b) || b <= 0 || b > 100000) return 0;
    return round2(a * b);
  }
  return round2(a);
}

export function priceCustomSelection({ options, selectedIds, entries, quantity }) {
  const qty = Math.max(0, Number(quantity) || 0);
  const lines = [];
  const missing = [];
  let perItem = 0;
  options.filter((option) => selectedIds.includes(option.id)).forEach((option) => {
    const measure = option.type === 'perUnit' ? measureOf(option, entries?.[option.id]) : null;
    const text = option.type === 'text' ? String(entries?.[option.id]?.text || '').trim() : '';
    if (option.type === 'perUnit' && !measure) missing.push(option.id);
    if (option.type === 'text' && (!text || text.length > MAX_CUSTOM_TEXT_LENGTH)) missing.push(option.id);
    const standardMeasure = option.chargeBeyondStandard
      ? round2(option.standardWidth * option.standardHeight)
      : 0;
    const chargeableMeasure = option.chargeBeyondStandard
      ? round2(Math.max(0, (measure || 0) - standardMeasure))
      : measure;
    const each = option.type === 'perUnit' ? round2(option.price * (chargeableMeasure || 0)) : round2(option.price);
    perItem += each;
    lines.push({
      id: option.id,
      label: option.label,
      type: option.type,
      unit: option.unit,
      rate: option.price,
      measure,
      standardMeasure,
      chargeableMeasure,
      entry: entries?.[option.id] || null,
      text,
      each,
      total: round2(each * qty),
    });
  });
  return { lines, missing, perItem: round2(perItem), total: round2(perItem * qty) };
}

const money = (v) => `Rs ${Number(v || 0).toLocaleString('en-PK')}`;

// one readable line for the order note
export function describeLine(line) {
  if (line.type === 'text') return `${line.label}: "${line.text}" - ${money(line.each)} each`;
  if (line.type === 'design') return `${line.label}: reference image required - ${money(line.each)} each`;
  if (line.type !== 'perUnit') return `${line.label}: + ${money(line.each)} each`;
  const entry = line.entry || {};
  const size = isAreaUnit(line.unit)
    ? `${entry.a} x ${entry.b} ${lengthUnitOf(line.unit)} = ${line.measure} ${line.unit}`
    : `${line.measure} ${line.unit}`;
  const charged = line.standardMeasure > 0
    ? `; ${line.chargeableMeasure} ${line.unit} above the included ${line.standardMeasure} ${line.unit}`
    : '';
  return `${line.label}: ${size}${charged} x ${money(line.rate)} = ${money(line.each)} each`;
}