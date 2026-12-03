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
            widthCustomized: Boolean(option?.widthCustomized),
            heightCustomized: Boolean(option?.heightCustomized),
          })).filter((option) => option.label)
          .sort((a, b) => compareSizeLabels(a.label, b.label))
        : [];
      const standardSize = item?.standardSize && typeof item.standardSize === 'object'
        ? {
            label: String(item.standardSize.label || 'Standard').trim(),
            width: Number(item.standardSize.width) || 0,
            height: Number(item.standardSize.height) || 0,
          }
        : null;
      const sizeUnit = ['inch', 'cm', 'ft'].includes(item?.sizeUnit) ? item.sizeUnit : 'inch';
      const sizePricing = item?.sizePricing && typeof item.sizePricing === 'object'
        ? {
            mode: item.sizePricing.mode === 'perArea' ? 'perArea' : 'fixed',
            amount: Number(item.sizePricing.amount) || 0,
          }
        : null;
      const sizeAdjustments = item?.sizeAdjustments && typeof item.sizeAdjustments === 'object'
        ? {
            width: item.sizeAdjustments.width == null ? null : Number(item.sizeAdjustments.width),
            height: item.sizeAdjustments.height == null ? null : Number(item.sizeAdjustments.height),
          }
        : null;
      const values = standardSize && sizeOptions.length
        ? [standardSize.label, ...sizeOptions.map((option) => option.label)]
        : String(item?.value ?? '').split(',').map((v) => v.trim()).filter(Boolean);
      return { name, values, standardSize, sizeOptions, sizeUnit, sizePricing, sizeAdjustments };
    })
    .filter((item) => item.name && item.values.length);
}

export const isColorAttribute = (name) => /^(colou?rs?)$/i.test(String(name || '').trim());

export const isCssColor = (value) =>
  typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('color', String(value || ''));

const unitLabels = { inch: 'in', cm: 'cm', ft: 'ft' };
const sizeRank = (label) => {
  const value = String(label || '').toLowerCase().replace(/[()[\]]/g, ' ').replace(/\s+/g, ' ').trim();
  if (/\b(xxxs|3xs|3x small|triple extra small)\b/.test(value)) return -4;
  if (/\b(xxs|2xs|double extra small)\b/.test(value)) return -3;
  if (/\b(xs|x small|extra small)\b/.test(value)) return -2;
  if (/\b(xxxl|3xl|triple extra large)\b/.test(value)) return 4;
  if (/\b(xxl|2xl|double extra large)\b/.test(value)) return 3;
  if (/\b(xl|x large|extra large)\b/.test(value)) return 2;
  if (/\b(s|small)\b/.test(value)) return -1;
  if (/\b(m|medium)\b/.test(value)) return 0;
  if (/\b(l|large)\b/.test(value)) return 1;
  if (/\b(free size)\b/.test(value)) return 0;
  if (/\b(standard|one size)\b/.test(value)) return null;
  const numbered = value.match(/\b([4-9])xl\b/);
  return numbered ? Number(numbered[1]) + 1 : null;
};

export function compareSizeLabels(a, b) {
  const rankA = sizeRank(a);
  const rankB = sizeRank(b);
  if (rankA == null && rankB == null) return 0;
  if (rankA == null) return 1;
  if (rankB == null) return -1;
  return rankA - rankB;
}

function getSizeStep(attribute, option) {
  const standard = attribute?.standardSize;
  if (!standard || !option) return null;
  const standardRank = sizeRank(standard.label);
  const optionRank = sizeRank(option.label);
  if (standardRank != null && optionRank != null) return optionRank - standardRank;
  if (standardRank == null && optionRank != null) return optionRank < 0 ? optionRank : optionRank + 1;

  const standardArea = standard.width * standard.height;
  const optionArea = option.width * option.height;
  const ordered = [...(attribute.sizeOptions || [])]
    .sort((a, b) => (a.width * a.height) - (b.width * b.height));
  const optionIndex = ordered.findIndex((item) => item.label === option.label);
  if (standardArea > 0 && optionArea > 0) {
    if (optionArea === standardArea) return 0;
    const preceding = ordered.filter((item) => item.width * item.height < standardArea).length;
    return optionArea < standardArea
      ? optionIndex - preceding
      : optionIndex - preceding + 1;
  }
  return (attribute.sizeOptions || []).findIndex((item) => item.label === option.label) + 1;
}

export function getSizeDimensions(attribute, value) {
  const standard = attribute?.standardSize;
  if (!standard) return null;
  if (standard.label === value) return { width: standard.width, height: standard.height };
  const option = attribute?.sizeOptions?.find((item) => item.label === value);
  if (!option) return null;

  const adjustments = attribute.sizeAdjustments;
  const step = getSizeStep(attribute, option);
  return {
    width: adjustments?.width != null && !option.widthCustomized
      ? standard.width + step * (Number(adjustments.width) || 0)
      : option.width,
    height: adjustments?.height != null && !option.heightCustomized
      ? standard.height + step * (Number(adjustments.height) || 0)
      : option.height,
  };
}

export function getSizePriceDifference(attribute, value) {
  const standard = attribute?.standardSize;
  const selected = attribute?.sizeOptions?.find((option) => option.label === value);
  if (!standard || !selected) return 0;
  const standardArea = standard.width * standard.height;
  const dimensions = getSizeDimensions(attribute, value);
  const selectedArea = (dimensions?.width || 0) * (dimensions?.height || 0);
  const step = getSizeStep(attribute, selected);
  const larger = step == null ? selectedArea > standardArea : step > 0;
  if (!(standardArea > 0) || !larger) return 0;
  if (attribute.sizePricing) {
    if (attribute.sizePricing.mode === 'perArea') {
      return Math.max(0, Math.min(1000000, Math.round(
        (selectedArea - standardArea) * attribute.sizePricing.amount * 100,
      ) / 100));
    }
    const largerOptions = (attribute.sizeOptions || [])
      .filter((option) => {
        const optionStep = getSizeStep(attribute, option);
        if (optionStep != null) return optionStep > 0;
        const optionDimensions = getSizeDimensions(attribute, option.label);
        return (optionDimensions?.width || 0) * (optionDimensions?.height || 0) > standardArea;
      })
      .sort((a, b) => {
        const labelOrder = compareSizeLabels(a.label, b.label);
        if (labelOrder) return labelOrder;
        const aDimensions = getSizeDimensions(attribute, a.label);
        const bDimensions = getSizeDimensions(attribute, b.label);
        const areaDifference = (aDimensions.width * aDimensions.height) - (bDimensions.width * bDimensions.height);
        if (areaDifference) return areaDifference;
        return (sizeRank(a.label) ?? 0) - (sizeRank(b.label) ?? 0);
      });
    const tier = largerOptions.findIndex((option) => option.label === value);
    if (tier < 0) return 0;
    return Math.max(0, Math.min(1000000, Math.round(
      attribute.sizePricing.amount * (1.65 ** tier) * 100,
    ) / 100));
  }
  return Math.max(0, Math.min(1000000, Number(selected.priceDifference) || 0));
}

export function describeSize(attribute, value) {
  const dimensions = getSizeDimensions(attribute, value);
  if (!dimensions || !(dimensions.width > 0) || !(dimensions.height > 0)) return '';
  const width = Number(dimensions.width.toFixed(2));
  const height = Number(dimensions.height.toFixed(2));
  return `${width} × ${height} ${unitLabels[attribute?.sizeUnit] || 'in'}`;
}