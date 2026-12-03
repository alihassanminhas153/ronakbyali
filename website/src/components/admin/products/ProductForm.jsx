import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { AlertTriangle, Check, CheckCircle2, ChevronDown, ChevronRight, ImagePlus, Loader2, Pencil, Plus, Search, Star, X } from 'lucide-react';

import { addProduct, updateProduct, fetchAllProducts, selectAllProducts } from '../../../store/slices/productsSlice';
import { fetchSales, selectSaleOptions, selectSalesList } from '../../../store/slices/saleSlice';
import productService from '../../../lib/appwrite/product';
import ActionButton from '../../../ui/custom/button/ActionButton';
import AdminSearchSelect from '../AdminSearchSelect';
import SearchSelect from '../../../ui/custom/input/SearchSelect';
import SelectInput from '../../../ui/custom/input/SelectInput';
import SelectionGrid from '../../../ui/custom/input/SelectionGrid';
import { getSaleStatus } from '../../../lib/saleMath';
import { normalizeNumberInput } from '../../../lib/numberInput';
import { toTitleCase } from '../../../lib/textCase';
import { autoPrice, slugify, toForm, toPayload, validate } from './productSchema';
import { resolveImageIds } from '../../../lib/productImages';
import { isImageFile } from '../../../lib/imageOptimizer';
import { isAreaUnit, UNIT_PRESETS, parseCustomOptions } from '../../../lib/customPricing';
import { compareSizeLabels, describeSize, getSizeDimensions, getSizePriceDifference } from '../../../lib/productAttributes';
import {
  clearProductFormDraft,
  clearProductFormDraftFiles,
  readProductFormDraft,
  readProductFormDraftFiles,
  saveProductFormDraft,
  saveProductFormDraftFiles,
} from '../../../lib/productFormDraft';

/* ---------- small helpers (theme tokens only) ---------- */

const inputCls = (err) =>
  `w-full rounded-md border bg-surface px-3 text-sm text-text transition-colors placeholder:text-muted/70 focus:border-accent ${
    err ? 'border-error' : 'border-border hover:border-accent/50'
  }`;
const optionDraft = () => ({
  id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  label: '',
  price: '',
  type: 'fixed',
  unit: 'sq inch',
  chargeBeyondStandard: false,
  standardWidth: '',
  standardHeight: '',
});
const optionId = () => globalThis.crypto?.randomUUID?.() || `c-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
const rs = (n) => `Rs ${(Number(n) || 0).toLocaleString('en-PK')}`;
const sizeDraft = () => ({
  id: optionId(),
  label: '',
  width: '',
  height: '',
  priceDifference: '',
  widthCustomized: false,
  heightCustomized: false,
});
const SIZE_UNITS = [
  { value: 'inch', label: 'Inches (in)' },
  { value: 'cm', label: 'Centimeters (cm)' },
  { value: 'ft', label: 'Feet (ft)' },
];
const SIZE_PRICING_MODES = [
  { value: 'fixed', label: 'Fixed amount by size' },
  { value: 'perArea', label: 'Price per square unit' },
];
const unitInches = { inch: 1, cm: 1 / 2.54, ft: 12 };

/* ---------- optional extra details (size, color, ...) ---------- */

// The name is picked from this list (or typed after choosing "Other"). Values can be tapped from the
// suggestions of that name (Size -> Small (S), Medium (M) ...) or typed by the admin.
const ATTRIBUTE_PRESETS = ['Size', 'Color', 'Material', 'Fabric', 'Style', 'Fit', 'Pattern', 'Length', 'Season', 'Occasion'];
const ATTR_CUSTOM = '__custom__';
const ATTRIBUTE_NAME_OPTIONS = [
  { value: '', label: 'Choose a name…' },
  ...ATTRIBUTE_PRESETS.map((name) => ({ value: name, label: name })),
  { value: ATTR_CUSTOM, label: 'Other (type my own)…' },
];
const ATTR_MAX = 10;
const MATERIALS = ['Cotton', 'Lawn', 'Denim', 'Silk', 'Linen', 'Wool', 'Chiffon', 'Velvet', 'Leather'];
const ATTRIBUTE_SUGGESTIONS = {
  size: ['Extra Small (XS)', 'Small (S)', 'Medium (M)', 'Large (L)', 'Extra Large (XL)', 'Double Extra Large (XXL)', 'Free Size'],
  color: ['Black', 'White', 'Red', 'Blue', 'Green', 'Yellow', 'Pink', 'Purple', 'Orange', 'Brown', 'Grey', 'Beige', 'Navy', 'Maroon', 'Teal', 'Gold', 'Silver'],
  material: MATERIALS,
  fabric: MATERIALS,
  style: ['Casual', 'Formal', 'Traditional', 'Modern', 'Party Wear'],
  fit: ['Slim Fit', 'Regular Fit', 'Loose Fit', 'Oversized'],
  pattern: ['Plain', 'Printed', 'Embroidered', 'Striped', 'Checked', 'Floral'],
  length: ['Short', 'Knee Length', 'Midi', 'Long', 'Full Length'],
  season: ['Summer', 'Winter', 'Spring', 'All Season'],
  occasion: ['Daily Wear', 'Wedding', 'Eid', 'Party', 'Office'],
};
const PRICING_TYPE_OPTIONS = [
  { value: 'fixed', label: 'Fixed price' },
  { value: 'perUnit', label: 'Price per unit' },
  { value: 'text', label: 'Customer text' },
  { value: 'design', label: 'Custom design (reference required)' },
];
const suggestionsFor = (name) => {
  const key = String(name || '').trim().toLowerCase();
  return ATTRIBUTE_SUGGESTIONS[key] || (/^colou?rs?$/.test(key) ? ATTRIBUTE_SUGGESTIONS.color : []);
};
const cssColor = (value) => typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('color', String(value || ''));
const sameValue = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const cleanValue = (v) => String(v || '').replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
const attrRow = () => ({
  id: optionId(),
  preset: '',
  customName: '',
  values: [],
  draft: '',
  sizeConfigured: false,
  standardSize: { label: 'Standard', width: '', height: '' },
  sizeOptions: [],
  sizeUnit: 'inch',
  sizePricingConfigured: false,
  sizePricing: { mode: 'fixed', amount: '' },
  sizeAdjustments: { width: '', height: '' },
});
const attrName = (row) => String(row.preset === ATTR_CUSTOM ? row.customName : row.preset).trim();
const sizeAttributeForRow = (row) => ({
  standardSize: {
    ...row.standardSize,
    width: Number(row.standardSize?.width) || 0,
    height: Number(row.standardSize?.height) || 0,
  },
  sizeOptions: (row.sizeOptions || []).map((option) => ({
    ...option,
    width: Number(option.width) || 0,
    height: Number(option.height) || 0,
  })),
  sizeUnit: row.sizeUnit,
  sizePricing: row.sizePricingConfigured ? {
    mode: row.sizePricing.mode,
    amount: Number(row.sizePricing.amount) || 0,
  } : null,
  sizeAdjustments: {
    width: row.sizeAdjustments.width === '' ? null : Number(row.sizeAdjustments.width),
    height: row.sizeAdjustments.height === '' ? null : Number(row.sizeAdjustments.height),
  },
});
const sizeOptionDimensions = (row, option) =>
  getSizeDimensions(sizeAttributeForRow(row), option.label) || { width: 0, height: 0 };
// chosen values plus whatever is still typed in the value box
const attrValues = (row) => {
  if (row.sizeConfigured && /^size$/i.test(attrName(row))) {
    return [row.standardSize?.label, ...(row.sizeOptions || []).map((option) => option.label)]
      .map(cleanValue)
      .filter(Boolean);
  }
  const out = [];
  [...row.values, ...String(row.draft || '').split(',')].map(cleanValue).filter(Boolean).forEach((v) => {
    if (!out.some((x) => sameValue(x, v))) out.push(v);
  });
  return out;
};
const parseAttributes = (raw) => {
  let list = raw;
  if (typeof raw === 'string') {
    try { list = JSON.parse(raw || '[]'); } catch { list = []; }
  }
  if (!Array.isArray(list)) return [];
  return list
    .filter((item) => item && String(item.name || '').trim() && String(item.value || '').trim())
    .map((item) => {
      const name = String(item.name).trim();
      const preset = ATTRIBUTE_PRESETS.find((p) => p.toLowerCase() === name.toLowerCase());
      const values = String(item.value).split(',').map(cleanValue).filter(Boolean);
      const sizeConfigured = /^size$/i.test(name) && item.standardSize && Array.isArray(item.sizeOptions);
      return {
        ...attrRow(),
        preset: preset || ATTR_CUSTOM,
        customName: preset ? '' : name,
        values,
        sizeConfigured: Boolean(sizeConfigured),
        standardSize: sizeConfigured
          ? {
              label: cleanValue(item.standardSize.label) || 'Standard',
              width: item.standardSize.width == null ? '' : String(item.standardSize.width),
              height: item.standardSize.height == null ? '' : String(item.standardSize.height),
            }
          : { label: 'Standard', width: '', height: '' },
        sizeOptions: sizeConfigured
          ? item.sizeOptions.map((option) => ({
              ...sizeDraft(),
              label: cleanValue(option.label),
              width: option.width == null ? '' : String(option.width),
              height: option.height == null ? '' : String(option.height),
              priceDifference: option.priceDifference == null ? '' : String(option.priceDifference),
              widthCustomized: Boolean(option.widthCustomized),
              heightCustomized: Boolean(option.heightCustomized),
            }))
          : [],
        sizeUnit: ['inch', 'cm', 'ft'].includes(item.sizeUnit) ? item.sizeUnit : 'inch',
        sizePricingConfigured: Boolean(item.sizePricing && typeof item.sizePricing === 'object'),
        sizePricing: {
          mode: item.sizePricing?.mode === 'perArea' ? 'perArea' : 'fixed',
          amount: item.sizePricing?.amount == null ? '' : String(item.sizePricing.amount),
        },
        sizeAdjustments: {
          width: item.sizeAdjustments?.width == null ? '' : String(item.sizeAdjustments.width),
          height: item.sizeAdjustments?.height == null ? '' : String(item.sizeAdjustments.height),
        },
      };
    });
};
// Saved as JSON text in the optional `extraAttributes` column: [{ "name": "Size", "value": "Small (S), Medium (M)" }]
const serializeAttributes = (rows) => JSON.stringify(
  rows.map((row) => {
    const attribute = { name: attrName(row), value: attrValues(row).join(', ') };
    if (row.sizeConfigured && /^size$/i.test(attribute.name)) {
      attribute.standardSize = {
        label: cleanValue(row.standardSize.label),
        width: Number(row.standardSize.width),
        height: Number(row.standardSize.height),
      };
      attribute.sizeOptions = row.sizeOptions.map((option) => ({
        label: cleanValue(option.label),
        width: Number(option.width),
        height: Number(option.height),
        priceDifference: Number(option.priceDifference) || 0,
        widthCustomized: Boolean(option.widthCustomized),
        heightCustomized: Boolean(option.heightCustomized),
      }));
      attribute.sizeUnit = row.sizeUnit;
      if (row.sizePricingConfigured) {
        attribute.sizePricing = {
          mode: row.sizePricing.mode,
          amount: Number(row.sizePricing.amount) || 0,
        };
      }
      if (row.sizeAdjustments.width !== '' || row.sizeAdjustments.height !== '') {
        attribute.sizeAdjustments = {
          width: row.sizeAdjustments.width === '' ? null : Number(row.sizeAdjustments.width),
          height: row.sizeAdjustments.height === '' ? null : Number(row.sizeAdjustments.height),
        };
      }
    }
    return attribute;
  }).filter((row) => row.name && row.value)
);
// Rows with nothing chosen and nothing typed are ignored; half-filled rows are errors.
const validateAttributes = (rows) => {
  const errors = {};
  const seen = new Set();
  rows.forEach((row) => {
    const name = attrName(row);
    const values = attrValues(row);
    if (!row.preset && !values.length) return;
    const found = {};
    if (!name) found.name = row.preset === ATTR_CUSTOM ? 'Type a name.' : 'Choose a name.';
    else if (name.length > 40) found.name = 'Use 40 characters or fewer.';
    else if (seen.has(name.toLowerCase())) found.name = 'This name is already used.';
    if (!values.length) found.value = 'Choose or type at least one value.';
    else if (values.join(', ').length > 400) found.value = 'Too many values. Remove some.';
    if (row.sizeConfigured && /^size$/i.test(name)) {
      const standard = row.standardSize || {};
      if (!cleanValue(standard.label)) found.size = 'Enter a standard size label.';
      if (!(Number(standard.width) > 0 && Number(standard.width) <= 100000)
        || !(Number(standard.height) > 0 && Number(standard.height) <= 100000)) {
        found.size = `Enter standard dimensions from 0.01 to 100,000 ${row.sizeUnit}.`;
      }
      const adjustments = row.sizeAdjustments || {};
      if ([adjustments.width, adjustments.height].some((value) => (
        value !== '' && (!Number.isFinite(Number(value)) || Math.abs(Number(value)) > 100000)
      ))) found.size = 'Enter width and height adjustments between -100,000 and 100,000.';
      if (row.sizePricingConfigured && (row.sizePricing.amount !== ''
        && (!Number.isFinite(Number(row.sizePricing.amount))
          || Number(row.sizePricing.amount) < 0
          || Number(row.sizePricing.amount) > 1000000))) {
        found.size = 'Enter a price amount from Rs 0 to Rs 1,000,000.';
      }
      const seenSizes = new Set([cleanValue(standard.label).toLowerCase()]);
      row.sizeOptions.forEach((option) => {
        const label = cleanValue(option.label);
        const dimensions = sizeOptionDimensions(row, option);
        const area = dimensions.width * dimensions.height;
        if (!label || seenSizes.has(label.toLowerCase())) found.size = 'Enter a unique label for every size.';
        if (!(dimensions.width > 0 && dimensions.width <= 100000)
          || !(dimensions.height > 0 && dimensions.height <= 100000)) {
          found.size = `Enter width and height from 0.01 to 100,000 ${row.sizeUnit} for every size.`;
        }
        if (!row.sizePricingConfigured && (option.priceDifference === '' || !Number.isFinite(Number(option.priceDifference))
          || Number(option.priceDifference) < 0 || Number(option.priceDifference) > 1000000)) {
          found.size = 'Enter a price difference of Rs 0 or more for every size.';
        }
        if (!row.sizePricingConfigured && area <= Number(standard.width) * Number(standard.height) && Number(option.priceDifference) !== 0) {
          found.size = 'Sizes no larger than Standard must have a Rs 0 price difference.';
        }
        if (label) seenSizes.add(label.toLowerCase());
      });
    }
    if (name) seen.add(name.toLowerCase());
    if (Object.keys(found).length) errors[row.id] = found;
  });
  const count = Object.keys(errors).length;
  return { errors, message: count ? `Complete the ${count === 1 ? 'highlighted extra detail' : 'highlighted extra details'} or remove ${count === 1 ? 'it' : 'them'}.` : '' };
};
const optionsFromProduct = (product) => {
  const parsed = parseCustomOptions(product?.customOptions);
  return parsed.length ? parsed.map((o) => ({ ...o, label: toTitleCase(o.label) })) : initialForm(product).customOptions;
};
const optionPriceText = (o) => (o.type === 'perUnit'
  ? `Rs ${Number(o.price).toLocaleString('en-PK')} per ${o.unit}`
  : `+ Rs ${Number(o.price).toLocaleString('en-PK')}`);

// Number fields that start at 0 are left EMPTY so "0" shows as a placeholder
// (an empty box is saved as 0 by toPayload / validate).
const ZERO_BLANK = ['order', 'discountPercentage', 'deliveryCharges', 'totalAvailable', 'sold'];
const blankZeros = (f) => {
  const next = { ...f };
  ZERO_BLANK.forEach((k) => {
    if (next[k] === '' || Number(next[k]) === 0) next[k] = '';
  });
  return next;
};
const initialForm = (product) => {
  const form = blankZeros(toForm(product));
  PRODUCT_TEXT_FIELDS.forEach((key) => { form[key] = toTitleCase(form[key]); });
  form.tags = form.tags.map(toTitleCase);
  form.customOptions = form.customOptions.map((option) => ({ ...option, label: toTitleCase(option.label) }));
  return { ...form, slug: slugify(form.slug || form.name) };
};
const formFromDraft = (product, draft) => {
  const savedForm = draft?.form && typeof draft.form === 'object' ? draft.form : {};
  const form = { ...initialForm(product), ...savedForm };
  form.tags = Array.isArray(form.tags) ? form.tags : [];
  form.customOptions = Array.isArray(form.customOptions) ? form.customOptions : [];
  return form;
};
const imageDescriptors = (items) => items.map((item) => ({
  ...(item.id ? { kind: 'existing', id: item.id } : { kind: 'new', key: item.key }),
  name: item.name || '',
}));
const initialImageItems = (product, descriptors, sample = false) => {
  if (Array.isArray(descriptors)) {
    return descriptors.filter((item) => item?.id).map((item) => ({
      key: item.id,
      ...(sample ? { kind: 'existing' } : {}),
      id: item.id,
      url: productService.getImageUrl(item.id),
      name: item.name || '',
    }));
  }
  const ids = sample
    ? [...new Set([...(product?.imageIds || []), ...(product?.customFileId ? [product.customFileId] : [])])]
    : (product?.imageIds || []);
  return ids.map((id, i) => ({
    key: id,
    ...(sample ? { kind: 'existing' } : {}),
    id,
    url: productService.getImageUrl(id),
    name: sample ? '' : product?.designNames?.[i] || '',
  }));
};
const restoreImageItems = (descriptors, files, sample = false) => {
  let missing = false;
  const items = (Array.isArray(descriptors) ? descriptors : []).map((item, index) => {
    if (item?.id) {
      return {
        key: item.id,
        ...(sample ? { kind: 'existing' } : {}),
        id: item.id,
        url: productService.getImageUrl(item.id),
        name: item.name || '',
      };
    }
    const file = files?.[index];
    if (!file) {
      missing = true;
      return null;
    }
    const url = URL.createObjectURL(file);
    return {
      key: item.key || url,
      ...(sample ? { kind: 'new' } : {}),
      file,
      url,
      name: item?.name || '',
    };
  }).filter(Boolean);
  return { items, missing };
};
const draftSnapshot = (draft) => ({
  form: draft.form,
  customOptions: draft.customOptions,
  optionDrafts: draft.optionDrafts,
  editingOptionId: draft.editingOptionId,
  optionEdit: draft.optionEdit,
  tagDraft: draft.tagDraft,
  moreOpen: draft.moreOpen,
  images: draft.images,
  sampleImages: draft.sampleImages,
  extraAttributes: draft.extraAttributes ?? [],
});
const zeroBlank = (v) => (v == null || Number(v) === 0 ? '' : String(v));
const text = (v) => (v == null ? '' : String(v));
const PRODUCT_TEXT_FIELDS = new Set([
  'name',
  'description',
  'category',
  'group',
  'discountName',
  'deliveryTime',
  'deliveryFrom',
  'customDetails',
]);
const editingSlug = (value) =>
  String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+/, '');
const nameFromSlug = (value) => toTitleCase(value.split('-').filter(Boolean).join(' '));

function Field({ label, hint, error, optional, children, className = '', as: Tag = 'label' }) {
  return (
    <Tag
      className={`block min-w-0 ${className}`}
      data-field-error={error ? '' : undefined}
      tabIndex={error ? -1 : undefined}
    >
      <span className={`mb-1.5 flex flex-wrap items-baseline justify-between gap-x-2 text-xs font-medium ${error ? 'text-error' : 'text-text'}`}>
        <span>{label}{optional && <span className="ml-1 font-normal text-muted">(optional)</span>}</span>
        {hint && <span className="font-normal text-muted">{hint}</span>}
      </span>
      {children}
      <span className={`grid transition-all duration-200 ${error ? 'mt-1 grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
        <span className="overflow-hidden text-xs font-medium text-error">{error}</span>
      </span>
    </Tag>
  );
}

function Section({ title, children, delay = 0, className = '' }) {
  // relative + z-index: a section holding an open dropdown must sit above the sections below it
  return (
    <section style={{ animationDelay: `${delay}ms` }} className={`animate-rise relative z-0 min-w-0 rounded-xl border border-border bg-surface p-4 focus-within:z-30 has-[[aria-expanded='true']]:z-30 sm:p-5 ${className}`}>
      <h3 className="text-sm font-semibold text-text">{title}</h3>
      <div className="mt-4 grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function Switch({ checked, onChange, label, hint }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 rounded-md border border-border bg-bg px-3 py-2 text-left transition-colors hover:border-accent/50"
    >
      <span className="min-w-0">
        <span className="block text-sm font-medium text-text">{label}</span>
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
      <span className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-200 ${checked ? 'bg-accent' : 'bg-border'}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all duration-200 ${checked ? 'left-[1.375rem]' : 'left-0.5'}`} />
      </span>
    </button>
  );
}

function TagsField({ value, onChange, draft, onDraftChange }) {
  const add = () => {
    const t = toTitleCase(draft).trim().replace(/,$/, '');
    if (t && t.length <= 50 && !value.includes(t)) onChange([...value, t]);
    onDraftChange('');
  };
  return (
    <div className="rounded-md border border-border bg-surface p-2 transition-colors focus-within:border-accent">
      <div className="flex flex-wrap gap-1.5">
        {value.map((t) => (
          <span key={t} className="animate-rise inline-flex items-center gap-1 rounded-full bg-surface-alt px-2.5 py-1 text-xs font-medium text-text">
            {t}
            <button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(value.filter((x) => x !== t))} className="text-muted hover:text-error">
              <X size={12} />
            </button>
          </span>
        ))}
        <input
          value={draft}
          onChange={(e) => onDraftChange(toTitleCase(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); }
            if (e.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1));
          }}
          onBlur={add}
          placeholder={value.length ? 'Add tag' : 'Type a tag and press Enter'}
          className="min-h-8 min-w-32 flex-1 border-0 bg-transparent p-1 text-sm"
        />
      </div>
    </div>
  );
}

/* ---------- save progress (segmented bar, only the stages this save really runs) ---------- */

// Every save has a plan: images are uploaded only when new files were added, and old files are
// cleaned up only when some were removed. Each planned stage owns a slice of the 0-99 bar. While a
// stage runs the bar creeps toward the end of its slice and jumps forward when real progress arrives.
const STAGE_LABELS = {
  checking: 'Checking details',
  uploading: 'Uploading images',
  saving: 'Saving product',
  finishing: 'Finishing up',
  done: 'Done',
};
const STAGE_WEIGHTS_UPLOAD = { checking: 10, uploading: 70, saving: 15, finishing: 5 };
const STAGE_WEIGHTS_LIGHT = { checking: 25, saving: 60, finishing: 15 };

function planStages(hasUpload, hasCleanup) {
  const weights = hasUpload ? STAGE_WEIGHTS_UPLOAD : STAGE_WEIGHTS_LIGHT;
  const names = Object.keys(weights).filter((n) => n !== 'finishing' || hasCleanup);
  const total = names.reduce((sum, n) => sum + weights[n], 0);
  let at = 0;
  return names.map((name) => {
    const from = at;
    at += (weights[name] / total) * 99;
    return { name, label: STAGE_LABELS[name], from, to: at };
  });
}
const DEFAULT_PLAN = planStages(true, true);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function useSaveProgress(active) {
  const [stage, setStage] = useState('idle');
  const [detail, setDetail] = useState('');
  const [value, setValue] = useState(0);
  const [stages, setStages] = useState(DEFAULT_PLAN);
  const planRef = useRef(DEFAULT_PLAN);
  const target = useRef(0);
  const cap = useRef(0);

  // one animation loop: ease toward `target`, and trickle toward the stage cap
  useEffect(() => {
    if (!active) return undefined;
    let raf;
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(now - last, 64);
      last = now;
      if (target.current < cap.current - 0.5) {
        target.current += (cap.current - target.current) * 0.0009 * dt; // slow creep
      }
      setValue((v) => {
        const diff = target.current - v;
        if (Math.abs(diff) < 0.05) return target.current;
        return v + diff * Math.min(1, 0.012 * dt + 0.04);
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active]);

  const plan = useCallback((hasUpload, hasCleanup) => {
    const next = planStages(hasUpload, hasCleanup);
    planRef.current = next;
    setStages(next);
  }, []);

  const begin = useCallback((name, text = '') => {
    const st = planRef.current.find((x) => x.name === name);
    if (!st) return; // this stage is not part of the plan
    setStage(name);
    setDetail(text);
    target.current = Math.max(target.current, st.from);
    cap.current = st.to - 1;
  }, []);

  // real progress inside a stage: fraction 0..1
  const report = useCallback((name, fraction, text = '', capFraction) => {
    const st = planRef.current.find((x) => x.name === name);
    if (!st) return;
    const f = Math.min(1, Math.max(0, fraction || 0));
    target.current = Math.max(target.current, st.from + (st.to - st.from) * f);
    // while waiting for the current file, only creep to the end of ITS slice of the bar
    if (capFraction != null) cap.current = Math.max(target.current, st.from + (st.to - st.from) * capFraction - 1);
    setDetail(text);
  }, []);

  const complete = useCallback(() => {
    setStage('done');
    setDetail('');
    target.current = 100;
    cap.current = 100;
  }, []);

  const reset = useCallback(() => {
    setStage('idle');
    setDetail('');
    setValue(0);
    target.current = 0;
    cap.current = 0;
  }, []);

  return { stage, stages, detail, percent: Math.min(100, Math.round(value)), value, plan, begin, report, complete, reset };
}

// how full one stage's segment is, 0..1
const stageFill = (progress, st) => {
  if (progress.stage === 'done') return 1;
  return Math.min(1, Math.max(0, (progress.value - st.from) / Math.max(0.001, st.to - st.from)));
};

const PROGRESS_CSS = `
@keyframes pf-shimmer { from { transform: translateX(-100%); } to { transform: translateX(100%); } }
@keyframes pf-pop { 0% { transform: scale(.4); opacity: 0; } 60% { transform: scale(1.2); opacity: 1; } 100% { transform: scale(1); } }
@keyframes pf-stripes { from { background-position: 0 0; } to { background-position: 22.63px 0; } }
.pf-bar-fill { background-image: repeating-linear-gradient(135deg, rgba(255,255,255,.32) 0 8px, transparent 8px 16px); background-size: 22.63px 22.63px; animation: pf-stripes .7s linear infinite; }
.pf-bar-fill.pf-bar-done { animation: none; background-image: none; }
@media (prefers-reduced-motion: reduce) { .pf-anim, .pf-bar-fill { animation: none !important; } }
`;

function SaveButton({ progress, saving, copying, disabled, idleLabel }) {
  const done = progress.stage === 'done';
  const busy = saving && !done;
  const stageName = STAGE_LABELS[progress.stage];
  const label = done
    ? 'Saved'
    : busy
      ? `${progress.detail || stageName}`
      : copying
        ? 'Copying…'
        : idleLabel;
  return (
    <button
      type="submit"
      disabled={disabled}
      aria-busy={busy}
      style={{ background: 'linear-gradient(120deg, var(--brown), var(--accent))', color: 'var(--on-brown)' }}
      className="btn relative min-w-44 overflow-hidden transition-[filter,transform,min-width] hover:brightness-110 active:scale-95 disabled:opacity-60"
    >
      {/* bar that fills with the real percentage */}
      {saving && (
        <span
          aria-hidden="true"
          className={`pf-bar-fill ${done ? 'pf-bar-done' : ''} absolute inset-y-0 left-0 bg-white/25`}
          style={{ width: `${progress.value}%`, transition: 'width 120ms linear' }}
        />
      )}
      <span className="relative z-10 flex items-center justify-center gap-2">
        {done && <Check size={16} aria-hidden="true" className="pf-anim" style={{ animation: 'pf-pop .35s ease-out' }} />}
        <span className="truncate">{label}</span>
        {busy && <span className="tabular-nums font-semibold">{progress.percent}%</span>}
      </span>
    </button>
  );
}

// One bar split into a segment per planned stage. Finished segments are solid, the running one is striped.
function SaveStatus({ progress, saving }) {
  if (!saving) return null;
  const done = progress.stage === 'done';
  const text = done ? 'Done' : progress.detail || STAGE_LABELS[progress.stage] || 'Working';
  return (
    <div className="w-full max-w-sm" aria-live="polite">
      <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
        <span className="truncate font-medium text-text">{text}</span>
        <span className="shrink-0 tabular-nums text-muted">{progress.percent}%</span>
      </div>
      <div className="flex h-2 gap-1" aria-hidden="true">
        {progress.stages.map((st) => {
          const fill = stageFill(progress, st);
          const running = !done && progress.stage === st.name;
          return (
            <div key={st.name} title={st.label} className="relative h-full overflow-hidden rounded-full bg-surface-alt" style={{ flexGrow: st.to - st.from, flexBasis: 0 }}>
              <div
                className={`h-full rounded-full bg-accent ${running ? 'pf-bar-fill' : ''}`}
                style={{ width: `${fill * 100}%`, transition: 'width 120ms linear' }}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- floating notice (slides in from the right edge) ---------- */

function Notice({ notice, onClose }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setShown(true));
    const delay = notice.tone === 'success' ? 5000 : 8000;
    const hide = setTimeout(() => setShown(false), delay);
    const gone = setTimeout(() => onClose(notice.id), delay + 350);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(hide);
      clearTimeout(gone);
    };
  }, [notice.id, notice.tone, onClose]);

  const warn = notice.tone !== 'success';
  const Icon = warn ? AlertTriangle : CheckCircle2;
  return (
    <div
      role={warn ? 'alert' : 'status'}
      className={`pointer-events-auto flex items-start gap-2.5 rounded-lg border p-3 text-sm shadow-soft transition-all duration-300 ease-out ${
        warn ? 'border-warning/40 bg-warning-soft text-warning-fg' : 'border-success/40 bg-success-soft text-success-fg'
      } ${shown ? 'translate-x-0 opacity-100' : 'translate-x-[110%] opacity-0'}`}
    >
      <Icon size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
      {notice.imageUrl && (
        <img src={notice.imageUrl} alt="" className="size-12 shrink-0 rounded-md border border-current/20 object-cover" />
      )}
      <p className="min-w-0 flex-1 whitespace-pre-wrap break-words">{notice.text}</p>
      <button type="button" aria-label="Dismiss" onClick={() => { setShown(false); setTimeout(() => onClose(notice.id), 300); }} className="shrink-0 opacity-70 hover:opacity-100">
        <X size={15} />
      </button>
    </div>
  );
}

// Thumbnail: small server-resized preview first, then the full file, then a placeholder.
// No lazy loading: inside the sliding drawer it could leave the image blank.
function Thumb({ id, url, className }) {
  const preview = id ? productService.getThumbUrl?.(id) ?? null : null;
  const [src, setSrc] = useState(preview || url);
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    setSrc(preview || url);
    setBroken(false);
  }, [preview, url]);
  if (broken || !src) {
    return (
      <span className="grid h-full w-full place-items-center bg-surface-alt text-muted" title="Image could not be loaded">
        <ImagePlus size={22} aria-hidden="true" />
      </span>
    );
  }
  return (
    <img
      src={src}
      alt=""
      decoding="async"
      draggable={false}
      className={className}
      onError={() => {
        if (url && src !== url) setSrc(url);
        else setBroken(true);
      }}
    />
  );
}

/* ---------- extra details: name picked from a list, value typed ---------- */

function AttributesField({ rows, onChange, errors, onClearError, listError }) {
  const [editingSizeId, setEditingSizeId] = useState(null);
  const usedNames = rows.map((row) => attrName(row).toLowerCase()).filter(Boolean);
  const update = (id, patch) => {
    onChange(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
    onClearError(id);
  };
  const updateSizeOption = (row, id, patch) => {
    update(row.id, {
      sizeOptions: row.sizeOptions.map((option) => {
        if (option.id !== id) return option;
        const next = { ...option, ...patch };
        if (patch.width !== undefined) next.widthCustomized = true;
        if (patch.height !== undefined) next.heightCustomized = true;
        if (!row.sizePricingConfigured && (patch.width !== undefined || patch.height !== undefined)) {
          const nextArea = Number(next.width) * Number(next.height);
          const standardArea = Number(row.standardSize.width) * Number(row.standardSize.height);
          if (nextArea <= standardArea) next.priceDifference = '0';
        }
        return next;
      }),
    });
  };
  const configureSizes = (row) => {
    const sizeOptions = row.values
      .filter((value) => !sameValue(value, 'Standard'))
      .map((label) => ({ ...sizeDraft(), label }));
    update(row.id, {
      sizeConfigured: true,
      standardSize: { label: 'Standard', width: '', height: '' },
      sizeOptions,
      sizePricingConfigured: true,
      sizePricing: { mode: 'fixed', amount: '' },
    });
    setEditingSizeId(row.id);
  };
  const updateStandardSize = (row, patch) => {
    const standardSize = { ...row.standardSize, ...patch };
    const standardArea = Number(standardSize.width) * Number(standardSize.height);
    const sizeOptions = row.sizePricingConfigured ? row.sizeOptions : row.sizeOptions.map((option) => (
      Number(option.width) * Number(option.height) <= standardArea ? { ...option, priceDifference: '0' } : option
    ));
    update(row.id, { standardSize, sizeOptions });
  };
  const updateSizeAdjustment = (row, axis, value) => {
    const sizeAdjustments = { ...row.sizeAdjustments, [axis]: value };
    const sizeOptions = value === '' && row.sizeAdjustments[axis] !== ''
      ? row.sizeOptions.map((option) => ({
          ...option,
          [axis]: String(sizeOptionDimensions(row, option)[axis]),
        }))
      : row.sizeOptions;
    update(row.id, { sizeAdjustments, sizeOptions });
  };
  const changeSizeUnit = (row, sizeUnit) => {
    const factor = unitInches[row.sizeUnit] / unitInches[sizeUnit];
    const convert = (value) => value === '' || value == null
      ? value
      : String(Math.round(Number(value) * factor * 10000) / 10000);
    const standardSize = {
      ...row.standardSize,
      width: convert(row.standardSize.width),
      height: convert(row.standardSize.height),
    };
    const sizeOptions = row.sizeOptions.map((option) => ({
      ...option,
      width: convert(option.width),
      height: convert(option.height),
    }));
    const sizeAdjustments = {
      width: convert(row.sizeAdjustments.width),
      height: convert(row.sizeAdjustments.height),
    };
    const amountFactor = unitInches[sizeUnit] / unitInches[row.sizeUnit];
    const sizePricing = row.sizePricing.mode === 'perArea'
      ? {
          ...row.sizePricing,
          amount: row.sizePricing.amount === ''
            ? ''
            : String(Math.round(Number(row.sizePricing.amount) * amountFactor ** 2 * 1000000) / 1000000),
        }
      : row.sizePricing;
    update(row.id, { sizeUnit, standardSize, sizeOptions, sizeAdjustments, sizePricing });
  };
  const setGlobalPricing = (row, patch) => update(row.id, {
    sizePricing: { ...row.sizePricing, ...patch },
    sizePricingConfigured: true,
  });
  const toggle = (row, value) => {
    const has = row.values.some((v) => sameValue(v, value));
    update(row.id, { values: has ? row.values.filter((v) => !sameValue(v, value)) : [...row.values, value] });
  };
  const commit = (row) => {
    const parts = String(row.draft || '').split(',').map(cleanValue).filter(Boolean);
    if (!parts.length) return;
    const next = [...row.values];
    parts.forEach((p) => { if (!next.some((v) => sameValue(v, p))) next.push(p); });
    update(row.id, { values: next, draft: '' });
  };
  return (
    <div className="min-w-0 space-y-3">
      {rows.map((row) => {
        const err = errors[row.id] || {};
        const hasError = Boolean(err.name || err.value || err.size);
        const name = attrName(row);
        const nameOptions = ATTRIBUTE_NAME_OPTIONS.filter((option) => (
          !ATTRIBUTE_PRESETS.includes(option.value)
          || !usedNames.includes(option.value.toLowerCase())
          || name.toLowerCase() === option.value.toLowerCase()
        ));
        const suggestions = suggestionsFor(name);
        const extra = row.values.filter((v) => !suggestions.some((s) => sameValue(s, v)));
        const colorRow = /^colou?rs?$/i.test(name);
        const sizeAttribute = sizeAttributeForRow(row);
        const sizeEditorOpen = editingSizeId === row.id;
        const chip = (label, on, onClick, key = label) => (
          <button
            key={key}
            type="button"
            aria-pressed={on}
            onClick={onClick}
            className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
              on ? 'border-accent bg-accent text-on-accent' : 'border-border bg-surface text-text hover:border-accent/60'
            }`}
          >
            {colorRow && cssColor(label) && <span aria-hidden="true" className="size-3 shrink-0 rounded-full border border-black/20" style={{ backgroundColor: label }} />}
            {on && <Check size={12} aria-hidden="true" className="shrink-0" />}
            <span className="truncate">{label}</span>
          </button>
        );
        return (
          <div
            key={row.id}
            data-field-error={hasError ? '' : undefined}
            tabIndex={hasError ? -1 : undefined}
            className={`animate-rise min-w-0 space-y-3 rounded-md p-3 ${hasError ? 'border border-error/60 bg-error/5' : 'border border-border bg-bg'}`}
          >
            <div className="flex min-w-0 items-start gap-2">
              <div className="min-w-0 flex-1 space-y-2">
                <SelectInput
                  aria-label="Detail name"
                  value={row.preset}
                  onChange={(preset) => {
                    if (preset === 'Size' && !row.sizeConfigured) {
                      const sizeOptions = row.values
                        .filter((value) => !sameValue(value, 'Standard'))
                        .map((label) => ({ ...sizeDraft(), label }));
                      update(row.id, {
                        preset,
                        sizeConfigured: true,
                        standardSize: { label: 'Standard', width: '', height: '' },
                        sizeOptions,
                        sizePricingConfigured: true,
                        sizePricing: { mode: 'fixed', amount: '' },
                      });
                      setEditingSizeId(row.id);
                    } else {
                      update(row.id, { preset });
                    }
                  }}
                  options={nameOptions}
                  placeholder="Choose a name…"
                  error={row.preset === ATTR_CUSTOM ? '' : err.name}
                  size="sm"
                  className="min-w-0"
                />
                {row.preset === ATTR_CUSTOM && (
                  <>
                    <input
                      aria-label="Custom detail name"
                      value={row.customName}
                      maxLength={40}
                      onChange={(e) => update(row.id, { customName: toTitleCase(e.target.value) })}
                      placeholder="e.g. Neckline"
                      aria-invalid={Boolean(err.name) || undefined}
                      className={`${inputCls(err.name)} h-10 min-w-0`}
                    />
                    {err.name && <p className="text-xs font-medium text-error">{err.name}</p>}
                  </>
                )}
              </div>
              <button
                type="button"
                aria-label="Remove this detail"
                onClick={() => { onChange(rows.filter((r) => r.id !== row.id)); onClearError(row.id); }}
                className="grid size-10 shrink-0 place-items-center rounded-md border border-border text-muted transition-colors hover:border-error/50 hover:bg-error/10 hover:text-error"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>

            {/^size$/i.test(name) && row.sizeConfigured && sizeEditorOpen ? (
              <div className="space-y-3">
                <div className="space-y-2 border-b border-border pb-3">
                  <p className="text-xs font-semibold text-text">Standard size (included in the product price)</p>
                  <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    <input
                      aria-label="Standard size label"
                      value={row.standardSize.label}
                      maxLength={40}
                      onChange={(event) => updateStandardSize(row, { label: event.target.value })}
                      placeholder="Standard"
                      className={`${inputCls(err.size)} h-10 min-w-0`}
                    />
                    <input
                      aria-label={`Standard size width in ${row.sizeUnit}`}
                      type="number"
                      min="0.01"
                      max="100000"
                      step="any"
                      value={row.standardSize.width}
                      onChange={(event) => updateStandardSize(row, { width: normalizeNumberInput(event.target.value) })}
                      placeholder={`Width (${row.sizeUnit})`}
                      className={`${inputCls(err.size)} h-10 min-w-0`}
                    />
                    <input
                      aria-label={`Standard size height in ${row.sizeUnit}`}
                      type="number"
                      min="0.01"
                      max="100000"
                      step="any"
                      value={row.standardSize.height}
                      onChange={(event) => updateStandardSize(row, { height: normalizeNumberInput(event.target.value) })}
                      placeholder={`Height (${row.sizeUnit})`}
                      className={`${inputCls(err.size)} h-10 min-w-0`}
                    />
                    <SelectInput
                      aria-label="Size measurement unit"
                      value={row.sizeUnit}
                      onChange={(sizeUnit) => changeSizeUnit(row, sizeUnit)}
                      options={SIZE_UNITS}
                      size="sm"
                      className="min-w-0"
                    />
                  </div>
                </div>
                <div className="grid min-w-0 grid-cols-1 gap-3 border-b border-border pb-3 sm:grid-cols-2">
                  <SelectInput
                    label="Price adjustment"
                    aria-label="Size price adjustment mode"
                    value={row.sizePricing.mode}
                    onChange={(mode) => setGlobalPricing(row, { mode })}
                    options={SIZE_PRICING_MODES}
                    size="sm"
                    className="min-w-0"
                  />
                  <label className="min-w-0 text-xs font-medium text-muted">
                    {row.sizePricing.mode === 'perArea' ? `Rate per square ${row.sizeUnit} (Rs)` : 'Fixed price amount (Rs)'}
                    <input
                      aria-label={row.sizePricing.mode === 'perArea' ? 'Price per square unit' : 'Fixed size price difference'}
                      type="number"
                      min="0"
                      max="1000000"
                      step="any"
                      value={row.sizePricing.amount}
                      onChange={(event) => setGlobalPricing(row, { amount: normalizeNumberInput(event.target.value) })}
                      placeholder="0"
                      className={`${inputCls(err.size)} mt-1 h-10`}
                    />
                  </label>
                  <div className="grid min-w-0 grid-cols-2 gap-2 sm:col-span-2">
                    <label className="min-w-0 text-xs font-medium text-muted">
                      Width change per size step ({row.sizeUnit})
                      <input
                        aria-label={`Global width adjustment in ${row.sizeUnit}`}
                        type="number"
                        min="-100000"
                        max="100000"
                        step="any"
                        value={row.sizeAdjustments.width}
                        onChange={(event) => updateSizeAdjustment(row, 'width', normalizeNumberInput(event.target.value))}
                        placeholder="0"
                        className={`${inputCls(err.size)} mt-1 h-10`}
                      />
                    </label>
                    <label className="min-w-0 text-xs font-medium text-muted">
                      Height change per size step ({row.sizeUnit})
                      <input
                        aria-label={`Global height adjustment in ${row.sizeUnit}`}
                        type="number"
                        min="-100000"
                        max="100000"
                        step="any"
                        value={row.sizeAdjustments.height}
                        onChange={(event) => updateSizeAdjustment(row, 'height', normalizeNumberInput(event.target.value))}
                        placeholder="0"
                        className={`${inputCls(err.size)} mt-1 h-10`}
                      />
                    </label>
                  </div>
                </div>
                {[...row.sizeOptions].sort((a, b) => compareSizeLabels(a.label, b.label)).map((option) => {
                  const dimensions = sizeOptionDimensions(row, option);
                  const difference = getSizePriceDifference(sizeAttribute, option.label);
                  return (
                    <div key={option.id} className="grid min-w-0 grid-cols-1 items-end gap-2 border-b border-border py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                      <input
                        aria-label="Size option label"
                        value={option.label}
                        maxLength={40}
                        onChange={(event) => updateSizeOption(row, option.id, { label: event.target.value })}
                        placeholder="e.g. Medium (M)"
                        className={`${inputCls(err.size)} h-10 min-w-0`}
                      />
                      <div className="flex min-w-0 gap-2">
                        <input
                          aria-label={`${option.label || 'Size'} width in ${row.sizeUnit}`}
                          type="number"
                          min="0.01"
                          max="100000"
                          step="any"
                          value={dimensions.width > 0 ? dimensions.width : ''}
                          onChange={(event) => updateSizeOption(row, option.id, { width: normalizeNumberInput(event.target.value) })}
                          placeholder={`Width (${row.sizeUnit})`}
                          className={`${inputCls(err.size)} h-10 min-w-0`}
                        />
                        <input
                          aria-label={`${option.label || 'Size'} height in ${row.sizeUnit}`}
                          type="number"
                          min="0.01"
                          max="100000"
                          step="any"
                          value={dimensions.height > 0 ? dimensions.height : ''}
                          onChange={(event) => updateSizeOption(row, option.id, { height: normalizeNumberInput(event.target.value) })}
                          placeholder={`Height (${row.sizeUnit})`}
                          className={`${inputCls(err.size)} h-10 min-w-0`}
                        />
                      </div>
                      <div className="flex min-w-0 items-center justify-between gap-2 sm:justify-end">
                        <span className="text-xs text-muted">
                          {difference > 0 ? `+${rs(difference)}` : 'Base price'}
                        </span>
                        <button
                          type="button"
                          aria-label={`Remove size ${option.label || ''}`}
                          onClick={() => update(row.id, { sizeOptions: row.sizeOptions.filter((item) => item.id !== option.id) })}
                          className="grid size-10 shrink-0 place-items-center rounded-md border border-border text-muted transition-colors hover:border-error/50 hover:bg-error/10 hover:text-error"
                        >
                          <X size={15} aria-hidden="true" />
                        </button>
                      </div>
                      <p className="col-span-full text-xs text-muted">
                        {option.label || 'Size'} · {describeSize(sizeAttribute, option.label) || 'Dimensions not set'}
                      </p>
                    </div>
                  );
                })}
                <button
                  type="button"
                  onClick={() => update(row.id, { sizeOptions: [...row.sizeOptions, sizeDraft()] })}
                  className="w-full rounded-md border border-dashed border-border px-3 py-2 text-sm font-medium text-muted transition-colors hover:border-accent hover:text-accent"
                >
                  Add a size
                </button>
                <div className="flex justify-end border-t border-border pt-3">
                  <button
                    type="button"
                    onClick={() => setEditingSizeId(null)}
                    className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-accent px-4 text-sm font-semibold text-on-accent transition-opacity hover:opacity-90"
                  >
                    <Check size={16} aria-hidden="true" />
                    Done
                  </button>
                </div>
                {err.size && <p role="alert" className="text-xs font-medium text-error">{err.size}</p>}
              </div>
            ) : (
            <>
            {/^size$/i.test(name) && row.sizeConfigured ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-text">Configured sizes</p>
                  <button
                    type="button"
                    onClick={() => setEditingSizeId(row.id)}
                    className="min-h-9 rounded-md border border-border px-3 text-xs font-semibold text-text transition-colors hover:border-accent hover:text-accent"
                  >
                    Edit sizes
                  </button>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                  <span>{row.standardSize.label}: {describeSize(sizeAttribute, row.standardSize.label) || 'Dimensions not set'} · Standard price</span>
                  {[...row.sizeOptions].sort((a, b) => compareSizeLabels(a.label, b.label)).map((option) => (
                    <span key={option.id}>
                      {option.label || 'Unnamed'}: {describeSize(sizeAttribute, option.label) || 'Dimensions not set'} · {getSizePriceDifference(sizeAttribute, option.label) > 0
                        ? `+${rs(getSizePriceDifference(sizeAttribute, option.label))}`
                        : 'Standard price'}
                    </span>
                  ))}
                </div>
              </div>
            ) : (
            <>
            {(suggestions.length > 0 || extra.length > 0) && (
              <div className="flex min-w-0 flex-wrap gap-1.5">
                {suggestions.map((s) => chip(s, row.values.some((v) => sameValue(v, s)), () => toggle(row, s)))}
                {extra.map((v) => chip(v, true, () => toggle(row, v), `x-${v}`))}
              </div>
            )}

            <div className="min-w-0">
              <div className="flex min-w-0 gap-2">
                <input
                  aria-label="Add a value"
                  aria-invalid={Boolean(err.value) || undefined}
                  value={row.draft}
                  maxLength={60}
                  onChange={(e) => update(row.id, { draft: e.target.value })}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); commit(row); } }}
                  placeholder="Type a value and press Add"
                  className={`${inputCls(err.value)} h-10 min-w-0 flex-1`}
                />
                <button
                  type="button"
                  onClick={() => commit(row)}
                  className="h-10 shrink-0 rounded-md border border-border px-3 text-sm font-medium text-muted transition-colors hover:border-accent hover:text-accent"
                >
                  Add
                </button>
              </div>
              {err.value && <p className="mt-1 text-xs font-medium text-error">{err.value}</p>}
            </div>
            {/size/i.test(name) && (
              <button type="button" onClick={() => configureSizes(row)} className="text-left text-xs font-medium text-accent underline underline-offset-2">
                Configure standard and custom sizes
              </button>
            )}
            </>
            )}
            </>
            )}
          </div>
        );
      })}
      <button
        type="button"
        onClick={() => onChange([...rows, attrRow()])}
        disabled={rows.length >= ATTR_MAX}
        className="w-full rounded-md border border-dashed border-border px-3 py-2.5 text-sm font-medium text-muted transition-colors hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-50"
      >
        {rows.length ? 'Add another detail' : 'Add a detail'}
      </button>
      {listError && <p role="alert" className="text-xs font-medium text-error">{listError}</p>}
    </div>
  );
}

/* ---------- one customization: fixed price, per-unit pricing, or customer text ---------- */

function OptionFields({ value, errors, onChange }) {
  const perUnit = value.type === 'perUnit';
  const area = perUnit && isAreaUnit(value.unit);
  const units = UNIT_PRESETS.some((u) => u.value === value.unit) || !value.unit
    ? UNIT_PRESETS
    : [...UNIT_PRESETS, { value: value.unit, label: value.unit }];
  return (
    <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-6">
      <div className="min-w-0 sm:col-span-6">
        <input
          aria-label="Customization name"
          value={value.label}
          maxLength={60}
          onChange={(e) => onChange('label', e.target.value)}
          placeholder="e.g. Embroidery, Banner size"
          aria-invalid={Boolean(errors.label) || undefined}
          className={`${inputCls(errors.label)} h-10 min-w-0`}
        />
        {errors.label && <p className="mt-1 text-xs font-medium text-error">{errors.label}</p>}
      </div>
      <div className="min-w-0 sm:col-span-2">
        <SelectInput
          aria-label="Pricing type"
          value={value.type}
          onChange={(type) => {
            onChange('type', type);
            if (type !== 'perUnit') onChange('chargeBeyondStandard', false);
          }}
          options={PRICING_TYPE_OPTIONS}
          size="sm"
          className="min-w-0"
        />
      </div>
      <div className={`min-w-0 ${perUnit ? 'sm:col-span-2' : 'sm:col-span-4'}`}>
        <input
          aria-label={perUnit ? 'Rate in rupees per unit' : 'Customization price in rupees'}
          value={value.price}
          onChange={(e) => onChange('price', e.target.value)}
          type="number"
          min="0"
          max="1000000"
          step="any"
          inputMode="decimal"
          placeholder={perUnit ? 'Rs per unit' : 'PKR'}
          aria-invalid={Boolean(errors.price) || undefined}
          className={`${inputCls(errors.price)} h-10 min-w-0`}
        />
        {errors.price && <p className="mt-1 text-xs font-medium text-error">{errors.price}</p>}
      </div>
      {perUnit && (
        <div className="min-w-0 sm:col-span-2">
          <SelectInput
            aria-label="Unit"
            value={value.unit}
            onChange={(unit) => {
              onChange('unit', unit);
              if (!isAreaUnit(unit)) onChange('chargeBeyondStandard', false);
            }}
            options={units}
            error={errors.unit}
            size="sm"
            className="min-w-0"
          />
        </div>
      )}
      {area && (
        <div className="min-w-0 space-y-2 sm:col-span-6">
          <label className="flex items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              checked={Boolean(value.chargeBeyondStandard)}
              onChange={(e) => onChange('chargeBeyondStandard', e.target.checked)}
              className="size-4 shrink-0 accent-accent"
            />
            Charge only for area above the included standard size
          </label>
          {value.chargeBeyondStandard && (
            <div className="grid min-w-0 grid-cols-2 gap-2">
              <label className="min-w-0 text-xs font-medium text-muted">
                Standard width ({value.unit.replace(/^sq\s+/i, '')})
                <input
                  type="number"
                  min="0.01"
                  max="100000"
                  step="any"
                  value={value.standardWidth ?? ''}
                  onChange={(e) => onChange('standardWidth', normalizeNumberInput(e.target.value))}
                  aria-invalid={Boolean(errors.standardWidth) || undefined}
                  className={`${inputCls(errors.standardWidth)} mt-1 h-10`}
                />
                {errors.standardWidth && <span className="mt-1 block text-error">{errors.standardWidth}</span>}
              </label>
              <label className="min-w-0 text-xs font-medium text-muted">
                Standard height ({value.unit.replace(/^sq\s+/i, '')})
                <input
                  type="number"
                  min="0.01"
                  max="100000"
                  step="any"
                  value={value.standardHeight ?? ''}
                  onChange={(e) => onChange('standardHeight', normalizeNumberInput(e.target.value))}
                  aria-invalid={Boolean(errors.standardHeight) || undefined}
                  className={`${inputCls(errors.standardHeight)} mt-1 h-10`}
                />
                {errors.standardHeight && <span className="mt-1 block text-error">{errors.standardHeight}</span>}
              </label>
              <p className="text-xs text-muted sm:col-span-2">Smaller sizes keep the base price; only the extra area is charged at the rate above.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------- image grid used for the custom-product sample images ---------- */

// Same look as the product image grid: square cells that always fit the column, so nothing scrolls sideways.
// Items: existing { key, kind: 'existing', id, url }  new { key, kind: 'new', file, url }
function ImageGrid({ items, onChange, label, hint, max = 15, maxSizeMB = 25, error, disabled, onNotice }) {
  const input = useRef(null);
  const [over, setOver] = useState(false);

  const add = (list) => {
    const incoming = Array.from(list || []);
    const images = incoming.filter(isImageFile);
    if (images.length < incoming.length) onNotice?.('Please choose image files only.');
    const fine = images.filter((file) => file.size <= maxSizeMB * 1024 * 1024);
    if (fine.length < images.length) onNotice?.(`Images must be ${maxSizeMB} MB or smaller. Larger ones were skipped.`);
    const room = Math.max(0, max - items.length);
    if (fine.length > room) onNotice?.(`You can add up to ${max} images. The extra ones were skipped.`);
    const created = fine.slice(0, room).map((file) => {
      const url = URL.createObjectURL(file);
      return { key: url, kind: 'new', file, url, name: '' };
    });
    if (created.length) onChange([...items, ...created]);
  };
  const remove = (item) => {
    if (item.file) URL.revokeObjectURL(item.url);
    onChange(items.filter((x) => x !== item));
  };
  const makeMain = (item) => onChange([item, ...items.filter((x) => x !== item)]);

  return (
    <div
      data-field-error={error ? '' : undefined}
      tabIndex={error ? -1 : undefined}
      className={`min-w-0 rounded-md ${error ? 'border border-error/60 bg-error/5 p-2' : ''}`}
    >
      <div className="mb-1.5 flex items-baseline justify-between gap-2 text-xs font-medium">
        <span className={error ? 'text-error' : 'text-text'}>{label}</span>
        <span className="font-normal text-muted">{items.length}/{max}</span>
      </div>
      {hint && <p className="mb-2 text-xs text-muted">{hint}</p>}
      <button
        type="button"
        disabled={disabled || items.length >= max}
        onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}
        className={`flex w-full items-center justify-center gap-3 rounded-md border border-dashed px-4 py-5 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
          over
            ? 'border-accent bg-accent-soft text-accent'
            : error
              ? 'border-error bg-error/5 text-error'
              : 'border-border bg-bg text-muted hover:border-accent hover:bg-accent-soft hover:text-accent'
        }`}
      >
        <ImagePlus size={22} className="shrink-0" aria-hidden="true" />
        <span className="text-left">
          <span className="block font-medium">Click to upload images</span>
          <span className="block text-xs opacity-80">Select several at once, or drag and drop them here</span>
        </span>
      </button>
      {error && <p role="alert" className="mt-2 text-xs font-medium text-error">{error}</p>}
      {items.length > 0 && (
        <div className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-4">
          {items.map((item, i) => (
            <div key={item.key} className="group relative aspect-square min-w-0 overflow-hidden rounded-md border border-border bg-bg">
              <Thumb id={item.id} url={item.url} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
              {i === 0 && <span className="absolute left-1.5 top-1.5 rounded-full bg-accent px-2 py-0.5 text-[10px] font-medium text-white">Main</span>}
              <div className="absolute inset-x-0 bottom-0 flex justify-end gap-1 bg-gradient-to-t from-black/50 to-transparent p-1.5 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100">
                {i !== 0 && (
                  <button type="button" aria-label="Make main" onClick={() => makeMain(item)} className="grid h-7 w-7 place-items-center rounded bg-white/90 text-black"><Star size={14} /></button>
                )}
                <button type="button" aria-label="Remove image" onClick={() => remove(item)} className="grid h-7 w-7 place-items-center rounded bg-white/90 text-black"><X size={14} /></button>
              </div>
            </div>
          ))}
        </div>
      )}
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
    </div>
  );
}

/* ---------- product picker (opens like a file-chooser box) ---------- */

// Design name of one image: plain text with an Edit button. The input only appears after Edit.
function DesignNameRow({ name, onSave, invalid = false }) {
  const [editing, setEditing] = useState(false);
  if (!editing) {
    return (
      <div className="mt-1.5 flex min-w-0 items-center justify-between gap-1">
        <span className={`min-w-0 flex-1 truncate text-xs font-medium ${invalid ? 'text-error' : 'text-text'}`} title={name}>{name}</span>
        <button type="button" onClick={() => setEditing(true)} aria-label={`Edit the name of ${name}`} className="grid size-6 shrink-0 place-items-center rounded text-muted transition-colors hover:bg-surface-alt hover:text-text">
          <Pencil size={12} aria-hidden="true" />
        </button>
      </div>
    );
  }
  const finish = (value) => {
    const next = value.trim();
    if (next) onSave(next);
    setEditing(false);
  };
  return (
    <input
      autoFocus
      defaultValue={name}
      maxLength={100}
      aria-label="Design name"
      aria-invalid={invalid || undefined}
      onBlur={(e) => finish(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); finish(e.currentTarget.value); }
        if (e.key === 'Escape') { e.stopPropagation(); setEditing(false); }
      }}
      className={`${inputCls(false)} mt-1.5 !h-8 !px-2 text-xs`}
    />
  );
}

const PAGE = 12;

function ProductPicker({ open, customMode, onClose, onPick }) {
  const [term, setTerm] = useState('');
  const dispatch = useDispatch();
  const all = useSelector(selectAllProducts); // instant: rows already in the store
  const [shown, setShown] = useState(PAGE);
  const [status, setStatus] = useState('idle'); // idle | refreshing | failed
  const [selected, setSelected] = useState(null);

  // Show the store rows right away, then top up with any rows it does not have yet.
  const load = useCallback(async () => {
    setStatus('refreshing');
    try {
      await dispatch(fetchAllProducts()).unwrap();
      setStatus('idle');
    } catch {
      setStatus('failed');
    }
  }, [dispatch]);

  // The store already has the products: only hit the network if it is empty.
  // (Re-fetching all rows replaced every product in the store and re-rendered
  // the whole admin page behind this drawer, which froze the UI on pick.)
  const hadRows = useRef(false);
  hadRows.current = all.length > 0;
  useEffect(() => {
    if (open && !hadRows.current) load();
  }, [open, load]);

  const query = term.trim().toLowerCase();
  const matches = useMemo(() => {
    const list = all
      .filter((p) => Boolean(p.isCustom) === Boolean(customMode))
      .filter((p) => !query || [p.name, p.category, p.group, p.description, ...(p.tags || [])]
        .some((v) => String(v || '').toLowerCase().includes(query)))
      .sort((a, b) => new Date(b.$createdAt) - new Date(a.$createdAt));
    return list;
  }, [all, customMode, query]);
  const rows = matches.slice(0, shown);
  const total = matches.length;

  useEffect(() => { setShown(PAGE); }, [query, customMode, open]);

  useEffect(() => {
    if (!open) { setTerm(''); setSelected(null); return undefined; }
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  if (!open) return null;
  const hasMore = rows.length < total;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Choose a product"
        onClick={(e) => e.stopPropagation()}
        className="animate-rise flex h-[min(85vh,640px)] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-border bg-bg shadow-soft sm:rounded-2xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-text">Choose a product</h3>
            <p className="text-xs text-muted">Its details and images will be copied into this form.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid size-9 place-items-center rounded-md text-muted hover:bg-surface-alt hover:text-text">
            <X size={18} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-4">
          {status === 'refreshing' && all.length === 0 && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="animate-pulse rounded-lg border border-border bg-surface p-2">
                  <div className="aspect-square rounded-md bg-surface-alt" />
                  <div className="mt-2 h-3 w-3/4 rounded bg-surface-alt" />
                </div>
              ))}
            </div>
          )}

          {status === 'failed' && all.length === 0 && (
            <div className="grid h-full place-items-center text-center">
              <div>
                <p className="text-sm text-text">Could not load products.</p>
                <button type="button" onClick={load} className="mt-2 text-sm font-medium text-accent hover:underline">Try again</button>
              </div>
            </div>
          )}

          {!(status === 'refreshing' && all.length === 0) && !(status === 'failed' && all.length === 0) && rows.length === 0 && (
            <div className="grid h-full place-items-center text-center text-sm text-muted">
              {query ? `No products match “${term.trim()}”.` : 'No products yet.'}
            </div>
          )}

          {rows.length > 0 && (
            <>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {rows.map((p) => {
                  const active = selected?.$id === p.$id;
                  const img = productService.getMainImageUrl(p);
                  const imgId = p.imageIds?.[0];
                  return (
                    <li key={p.$id}>
                      <button
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSelected(p)}
                        onDoubleClick={() => onPick(p)}
                        className={`group relative block w-full rounded-lg border p-2 text-left transition-all ${
                          active ? 'border-accent bg-accent-soft ring-2 ring-accent/40' : 'border-border bg-surface hover:border-accent/50'
                        }`}
                      >
                        <span className="relative block aspect-square overflow-hidden rounded-md bg-surface-alt">
                          {img ? (
                            <Thumb id={imgId} url={img} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                          ) : (
                            <span className="grid h-full w-full place-items-center text-muted"><ImagePlus size={22} aria-hidden="true" /></span>
                          )}
                          {active && (
                            <span className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-accent text-white shadow-soft">
                              <Check size={14} aria-hidden="true" />
                            </span>
                          )}
                        </span>
                        <span className="mt-2 block truncate text-sm font-medium text-text">{p.name}</span>
                        <span className="block truncate text-xs text-muted">{rs(p.price)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {hasMore && (
                <button
                  type="button"
                  onClick={() => setShown((n) => n + PAGE)}
                  className="mt-4 w-full rounded-md border border-border py-2 text-sm font-medium text-muted transition-colors hover:border-accent hover:text-accent"
                >
                  Load more
                </button>
              )}
            </>
          )}
        </div>

        {/* search sits at the bottom, like the file name bar of a file chooser */}
        <footer className="space-y-3 border-t border-border bg-surface px-4 py-3">
          <div className="relative">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
            <input
              value={term}
              onChange={(e) => setTerm(toTitleCase(e.target.value))}
              placeholder="Search products by name…"
              aria-label="Search products"
              className={`${inputCls()} h-10 pl-9`}
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <p className="min-w-0 flex-1 truncate text-xs text-muted">{selected ? selected.name : 'Select one product'}</p>
            <div className="flex gap-2">
              <button type="button" onClick={onClose} className="btn btn-ghost">Cancel</button>
              <button
                type="button"
                disabled={!selected}
                onClick={() => onPick(selected)}
                style={{ background: 'linear-gradient(120deg, var(--brown), var(--accent))', color: 'var(--on-brown)' }}
                className="btn min-w-28 transition-[filter,transform] hover:brightness-110 active:scale-95 disabled:opacity-50"
              >
                Use product
              </button>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}

/* ---------- the drawer ---------- */

// props: open, product (null = add), categories[], groups[], onClose, onSaved
export default function ProductForm({ open, product, categories = [], groups = [], onClose, onSaved, onResume, mode = 'normal' }) {
  const dispatch = useDispatch();
  const sales = useSelector(selectSalesList);
  const allProducts = useSelector(selectAllProducts);
  const allSaleOptions = useSelector(selectSaleOptions);
  const editing = Boolean(product);
  const customMode = mode === 'custom';
  const draftKey = `ronak:product-form:${mode}:${product?.$id || 'new'}`;
  const [savedDraft] = useState(() => {
    try {
      return readProductFormDraft(draftKey);
    } catch (error) {
      console.error('Could not access the saved product draft:', error);
      return null;
    }
  });
  const [draftRestoreComplete, setDraftRestoreComplete] = useState(!savedDraft);
  const [hasUnsavedDraft, setHasUnsavedDraft] = useState(Boolean(savedDraft));
  const [clearingDraft, setClearingDraft] = useState(false);
  const [draftImageWarning, setDraftImageWarning] = useState('');
  const [draftStorageError, setDraftStorageError] = useState('');
  const fileInput = useRef(null);
  const formRef = useRef(null);
  const draftFilesSaveRef = useRef(Promise.resolve());
  const initialDraftSnapshotRef = useRef(null);
  const initialImageDraftSnapshotRef = useRef(null);

  const [form, setForm] = useState(() => formFromDraft(product, savedDraft));
  const [customOptions, setCustomOptions] = useState(() =>
    Array.isArray(savedDraft?.customOptions) ? savedDraft.customOptions : optionsFromProduct(product)
  );
  const [optionDrafts, setOptionDrafts] = useState(() =>
    Array.isArray(savedDraft?.optionDrafts) ? savedDraft.optionDrafts : [optionDraft()]
  );
  const [optionErrors, setOptionErrors] = useState({});
  const [optionListError, setOptionListError] = useState('');
  const [editingOptionId, setEditingOptionId] = useState(savedDraft?.editingOptionId || null);
  const [optionEdit, setOptionEdit] = useState(() => savedDraft?.optionEdit || { label: '', price: '', type: 'fixed', unit: 'sq inch' });
  const [tagDraft, setTagDraft] = useState(savedDraft?.tagDraft || '');
  const [extraAttributes, setExtraAttributes] = useState(() => (
    Array.isArray(savedDraft?.extraAttributes) ? savedDraft.extraAttributes : parseAttributes(product?.extraAttributes)
  ));
  const [attrErrors, setAttrErrors] = useState({});
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const progress = useSaveProgress(saving);
  const [dragOver, setDragOver] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [copying, setCopying] = useState(false);
  const [notices, setNotices] = useState([]);
  const [moreOpen, setMoreOpen] = useState(() => (
    savedDraft ? Boolean(savedDraft.moreOpen) : Boolean(product && (product.discountName || product.costPrice || product.priceAdvance || product.priceCOD))
  ));

  // Images in display order. Existing: { key, id, url }  New (uploaded on save): { key, file, url }
  const [images, setImages] = useState(() => initialImageItems(product, savedDraft?.images));
  const [sampleImages, setSampleImages] = useState(() => initialImageItems(product, savedDraft?.sampleImages, true));
  const imagesRef = useRef(images);
  imagesRef.current = images;
  const currentDraft = useMemo(() => draftSnapshot({
    form,
    customOptions,
    optionDrafts,
    editingOptionId,
    optionEdit,
    tagDraft,
    moreOpen,
    images: imageDescriptors(images),
    sampleImages: imageDescriptors(sampleImages),
    extraAttributes,
  }), [form, customOptions, optionDrafts, editingOptionId, optionEdit, tagDraft, moreOpen, images, sampleImages, extraAttributes]);
  const currentDraftSnapshot = JSON.stringify(currentDraft);
  const currentImageDraftSnapshot = JSON.stringify({
    images: currentDraft.images,
    sampleImages: currentDraft.sampleImages,
  });
  if (initialDraftSnapshotRef.current === null) {
    initialDraftSnapshotRef.current = savedDraft
      ? JSON.stringify(draftSnapshot(savedDraft))
      : currentDraftSnapshot;
  }
  if (initialImageDraftSnapshotRef.current === null) {
    initialImageDraftSnapshotRef.current = savedDraft
      ? JSON.stringify({ images: savedDraft.images, sampleImages: savedDraft.sampleImages })
      : currentImageDraftSnapshot;
  }
  const isDraftDirty = currentDraftSnapshot !== initialDraftSnapshotRef.current;
  const areImageDraftsDirty = currentImageDraftSnapshot !== initialImageDraftSnapshotRef.current;

  const pushNotice = useCallback((message, tone = 'warning', preview = null) => {
    setNotices((cur) => [...cur, {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text: message,
      tone,
      imageUrl: preview,
    }]);
  }, []);
  const closeNotice = useCallback((id) => setNotices((cur) => cur.filter((n) => n.id !== id)), []);

  const discardSavedDraft = async () => {
    if (clearingDraft) return;
    setClearingDraft(true);
    setDraftStorageError('');

    const resetForm = initialForm(product);
    const resetCustomOptions = optionsFromProduct(product);
    const resetOptionDrafts = [optionDraft()];
    const resetImages = initialImageItems(product);
    const resetSampleImages = initialImageItems(product, undefined, true);
    const resetAttributes = parseAttributes(product?.extraAttributes);
    const resetMoreOpen = Boolean(product && (product.discountName || product.costPrice || product.priceAdvance || product.priceCOD));
    const cleanSnapshot = JSON.stringify(draftSnapshot({
      form: resetForm,
      customOptions: resetCustomOptions,
      optionDrafts: resetOptionDrafts,
      editingOptionId: null,
      optionEdit: { label: '', price: '', type: 'fixed', unit: 'sq inch' },
      tagDraft: '',
      moreOpen: resetMoreOpen,
      images: imageDescriptors(resetImages),
      sampleImages: imageDescriptors(resetSampleImages),
      extraAttributes: resetAttributes,
    }));

    imagesRef.current.forEach((image) => {
      if (image.file) URL.revokeObjectURL(image.url);
    });
    initialDraftSnapshotRef.current = cleanSnapshot;
    initialImageDraftSnapshotRef.current = JSON.stringify({
      images: imageDescriptors(resetImages),
      sampleImages: imageDescriptors(resetSampleImages),
    });
    setForm(resetForm);
    setCustomOptions(resetCustomOptions);
    setOptionDrafts(resetOptionDrafts);
    setEditingOptionId(null);
    setOptionEdit({ label: '', price: '', type: 'fixed', unit: 'sq inch' });
    setTagDraft('');
    setExtraAttributes(resetAttributes);
    setMoreOpen(resetMoreOpen);
    setImages(resetImages);
    setSampleImages(resetSampleImages);
    setErrors({});
    setOptionErrors({});
    setAttrErrors({});
    setDraftImageWarning('');

    try {
      await draftFilesSaveRef.current.catch((error) => {
        console.error('Could not finish saving the product draft before discarding it:', error);
      });
      clearProductFormDraft(draftKey);
      await clearProductFormDraftFiles(draftKey);
      setHasUnsavedDraft(false);
    } catch (error) {
      console.error('Could not discard the saved product draft:', error);
      setDraftStorageError('Could not remove the saved draft. Please try again.');
    } finally {
      setClearingDraft(false);
    }
  };

  useEffect(() => {
    if (!savedDraft) return undefined;
    const hasPendingImages = [savedDraft.images, savedDraft.sampleImages]
      .some((items) => Array.isArray(items) && items.some((item) => !item?.id));
    if (!hasPendingImages) {
      setDraftRestoreComplete(true);
      return undefined;
    }
    let active = true;
    readProductFormDraftFiles(draftKey)
      .then((files) => {
        if (!active) return;
        const restoredImages = restoreImageItems(savedDraft.images, files?.images);
        const restoredSamples = restoreImageItems(savedDraft.sampleImages, files?.sampleImages, true);
        setImages(restoredImages.items);
        setSampleImages(restoredSamples.items);
        setDraftImageWarning(
          restoredImages.missing || restoredSamples.missing
            ? 'Some unsaved images could not be restored. Review the image list before saving.'
            : ''
        );
        setDraftRestoreComplete(true);
      })
      .catch((error) => {
        if (!active) return;
        console.error('Could not restore product draft images:', error);
        const restoredImages = restoreImageItems(savedDraft.images, []);
        const restoredSamples = restoreImageItems(savedDraft.sampleImages, [], true);
        setImages(restoredImages.items);
        setSampleImages(restoredSamples.items);
        setDraftImageWarning(
          restoredImages.missing || restoredSamples.missing
            ? 'Some unsaved images could not be restored. Review the image list before saving.'
            : ''
        );
        setDraftRestoreComplete(true);
      });
    return () => { active = false; };
  }, [draftKey, savedDraft]);

  useEffect(() => {
    if (!draftRestoreComplete) return;
    if (!isDraftDirty) {
      if (!savedDraft && hasUnsavedDraft) {
        try {
          clearProductFormDraft(draftKey);
          setHasUnsavedDraft(false);
          setDraftStorageError('');
        } catch (error) {
          console.error('Could not clear the reverted product draft:', error);
          setDraftStorageError('Could not clear the saved draft from this browser.');
        }
      }
      return;
    }
    try {
      saveProductFormDraft(draftKey, { version: 1, ...currentDraft, updatedAt: Date.now() });
      setHasUnsavedDraft(true);
      setDraftStorageError('');
    } catch (error) {
      console.error('Could not save the product draft:', error);
      setHasUnsavedDraft(true);
      setDraftStorageError('Draft changes could not be saved in this browser.');
    }
  }, [currentDraft, currentDraftSnapshot, draftKey, draftRestoreComplete, hasUnsavedDraft, isDraftDirty, savedDraft]);

  useEffect(() => {
    if (!draftRestoreComplete || !areImageDraftsDirty) return undefined;
    const files = {
      images: images.map((image) => image.file || null),
      sampleImages: sampleImages.map((image) => image.file || null),
    };
    const saveFiles = () => (
      files.images.some(Boolean) || files.sampleImages.some(Boolean)
        ? saveProductFormDraftFiles(draftKey, files)
        : clearProductFormDraftFiles(draftKey)
    );
    let active = true;
    const operation = draftFilesSaveRef.current.catch(() => {}).then(saveFiles);
    draftFilesSaveRef.current = operation;
    operation
      .then(() => {
        if (active) setDraftStorageError('');
      })
      .catch((error) => {
        if (!active) return;
        console.error('Could not save product draft images:', error);
        setDraftStorageError('Draft text is saved, but its images could not be saved in this browser.');
      });
    return () => { active = false; };
  }, [areImageDraftsDirty, currentImageDraftSnapshot, draftKey, draftRestoreComplete, images, sampleImages]);

  useEffect(() => {
    if (draftRestoreComplete && !isDraftDirty && !savedDraft && hasUnsavedDraft) {
      draftFilesSaveRef.current = draftFilesSaveRef.current
        .catch(() => {})
        .then(() => clearProductFormDraftFiles(draftKey))
        .catch((error) => {
          console.error('Could not clear reverted product draft images:', error);
          setDraftStorageError('Could not clear saved draft images from this browser.');
        });
    }
  }, [draftKey, draftRestoreComplete, hasUnsavedDraft, isDraftDirty, savedDraft]);

  // Slide-in: mount closed, flip to open on the next frame so the transition runs.
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!open) { setShown(false); return undefined; }
    dispatch(fetchSales());
    const id = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(id);
  }, [dispatch, open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && !saving && !pickerOpen && onClose();
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [open, saving, pickerOpen, onClose]);

  useEffect(() => () => imagesRef.current.forEach((i) => i.file && URL.revokeObjectURL(i.url)), []);

  const set = (key) => (value) => {
    const normalized = key === 'slug'
      ? editingSlug(value)
      : key === 'tags'
        ? value.map(toTitleCase)
        : PRODUCT_TEXT_FIELDS.has(key)
          ? toTitleCase(value)
          : value;
    setForm((f) => {
      const next = { ...f, [key]: normalized };
      if (key === 'name') next.slug = slugify(normalized);
      if (key === 'slug') next.name = nameFromSlug(normalized);
      if (key === 'originalPrice') {
        next.price = String(autoPrice(next));
      }
      if (key === 'discountPercentage') {
        next.saleId = '';
        next.discountName = '';
        next.price = String(autoPrice(next));
      }
      if (key === 'price' && normalized !== '') {
        next.saleId = '';
        next.discountName = '';
        const original = Number(f.originalPrice) || 0;
        const final = Number(normalized) || 0;
        if (original > 0 && final <= original) {
          const percentage = ((original - final) / original) * 100;
          next.discountPercentage = String(Math.round(percentage * 1_000_000) / 1_000_000);
        } else {
          next.originalPrice = String(final);
          next.discountPercentage = '0';
        }
      }
      return next;
    });
    const clearErrors = new Set([key]);
    if (key === 'name') clearErrors.add('slug');
    if (key === 'slug') clearErrors.add('name');
    if (key === 'originalPrice' || key === 'discountPercentage') clearErrors.add('price');
    if (key === 'price') {
      clearErrors.add('originalPrice');
      clearErrors.add('discountPercentage');
    }
    if (Array.from(clearErrors).some((field) => errors[field])) {
      setErrors((current) => {
        const next = { ...current };
        clearErrors.forEach((field) => { next[field] = undefined; });
        return next;
      });
    }
  };
  const onNumber = (key) => (event) => set(key)(normalizeNumberInput(event.target.value));
  const selectSale = (saleId) => {
    const sale = sales.find((item) => item.$id === saleId);
    setErrors((current) => ({ ...current, discountPercentage: undefined, price: undefined }));
    setForm((f) => {
      if (!sale) {
        return {
          ...f,
          saleId: '',
          discountName: '',
          discountPercentage: '',
          price: f.originalPrice === '' ? '' : String(Number(f.originalPrice) || 0),
        };
      }
      const percentage = Number(sale.discountPercentage) || 0;
      return {
        ...f,
        saleId,
        discountName: toTitleCase(sale.name || ''),
        discountPercentage: String(percentage),
        price: String(Math.round((Number(f.originalPrice) || 0) * (1 - percentage / 100))),
      };
    });
  };
  const on = (key) => (e) => set(key)(e.target.value);
  const blockWheel = (e) => e.currentTarget.blur(); // scrolling over a number box must not change it

  const computedPrice = useMemo(() => autoPrice(form), [form]);
  const saleOptions = allSaleOptions.filter((option) => {
    const sale = sales.find((item) => item.$id === option.value);
    return sale && (option.value === form.saleId || getSaleStatus(sale) !== 'ended');
  });
  const selectedSale = sales.find((item) => item.$id === form.saleId);
  const salePriceHint = selectedSale
    ? `Price after sale: ${rs(Math.round((Number(form.originalPrice) || 0) * (1 - (Number(selectedSale.discountPercentage) || 0) / 100)))}`
    : '';
  const total = Number(form.totalAvailable) || 0;
  const sold = Number(form.sold) || 0;
  const remaining = Math.max(0, total - sold);

  /* ----- copy everything from a picked product ----- */

  const applyProduct = (p) => {
    setPickerOpen(false);
    setCopying(true);
    try {
      /* sale: never apply one that has ended or no longer exists */
      let saleId = '';
      let discountName = '';
      let discountPercentage = '';
      let price = '';
      const original = Number(p.originalPrice) || 0;
      if (p.saleId) {
        const sale = sales.find((s) => s.$id === p.saleId);
        if (!sale) {
          pushNotice('The sale on that product no longer exists, so no sale was applied.');
          price = String(original);
        } else if (getSaleStatus(sale) === 'ended') {
          pushNotice(`The sale “${sale.name || 'Sale'}” has ended, so it was not applied.`);
          price = String(original);
        } else {
          const pct = Number(sale.discountPercentage) || 0;
          saleId = sale.$id;
          discountName = sale.name || '';
          discountPercentage = zeroBlank(pct);
          price = String(Math.round(original * (1 - pct / 100)));
        }
      } else {
        discountName = text(p.discountName);
        discountPercentage = zeroBlank(p.discountPercentage);
        price = p.price != null ? String(p.price) : String(autoPrice({ originalPrice: original, discountPercentage: p.discountPercentage }));
      }

      /* slug: unique against the products already in the store (re-checked on save) */
      const base = slugify(p.name) || 'product';
      const taken = new Set(allProducts.map((x) => x.slug).filter(Boolean));
      let slug = base;
      for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;

      /* images: reuse the SAME bucket file ids (nothing is downloaded or re-uploaded) */
      const ids = (Array.isArray(p.imageIds) ? p.imageIds : []).filter(Boolean);
      const copied = ids.map((id, i) => ({ key: id, id, url: productService.getImageUrl(id), name: p.designNames?.[i] || '' }));

      let sample = [];
      if (customMode) {
        const sampleIds = p.isCustom
          ? [...new Set([...(p.imageIds || []), ...(p.customFileId ? [p.customFileId] : [])])]
          : [p.customFileId].filter(Boolean);
        sample = sampleIds.map((id) => ({ key: id, kind: 'existing', id, url: productService.getImageUrl(id) }));
      }

      imagesRef.current.forEach((i) => i.file && URL.revokeObjectURL(i.url));
      setImages(copied);
      if (customMode) setSampleImages(sample);

      setForm((f) => blankZeros({
        ...f,
        name: toTitleCase(text(p.name)),
        slug,
        description: toTitleCase(text(p.description)),
        category: toTitleCase(text(p.category)),
        group: toTitleCase(text(p.group)),
        tags: Array.isArray(p.tags) ? p.tags.map(toTitleCase) : [],
        featured: Boolean(p.featured),
        hasDesigns: !customMode && Boolean(p.hasDesigns) && ids.length > 1,
        order: zeroBlank(p.order),
        saleId,
        discountName: toTitleCase(discountName),
        discountPercentage,
        originalPrice: text(p.originalPrice),
        price,
        costPrice: text(p.costPrice),
        priceAdvance: text(p.priceAdvance),
        priceCOD: text(p.priceCOD),
        deliveryCharges: zeroBlank(p.deliveryCharges),
        deliveryTime: text(p.deliveryTime),
        deliveryFrom: toTitleCase(text(p.deliveryFrom)),
        totalAvailable: zeroBlank(p.totalAvailable),
        sold: '', // a new product has sold nothing yet
        customDetails: customMode ? toTitleCase(text(p.customDetails)) : '',
      }));
      if (customMode) {
        let source = [];
        try {
          const raw = typeof p.customOptions === 'string' ? JSON.parse(p.customOptions || '[]') : p.customOptions;
          source = Array.isArray(raw) ? raw : [];
        } catch {
          source = [];
        }
        setCustomOptions(source.map((o) => ({ ...o, label: toTitleCase(o.label), id: optionId() })));
        setOptionDrafts([optionDraft()]);
        setOptionErrors({});
        setEditingOptionId(null);
      }
      setErrors({});
      setExtraAttributes(parseAttributes(p.extraAttributes));
      setAttrErrors({});
      setMoreOpen(Boolean(p.discountName || p.costPrice || p.priceAdvance || p.priceCOD));

      pushNotice(`Details copied from “${p.name}”. Check the slug and price, then save.`, 'success');
    } finally {
      setCopying(false);
    }
  };

  /* ----- custom options: fixed price, per-unit pricing, or customer text ----- */

  const updateEdit = (key, value) => {
    const normalized = key === 'label' ? toTitleCase(value) : key === 'price' ? normalizeNumberInput(value) : value;
    setOptionEdit((current) => ({ ...current, [key]: normalized }));
    setOptionErrors((current) => ({ ...current, [editingOptionId]: undefined }));
  };

  const validateOption = (labelValue, priceValue, skipId = null, type = 'fixed', unit = '', sizePricing = {}) => {
    const label = String(labelValue || '').trim();
    const price = priceValue === '' ? Number.NaN : Number(priceValue);
    if (!label) return { label: 'Enter a customization name.' };
    if (label.length > 60) return { label: 'Use 60 characters or fewer.' };
    if (customOptions.some((item) => item.id !== skipId && item.label.trim().toLowerCase() === label.toLowerCase())) {
      return { label: 'Customization names must be unique.' };
    }
    if (!['fixed', 'perUnit', 'text', 'design'].includes(type)) return { type: 'Choose a valid customization type.' };
    if (!Number.isFinite(price) || price < 0 || price > 1000000) {
      return { price: 'Enter a price from Rs 0 to Rs 1,000,000.' };
    }
    if (type === 'perUnit') {
      if (price <= 0) return { price: 'Enter the rate per unit.' };
      if (!String(unit || '').trim()) return { unit: 'Choose a unit.' };
    }
    if (sizePricing.chargeBeyondStandard) {
      if (!isAreaUnit(unit)) return { unit: 'Standard-size pricing requires an area unit.' };
      if (!(Number(sizePricing.standardWidth) > 0) || Number(sizePricing.standardWidth) > 100000) return { standardWidth: 'Enter a standard width from 0 to 100,000.' };
      if (!(Number(sizePricing.standardHeight) > 0) || Number(sizePricing.standardHeight) > 100000) return { standardHeight: 'Enter a standard height from 0 to 100,000.' };
    }
    return {};
  };

  const updateDraft = (id, key, value) => {
    const normalized = key === 'label'
      ? toTitleCase(value)
      : key === 'price'
        ? normalizeNumberInput(value)
        : value;
    setOptionDrafts((rows) => rows.map((row) => row.id === id ? { ...row, [key]: normalized } : row));
    setOptionErrors((current) => ({ ...current, [id]: undefined }));
    setOptionListError('');
  };

  const addCustomization = (event, draft) => {
    event.preventDefault();
    if (customOptions.length >= 20) {
      setOptionListError('You can add up to 20 customizations.');
      return;
    }
    const found = validateOption(draft.label, draft.price, null, draft.type, draft.unit, draft);
    if (Object.keys(found).length) {
      setOptionErrors((current) => ({ ...current, [draft.id]: found }));
      return;
    }
    setCustomOptions((items) => [...items, {
      id: optionId(),
      label: draft.label.trim(),
      price: Number(draft.price),
      type: draft.type,
      unit: draft.type === 'perUnit' ? draft.unit : '',
      chargeBeyondStandard: Boolean(draft.chargeBeyondStandard),
      standardWidth: Number(draft.standardWidth) || 0,
      standardHeight: Number(draft.standardHeight) || 0,
    }]);
    setOptionDrafts((rows) => rows.filter((row) => row.id !== draft.id));
    setOptionErrors((current) => ({ ...current, [draft.id]: undefined }));
    setOptionListError('');
  };

  const hasIncompleteOptionDraft = optionDrafts.some((row) => !row.label.trim() || row.price === '');

  const addOptionRow = () => {
    if (customOptions.length + optionDrafts.length >= 20) {
      setOptionListError('You can add up to 20 customizations.');
      return;
    }
    if (hasIncompleteOptionDraft) return;
    setOptionDrafts((rows) => [...rows, optionDraft()]);
    setOptionListError('');
  };

  const removeOptionDraft = (id) => {
    setOptionDrafts((rows) => rows.filter((row) => row.id !== id));
    setOptionErrors((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    setOptionListError('');
  };

  const saveOptionEdit = (event) => {
    event.preventDefault();
    const found = validateOption(optionEdit.label, optionEdit.price, editingOptionId, optionEdit.type, optionEdit.unit, optionEdit);
    if (Object.keys(found).length) {
      setOptionErrors((current) => ({ ...current, [editingOptionId]: found }));
      return;
    }
    setCustomOptions((items) => items.map((item) => item.id === editingOptionId
      ? {
          ...item,
          label: toTitleCase(optionEdit.label).trim(),
          price: Number(optionEdit.price),
          type: optionEdit.type,
          unit: optionEdit.type === 'perUnit' ? optionEdit.unit : '',
          chargeBeyondStandard: Boolean(optionEdit.chargeBeyondStandard),
          standardWidth: Number(optionEdit.standardWidth) || 0,
          standardHeight: Number(optionEdit.standardHeight) || 0,
        }
      : item));
    setEditingOptionId(null);
    setOptionErrors((current) => ({ ...current, [editingOptionId]: undefined }));
  };

  /* ----- images ----- */

  // Design names: every image gets one while "different designs" is on. New images get
  // "Design N" until the admin edits the name.
  const defaultName = (taken, n) => {
    const used = new Set(taken.map((x) => String(x || '').trim().toLowerCase()));
    let k = n;
    while (used.has(`design ${k}`)) k += 1;
    return `Design ${k}`;
  };
  const nameOf = (img, i) => (img.name || '').trim() || `Design ${i + 1}`;
  const hasProductImage = customMode ? sampleImages.length > 0 : images.length > 0;
  const imagePreview = (items, failedFile = null) => {
    const item = items.find((image) => failedFile && image.file === failedFile)
      || items.find((image) => image.file)
      || items.find((image) => image.url);
    return item?.url || null;
  };
  const addFiles = (list) => {
    const incoming = Array.from(list || []);
    const picked = incoming.filter(isImageFile);
    if (picked.length < incoming.length) pushNotice('Please choose image files only.');
    if (picked.length) setErrors((current) => ({ ...current, images: undefined }));
    if (!picked.length) return;
    // build the items OUTSIDE the state updater (updaters can run twice and would leak blob URLs)
    const all = [...imagesRef.current];
    picked.forEach((file) => {
      const url = URL.createObjectURL(file);
      all.push({ key: url, file, url, name: defaultName(all.map((x) => x.name), all.length + 1) });
    });
    imagesRef.current = all;
    setImages(all);
  };
  const updateSampleImages = (items) => {
    setSampleImages(items);
    if (items.length) setErrors((current) => ({ ...current, sample: undefined }));
  };
  const setDesigns = (on) => {
    setForm((f) => ({ ...f, hasDesigns: on }));
    setErrors((cur) => ({ ...cur, designs: undefined }));
    if (!on) return;
    setImages((cur) => {
      const all = cur.map((x) => ({ ...x }));
      all.forEach((img, i) => { if (!(img.name || '').trim()) img.name = defaultName(all.map((x) => x.name), i + 1); });
      return all;
    });
  };
  const renameImage = (img, name) => {
    setImages((cur) => cur.map((x) => (x === img ? { ...x, name } : x)));
    setErrors((cur) => ({ ...cur, designs: undefined }));
  };
  const removeImage = (img) => {
    if (img.file) URL.revokeObjectURL(img.url);
    setImages((cur) => cur.filter((x) => x !== img));
  };
  const makeMain = (img) => setImages((cur) => [img, ...cur.filter((x) => x !== img)]);

  /* ----- save ----- */

  const submit = async (e) => {
    e.preventDefault();
    if (copying) return;
    const formForValidation = customMode ? { ...form, totalAvailable: '0', sold: '0' } : { ...form, isCustom: false };
    const found = validate(formForValidation);
    if (customMode) {
      const basePrice = form.price === '' ? autoPrice(form) : Number(form.price);
      if (!(Number(form.originalPrice) > 0)) found.originalPrice = 'Set a standard product price greater than Rs 0.';
      if (!(basePrice > 0)) found.price = 'The standard product price must be greater than Rs 0.';
    }
    const attrCheck = validateAttributes(extraAttributes);
    if (attrCheck.message) found.extraAttributes = attrCheck.message;
    setAttrErrors(attrCheck.errors);
    const partialOptions = optionDrafts.some((row) => row.label.trim() || row.price !== '');
    if (customMode && customOptions.length === 0) found.customOptions = 'Add at least one customization.';
    if (customMode && partialOptions) found.customOptions = 'Add or remove the unfinished customization row.';
    if (customMode && (customOptions.length === 0 || partialOptions)) {
      setOptionErrors((current) => ({
        ...current,
        ...Object.fromEntries(optionDrafts.map((draft) => [draft.id, validateOption(draft.label, draft.price, null, draft.type, draft.unit, draft)])),
      }));
    }
    if (customMode) {
      if (!sampleImages.length) found.sample = 'Add at least one sample image. The first is also the product image.';
    } else {
      if (!images.length) found.images = 'Add at least one image.';
      if (form.hasDesigns) {
        const names = images.map((img, i) => nameOf(img, i).toLowerCase());
        if (images.length < 2) found.designs = 'Designs need at least two images. Add another image or turn designs off.';
        else if (new Set(names).size !== names.length) found.designs = 'Each design needs a different name.';
      }
    }
    setErrors(found);
    if (Object.keys(found).length) {
      const firstError = Object.values(found).find(Boolean);
      const count = Object.values(found).filter(Boolean).length;
      pushNotice(
        `Please fix the ${count > 1 ? `${count} highlighted fields` : 'highlighted field'}: ${firstError || 'review the red fields before saving.'}`,
        'warning',
        imagePreview(customMode ? sampleImages : images),
      );
      // wait for the red state to render, then bring the first problem to the middle of the screen
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const target = formRef.current?.querySelector('[data-field-error]');
        if (!target) return;
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const control = target.matches('input, textarea, select, button, [tabindex]:not([tabindex="-1"])')
          ? target
          : target.querySelector('input, textarea, select, button, [tabindex]:not([tabindex="-1"])');
        const focusTarget = control || target;
        try {
          focusTarget.focus({ preventScroll: true });
        } catch {
          focusTarget.focus();
        }
      }));
      return;
    }
    // What does this save really have to do? Images in the bucket are touched only when images changed:
    //  - new files picked       -> compress + upload them
    //  - images removed         -> delete them from the bucket after the row is saved
    //  - only the order/names   -> just the row is saved (the first id is the card's main image)
    const activeItems = customMode ? sampleImages : images;
    const needsUpload = activeItems.some((img) => img.file || !img.id);
    const keptIds = activeItems.filter((img) => !img.file && img.id).map((img) => img.id);
    const hasCleanup = Boolean(product) && (
      (product.imageIds || []).some((id) => !keptIds.includes(id))
      || Boolean(product.customFileId && !keptIds.includes(product.customFileId))
    );
    progress.plan(needsUpload, hasCleanup);
    setSaving(true);
    progress.reset();
    progress.begin('checking');
    productService.lastError = null;
    productService.lastFailedFile = null;
    productService.lastFailureStage = null;
    productService.lastFailureCode = null;
    let uploadedIds = [];
    try {
      // 1. unique slug
      const slug = await productService.generateUniqueSlug(slugify(form.slug || form.name), product?.$id);
      if (!slug) throw new Error('Could not create a unique slug. Try another name.');
      progress.report('checking', 1);

      // 2. images: nothing to upload or compress unless new files were added. Existing ids are reused
      //    as they are (also the ones copied from another product), in the order shown on screen.
      let imageIds;
      if (needsUpload) {
        const toUpload = activeItems.filter((img) => img.file).length;
        progress.begin('uploading', toUpload ? `Optimizing & uploading image 1 of ${toUpload}` : 'Preparing images');
        // 3rd argument is optional: if resolveImageIds reports progress the bar follows it,
        // otherwise the bar just creeps smoothly through this stage.
        const resolved = await resolveImageIds(activeItems, productService, (p = {}) => {
          const total = p.total || toUpload || 1;
          const done = Math.min(p.done ?? 0, total);
          const part = Math.min(1, Math.max(0, p.fraction ?? 0)); // progress of the current file
          const text = done >= total
            ? 'Images uploaded'
            : `Optimizing & uploading image ${done + 1} of ${total}`;
          progress.report('uploading', (done + part) / total, text, Math.min(1, (done + 1) / total));
        });
        uploadedIds = resolved.uploadedIds;
        imageIds = resolved.ids;
      } else {
        imageIds = activeItems.map((img) => img.id);
      }
      if (!imageIds.length) throw new Error(customMode ? 'Add at least one sample image.' : 'Add at least one image.');
      const customFileId = customMode ? imageIds[0] : null;
      const designNames = !customMode && form.hasDesigns ? images.map((img, i) => nameOf(img, i)) : [];

      // 3. save the row (service fills priceFormat, remaining and status)
      const payload = {
        ...toPayload({ ...form, isCustom: customMode, customOptions }),
        slug,
        imageIds,
        designNames,
        customFileId: customMode ? customFileId : null,
      };
      if (customMode) {
        delete payload.totalAvailable;
        delete payload.sold;
        delete payload.remaining;
        payload.status = 'inStock';
      }
      if (needsUpload) progress.report('uploading', 1);
      progress.begin('saving', editing ? 'Saving changes' : 'Creating product');
      const data = productService.prepareProductData(payload);
      data.extraAttributes = serializeAttributes(extraAttributes); // optional; '[]' when empty
      if (customMode) {
        // written explicitly so the pricing type and unit are never dropped
        data.customOptions = JSON.stringify(customOptions.map((o) => ({
          id: o.id,
          label: o.label,
          price: Number(o.price) || 0,
          type: o.type === 'text' ? 'text' : o.type === 'perUnit' ? 'perUnit' : o.type === 'design' ? 'design' : 'fixed',
          unit: o.type === 'perUnit' ? o.unit : '',
          chargeBeyondStandard: Boolean(o.chargeBeyondStandard),
          standardWidth: Number(o.standardWidth) || 0,
          standardHeight: Number(o.standardHeight) || 0,
        })));
      }
      if (editing) await dispatch(updateProduct([product.$id, data])).unwrap();
      else await dispatch(addProduct([data])).unwrap();

      // 4. remove images the admin deleted from the bucket (skipped when none were removed)
      if (hasCleanup) {
        progress.begin('finishing', 'Cleaning up');
        const removed = [...new Set([
          ...(product?.imageIds || []).filter((id) => !imageIds.includes(id)),
          ...(product?.customFileId && !imageIds.includes(product.customFileId) ? [product.customFileId] : []),
        ])];
        // images may be shared with products that were copied from this one
        if (removed.length) await productService.deleteImagesIfUnused(removed);
      }

      try {
        clearProductFormDraft(draftKey);
        setHasUnsavedDraft(false);
        await draftFilesSaveRef.current.catch(() => {});
        await clearProductFormDraftFiles(draftKey);
        initialDraftSnapshotRef.current = currentDraftSnapshot;
        initialImageDraftSnapshotRef.current = currentImageDraftSnapshot;
        setDraftStorageError('');
        setDraftImageWarning('');
      } catch (error) {
        console.error('Product saved, but its local draft could not be cleared:', error);
        setDraftStorageError('Product saved, but the local draft could not be cleared.');
      }

      progress.complete();
      await wait(650); // let the user see the finished state before the panel closes
      onSaved?.();
    } catch (err) {
      progress.reset();
      console.error('Product form save failed:', err);
      if (uploadedIds.length) await productService.deleteImages(uploadedIds); // roll back
      let message = 'We could not save the product. Please check your connection and try again.';
      if (productService.lastFailureStage === 'upload') {
        message = 'We could not upload this image. Check your connection and try again.';
      } else if (productService.lastFailureStage === 'processing' && productService.lastFailureCode === 'IMAGE_UNSUPPORTED') {
        message = 'This image format is not supported on this device. Please choose a JPG, PNG, or WebP image.';
      } else if (productService.lastFailureStage === 'processing' && productService.lastFailureCode === 'IMAGE_TOO_LARGE') {
        message = 'This image is too large to prepare. Try a smaller image or crop it before uploading.';
      } else if (productService.lastFailureStage === 'processing') {
        message = 'We could not prepare this image. Try choosing it again or use a JPG, PNG, or WebP file.';
      }
      const currentImages = customMode ? sampleImages : images;
      pushNotice(message, 'warning', imagePreview(currentImages, productService.lastFailedFile));
    } finally {
      setSaving(false);
    }
  };

  const num = (key, props = {}) => (
    <input
      type="number"
      inputMode="decimal"
      min="0"
      step="any"
      value={form[key]}
      onChange={onNumber(key)}
      onWheel={blockWheel}
      className={inputCls(errors[key])}
      {...props}
    />
  );

  const noun = customMode ? 'custom product' : 'product';

  return (
    <>
    <div
      className="fixed inset-0 z-50"
      style={{ visibility: open ? 'visible' : 'hidden', transition: `visibility 0s linear ${open ? 0 : 350}ms` }}
      aria-hidden={!open}
    >
      <div
        onClick={() => !saving && onClose()}
        className={`absolute inset-0 bg-black/40 transition-opacity duration-300 ${shown ? 'opacity-100' : 'opacity-0'}`}
      />
      <form
        ref={formRef}
        onSubmit={submit}
        noValidate
        role="dialog"
        aria-modal="true"
        aria-label={editing ? `Edit ${noun}` : `Add ${noun}`}
        className={`absolute right-0 top-0 flex h-full w-full max-w-2xl flex-col overflow-hidden border-l border-border bg-bg shadow-soft transition-transform duration-[350ms] ease-[cubic-bezier(0.22,0.8,0.2,1)] ${
          shown ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <style>{PROGRESS_CSS}</style>
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={saving ? progress.percent : 0}
          aria-hidden={!saving}
          className={`absolute inset-x-0 top-0 z-10 h-1 overflow-hidden transition-opacity duration-300 ${saving ? 'opacity-100' : 'opacity-0'}`}
        >
          <div className="relative h-full bg-accent" style={{ width: `${progress.value}%`, transition: 'width 120ms linear' }}>
            <span aria-hidden="true" className="pf-anim absolute inset-0 bg-gradient-to-r from-transparent via-white/60 to-transparent" style={{ animation: 'pf-shimmer 1.2s linear infinite' }} />
          </div>
        </div>
        <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-6">
          <div className="min-w-0">
            <h2 className="heading truncate text-text">{editing ? `Edit ${noun}` : `Add ${noun}`}</h2>
            <p className="truncate text-xs text-muted">{editing ? product.name : 'Fill in the details, then save.'}</p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Close" className="grid h-10 w-10 place-items-center rounded-md text-muted transition-colors hover:bg-surface-alt hover:text-text">
            <X size={18} />
          </button>
        </header>

        <fieldset disabled={saving || !draftRestoreComplete} className="m-0 min-w-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden border-0 px-4 py-4 sm:px-6">
          {(draftImageWarning || draftStorageError) && (
            <p role="alert" className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-text">
              {draftImageWarning || draftStorageError}
            </p>
          )}
          {/* hero: start from an existing product (new products only) */}
          {!editing && (
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              disabled={copying || saving}
              className="group flex w-full items-center gap-3 rounded-xl border border-dashed border-border bg-surface p-3 text-left transition-colors hover:border-accent hover:bg-accent-soft disabled:cursor-wait disabled:opacity-70 sm:p-4"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-surface-alt text-accent transition-transform duration-200 group-hover:scale-105">
                {copying ? <Loader2 size={20} className="animate-spin" aria-hidden="true" /> : <Plus size={22} aria-hidden="true" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-text">{copying ? 'Copying product…' : 'Pick data from a product'}</span>
                <span className="block text-xs text-muted">
                  {copying ? 'Copying details and images, one moment.' : 'Start from an existing product. Its details and images are copied.'}
                </span>
              </span>
              <ChevronRight size={16} className="shrink-0 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-accent" aria-hidden="true" />
            </button>
          )}

          <Section title="Basics" delay={0}>
            <Field label="Name" error={errors.name} className="sm:col-span-2">
              <input value={form.name} onChange={on('name')} maxLength={255} placeholder="Rose lawn suit" className={inputCls(errors.name)} />
            </Field>
            <Field as="div" label="Slug" hint="used in the product link" error={errors.slug} className="sm:col-span-2">
              <div className="relative">
                <input
                  aria-label="Slug"
                  value={form.slug}
                  onChange={(e) => set('slug')(editingSlug(e.target.value))}
                  onBlur={() => set('slug')(slugify(form.slug))}
                  placeholder="rose-lawn-suit"
                  className={`${inputCls(errors.slug)} pr-10`}
                />
                {form.slug && (
                  <button
                    type="button"
                    aria-label="Clear slug"
                    title="Clear slug"
                    onClick={() => {
                      setForm((current) => ({ ...current, slug: '' }));
                      setErrors((current) => ({ ...current, slug: undefined }));
                    }}
                    className="absolute inset-y-0 right-1 grid w-9 place-items-center rounded text-muted transition-colors hover:bg-surface-alt hover:text-text focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    <X size={15} aria-hidden="true" />
                  </button>
                )}
              </div>
            </Field>
            <div className="sm:col-span-2">
              <SelectionGrid className="gap-4">
                <Field as="div" label="Category" error={errors.category} className="min-w-0">
                  <SearchSelect
                    aria-label="Category"
                    options={categories}
                    value={form.category}
                    onChange={set('category')}
                    placeholder="Select or create a category"
                    searchPlaceholder="Search categories…"
                    error={Boolean(errors.category)}
                    clearable={false}
                  />
                </Field>
                <Field as="div" label="Group" optional className="min-w-0">
                  <SearchSelect
                    aria-label="Group"
                    options={groups}
                    value={form.group}
                    onChange={set('group')}
                    placeholder="Select or create a group"
                    searchPlaceholder="Search groups…"
                  />
                </Field>
              </SelectionGrid>
            </div>
            <Field label="Description" optional className="sm:col-span-2">
              <textarea value={form.description} onChange={on('description')} rows={4} className={`${inputCls()} resize-none py-2`} placeholder="Fabric, fit, care…" />
            </Field>
            <div className="sm:col-span-2">
              <span className="mb-1.5 block text-xs font-medium text-text">Tags <span className="font-normal text-muted">(optional)</span></span>
              <TagsField value={form.tags} onChange={set('tags')} draft={tagDraft} onDraftChange={setTagDraft} />
            </div>
            <Field label="Display order" hint="lower shows first" error={errors.order}>{num('order', { step: 1, placeholder: '0' })}</Field>
            <div className="flex items-end">
              <Switch checked={form.featured} onChange={set('featured')} label="Featured" hint="Show on the home page" />
            </div>
          </Section>

          <Section title="Pricing" delay={60}>
            <div className="min-w-0 sm:col-span-2">
              <AdminSearchSelect
                className="min-w-0"
                label="Sale"
                value={form.saleId}
                onChange={selectSale}
                options={saleOptions}
                placeholder="No sale"
                clearable
                hint={salePriceHint}
                size="md"
              />
            </div>
            <Field label={`${customMode ? 'Starting' : 'Original'} price (Rs)`} error={errors.originalPrice}>{num('originalPrice', { placeholder: '3000' })}</Field>
            <Field
              label="Discount %"
              hint={selectedSale ? 'Editing removes the selected sale' : 'Updates the final price'}
              error={errors.discountPercentage}
            >
              {num('discountPercentage', { max: 100, placeholder: '0' })}
            </Field>
            <Field
              label="Final price (Rs)"
              hint={selectedSale ? 'Editing removes the sale and updates discount' : 'Editing this updates the discount'}
              error={errors.price}
              className="sm:col-span-2"
            >
              {num('price', { placeholder: String(computedPrice) })}
            </Field>

            <div className="sm:col-span-2">
              <button
                type="button"
                onClick={() => setMoreOpen((v) => !v)}
                aria-expanded={moreOpen}
                className="flex items-center gap-1.5 text-xs font-medium text-muted transition-colors hover:text-accent"
              >
                <ChevronDown size={14} className={`transition-transform duration-200 ${moreOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
                {moreOpen ? 'Hide' : 'Show'} more pricing options
              </button>
              {moreOpen && (
                <div className="animate-rise mt-3 grid gap-4 sm:grid-cols-2">
                  <Field label="Discount name" optional className="sm:col-span-2">
                    <input value={form.discountName} onChange={on('discountName')} maxLength={100} placeholder="Eid sale" disabled={Boolean(form.saleId)} className={inputCls()} />
                  </Field>
                  <Field label="Cost price (Rs)" hint="admin only" optional error={errors.costPrice}>{num('costPrice', { placeholder: '0' })}</Field>
                  <Field label="Advance payment (Rs)" optional error={errors.priceAdvance}>{num('priceAdvance', { placeholder: '0' })}</Field>
                  <Field label="Cash on delivery price (Rs)" optional error={errors.priceCOD} className="sm:col-span-2">{num('priceCOD', { placeholder: '0' })}</Field>
                </div>
              )}
            </div>
          </Section>

          <Section
            title={customMode ? 'Delivery' : 'Stock & delivery'}
            delay={120}
          >
            {!customMode && (
              <>
                <Field label="Total available" error={errors.totalAvailable}>{num('totalAvailable', { step: 1, placeholder: '0' })}</Field>
                <Field label="Sold" error={errors.sold}>{num('sold', { step: 1, placeholder: '0' })}</Field>
                <div className="flex items-center justify-between rounded-md bg-bg px-3 py-2.5 text-sm sm:col-span-2">
                  <span className="text-muted">Remaining</span>
                  <span className="flex items-center gap-2">
                    <b className="tabular-nums text-text">{remaining}</b>
                    <span className={`rounded-full px-2 py-0.5 text-xs transition-colors ${remaining > 0 ? 'bg-success-soft text-success-fg' : 'bg-error-soft text-error-fg'}`}>
                      {remaining > 0 ? 'In stock' : 'Out of stock'}
                    </span>
                  </span>
                </div>
              </>
            )}
            <Field label="Delivery charges (Rs)" error={errors.deliveryCharges}>{num('deliveryCharges', { placeholder: '0' })}</Field>
            <Field label="Delivery time" optional>
              <input
                type="number"
                min="1"
                max="365"
                step="1"
                inputMode="numeric"
                value={form.deliveryTime}
                onChange={on('deliveryTime')}
                placeholder="3"
                aria-label="Delivery time in days"
                className={inputCls(errors.deliveryTime)}
              />
              <span className="mt-1 block text-xs text-muted">days</span>
              {errors.deliveryTime && <p role="alert" className="mt-1 text-xs font-medium text-error">{errors.deliveryTime}</p>}
            </Field>
            <Field label="Ships from" optional className="sm:col-span-2">
              <input value={form.deliveryFrom} onChange={on('deliveryFrom')} maxLength={150} placeholder="Lahore" className={inputCls()} />
            </Field>
          </Section>

          <Section
            title="Extra details"
            delay={140}
          >
            <div className="min-w-0 sm:col-span-2">
              <AttributesField
                rows={extraAttributes}
                onChange={setExtraAttributes}
                errors={attrErrors}
                listError={errors.extraAttributes}
                onClearError={(id) => {
                  setAttrErrors((current) => (current[id] ? { ...current, [id]: undefined } : current));
                  setErrors((current) => (current.extraAttributes ? { ...current, extraAttributes: undefined } : current));
                }}
              />
            </div>
          </Section>

          {customMode && (
            <Section title="Customizations" delay={150}>
              <Field label="Instructions for the customer" hint={`${form.customDetails.length}/1000`} className="sm:col-span-2">
                <textarea
                  value={form.customDetails}
                  onChange={on('customDetails')}
                  rows={3}
                  maxLength={1000}
                  className={`${inputCls()} resize-none py-2`}
                  placeholder="What should customers send, which sizes are needed, and what are the deadlines?"
                />
              </Field>
              <div
                tabIndex={-1}
                data-field-error={errors.customOptions ? '' : undefined}
                className={`space-y-3 sm:col-span-2 ${errors.customOptions ? 'rounded-md border border-error/60 p-2' : ''}`}
              >
                <h4 className="text-sm font-semibold text-text">What can be customized</h4>
                <div className="min-w-0 space-y-2">
                  {customOptions.map((option) => editingOptionId === option.id ? (
                    <div
                      key={option.id}
                      data-field-error={Object.keys(optionErrors[option.id] || {}).length ? '' : undefined}
                      className="min-w-0 space-y-2 rounded-md border border-accent/40 bg-surface p-3"
                    >
                      <OptionFields value={optionEdit} errors={optionErrors[option.id] || {}} onChange={updateEdit} />
                      <div className="flex flex-wrap gap-2">
                        <ActionButton type="button" onClick={saveOptionEdit}>Save</ActionButton>
                        <ActionButton type="button" variant="secondary" onClick={() => { setEditingOptionId(null); setOptionErrors((current) => ({ ...current, [option.id]: undefined })); }}>Cancel</ActionButton>
                      </div>
                    </div>
                  ) : (
                    <div key={option.id} className="flex min-w-0 items-center gap-2 rounded-md border border-border bg-bg px-3 py-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingOptionId(option.id);
                          setOptionEdit({
                            label: option.label,
                            price: String(option.price),
                            type: option.type === 'text' ? 'text' : option.type === 'perUnit' ? 'perUnit' : option.type === 'design' ? 'design' : 'fixed',
                            unit: option.unit || 'sq inch',
                            chargeBeyondStandard: Boolean(option.chargeBeyondStandard),
                            standardWidth: option.standardWidth ? String(option.standardWidth) : '',
                            standardHeight: option.standardHeight ? String(option.standardHeight) : '',
                          });
                        }}
                        className="min-w-0 flex-1 truncate text-left text-sm font-medium text-text hover:text-accent"
                      >
                        {option.label} · {optionPriceText(option)}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCustomOptions((items) => items.filter((item) => item.id !== option.id))}
                        aria-label={`Remove ${option.label}`}
                        className="grid size-8 shrink-0 place-items-center rounded text-muted hover:bg-error/10 hover:text-error"
                      >
                        <X size={15} aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                  {optionDrafts.map((draft) => {
                    const draftErrors = optionErrors[draft.id] || {};
                    const hasErr = Object.keys(draftErrors).length > 0;
                    return (
                      <div
                        key={draft.id}
                        data-field-error={hasErr ? '' : undefined}
                        className={`min-w-0 space-y-2 rounded-md border p-3 ${hasErr ? 'border-error/60 bg-error/5' : 'border-border bg-bg'}`}
                      >
                        <OptionFields value={draft} errors={draftErrors} onChange={(key, value) => updateDraft(draft.id, key, value)} />
                        <div className="flex flex-wrap gap-2">
                          <ActionButton type="button" onClick={(event) => addCustomization(event, draft)}>Add</ActionButton>
                          <button
                            type="button"
                            onClick={() => removeOptionDraft(draft.id)}
                            aria-label="Remove customization input"
                            className="grid size-10 shrink-0 place-items-center rounded-md border border-border text-muted transition-colors hover:border-error/50 hover:bg-error/10 hover:text-error"
                          >
                            <X size={15} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={addOptionRow}
                  disabled={customOptions.length + optionDrafts.length >= 20 || hasIncompleteOptionDraft}
                  className="w-full rounded-md border border-dashed border-border px-3 py-2.5 text-sm font-medium text-muted transition-colors hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Add more
                </button>
                {(optionListError || errors.customOptions) && <p role="alert" className="text-xs text-error">{optionListError || errors.customOptions}</p>}
              </div>
              <div className="min-w-0 sm:col-span-2">
                <ImageGrid
                  items={sampleImages}
                  onChange={updateSampleImages}
                  label="Sample images"
                  max={15}
                  error={errors.sample}
                  disabled={saving}
                  onNotice={pushNotice}
                />
              </div>
            </Section>
          )}

          {!customMode && (
          <section
            style={{ animationDelay: '180ms' }}
            data-field-error={errors.images || errors.designs ? '' : undefined}
            tabIndex={errors.images || errors.designs ? -1 : undefined}
            className={`animate-rise relative z-0 min-w-0 rounded-xl border bg-surface p-4 focus-within:z-30 sm:p-5 ${
              errors.images || errors.designs ? 'border-error/60 ring-1 ring-error/30' : 'border-border'
            }`}
          >
            <h3 className="text-sm font-semibold text-text">Images</h3>
            <div className="mt-3">
              <Switch
                checked={Boolean(form.hasDesigns)}
                onChange={setDesigns}
                label="The images are different designs"
              />
            </div>
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => { e.preventDefault(); setDragOver(false); addFiles(e.dataTransfer.files); }}
              className={`mt-4 flex w-full items-center justify-center gap-3 rounded-md border border-dashed px-4 py-5 text-sm transition-colors ${
                dragOver
                  ? 'border-accent bg-accent-soft text-accent'
                  : errors.images
                    ? 'border-error bg-error/5 text-error'
                    : 'border-border bg-bg text-muted hover:border-accent hover:bg-accent-soft hover:text-accent'
              }`}
            >
              <ImagePlus size={22} className="shrink-0" />
              <span className="text-left">
                <span className="block font-medium">Click to upload images</span>
                <span className="block text-xs opacity-80">or drag and drop them here</span>
              </span>
            </button>

            {errors.images && <p className="mt-2 text-xs text-error">{errors.images}</p>}
            {errors.designs && <p role="alert" className="mt-2 text-xs text-error">{errors.designs}</p>}

            {images.length > 0 && (
              <div className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-4">
                {images.map((img, i) => (
                  <div key={img.key} className="animate-rise min-w-0">
                    <div className="group relative aspect-square overflow-hidden rounded-md border border-border bg-bg">
                      <Thumb id={img.id} url={img.url} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                      {i === 0 && <span className="absolute left-1.5 top-1.5 rounded-full bg-accent px-2 py-0.5 text-[10px] font-medium text-white">Main</span>}
                      {saving && img.file && (() => {
                        const up = progress.stages.find((st) => st.name === 'uploading');
                        const uploading = progress.stage === 'checking' || progress.stage === 'uploading';
                        const fill = up ? stageFill(progress, up) : 1;
                        return (
                          <div className="absolute inset-0 flex flex-col items-center justify-end gap-1.5 bg-black/45 p-2 backdrop-blur-[1px]">
                            {uploading ? (
                              <span className="text-xs font-semibold tabular-nums text-white">{Math.round(fill * 100)}%</span>
                            ) : (
                              <Check size={20} className="pf-anim text-white" style={{ animation: 'pf-pop .35s ease-out' }} aria-hidden="true" />
                            )}
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/30" aria-hidden="true">
                              <div className={`h-full rounded-full bg-white ${uploading ? 'pf-bar-fill' : ''}`} style={{ width: `${(uploading ? fill : 1) * 100}%`, transition: 'width 120ms linear' }} />
                            </div>
                          </div>
                        );
                      })()}
                      <div className="absolute inset-x-0 bottom-0 flex justify-end gap-1 bg-gradient-to-t from-black/50 to-transparent p-1.5 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100">
                        {i !== 0 && (
                          <button type="button" aria-label="Make main" onClick={() => makeMain(img)} className="grid h-7 w-7 place-items-center rounded bg-white/90 text-black"><Star size={14} /></button>
                        )}
                        <button type="button" aria-label="Remove image" onClick={() => removeImage(img)} className="grid h-7 w-7 place-items-center rounded bg-white/90 text-black"><X size={14} /></button>
                      </div>
                    </div>
                    {form.hasDesigns && (
                      <DesignNameRow
                        key={`${img.key}:${nameOf(img, i)}`}
                        name={nameOf(img, i)}
                        invalid={Boolean(errors.designs)}
                        onSave={(name) => renameImage(img, name)}
                      />
                    )}
                  </div>
                ))}
              </div>
            )}
            <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
          </section>
          )}

          {editing && (
            <p className="px-1 text-xs text-muted">
              Reviews: {product.reviewCount || 0} · Rating {Number(product.ratingAverage || 0).toFixed(1)} / 5 (updated from customer reviews)
            </p>
          )}
        </fieldset>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-bg px-4 py-3 sm:px-6">
          <div className="min-w-0 flex-1 text-sm text-muted">
            {saving
              ? <SaveStatus progress={progress} saving={saving} />
              : !draftRestoreComplete
                ? 'Restoring your saved draft…'
                : !hasProductImage
                  ? 'Add at least one image to enable saving.'
                  : ''}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} disabled={saving} className="btn btn-ghost">Cancel</button>
            <SaveButton
              progress={progress}
              saving={saving}
              copying={copying}
              disabled={saving || copying || !hasProductImage || !draftRestoreComplete}
              idleLabel={editing ? 'Save changes' : 'Create product'}
            />
          </div>
        </footer>

        {/* floating notices slide in from the right edge, under the header */}
        <div className="pointer-events-none fixed right-0 top-20 z-[80] flex w-full max-w-sm flex-col gap-2 overflow-hidden p-3">
          {notices.map((n) => <Notice key={n.id} notice={n} onClose={closeNotice} />)}
        </div>
      </form>
    </div>
    <ProductPicker open={pickerOpen} customMode={customMode} onClose={() => setPickerOpen(false)} onPick={applyProduct} />
    {!open && hasUnsavedDraft && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-[90] flex w-[calc(100%-2rem)] max-w-sm items-center gap-3 rounded-xl border border-border bg-surface p-3 shadow-soft"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-text">Unsaved changes</span>
            {draftStorageError && <span className="block text-xs text-error">{draftStorageError}</span>}
            {!draftStorageError && draftImageWarning && <span className="block text-xs text-muted">{draftImageWarning}</span>}
          </span>
          <button
            type="button"
            onClick={onResume}
            disabled={!onResume}
            className="rounded-md bg-accent px-3 py-2 text-sm font-medium text-on-accent transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            See
          </button>
          <button
            type="button"
            onClick={discardSavedDraft}
            disabled={clearingDraft}
            aria-label="Clear saved changes"
            title="Clear saved changes"
            className="grid size-9 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-error/10 hover:text-error focus-visible:outline focus-visible:outline-2 focus-visible:outline-error disabled:cursor-wait disabled:opacity-50"
          >
            <X size={17} aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );
}

export function CustomProductForm(props) {
  return <ProductForm {...props} mode="custom" />;
}