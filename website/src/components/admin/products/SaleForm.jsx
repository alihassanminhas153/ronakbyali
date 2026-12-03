import { useCallback, useEffect, useMemo, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { ArrowDown, Bell, Calendar, Percent, Repeat, Tag } from 'lucide-react';

import { ALERT_TYPES } from '../../../lib/appwrite';
import productService from '../../../lib/appwrite/product';
import { buildProductSaleUpdate, getProductSaleIds, getSaleStatus, getSaleWindow } from '../../../lib/saleMath';
import { addToast } from '../../../store/slices/uiSlice';
import { addSale, selectSalesList, updateSale } from '../../../store/slices/saleSlice';
import ActionButton from '../../../ui/custom/button/ActionButton';
import DatePicker from '../../../ui/custom/input/DatePicker';
import TimePicker from '../../../ui/custom/input/TimePicker';
import SwitchField from '../../../ui/custom/input/SwitchField';
import TextInput from '../../../ui/custom/input/TextInput';
import Collapse from '../../../ui/custom/motion/Collapse';
import FloatingNotices, { useNotices } from '../../../ui/custom/toast/FloatingNotice';
import AdminSearchSelect from '../AdminSearchSelect';
import ProductPicker from './ProductPicker';
import { normalizeNumberInput } from '../../../lib/numberInput';
import { toTitleCase } from '../../../lib/textCase';

const QUICK_PERCENTS = [10, 20, 30, 50];

const toDateTimeInput = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

const initialForm = (sale) => {
  // an auto-renew sale shows the period it is in now, not the one it started with
  const window = getSaleWindow(sale);
  return {
  name: toTitleCase(sale?.name || ''),
  startsAt: toDateTimeInput(window.startsAt),
  endsAt: toDateTimeInput(window.endsAt),
  discountPercentage: sale?.discountPercentage == null ? '' : String(sale.discountPercentage),
  makeAlert: Boolean(sale?.makeAlert),
  autoRenew: Boolean(sale?.autoRenew),
  type: sale?.type || 'promo',
  };
};

/* ---------- Custom SVG hero: a price tag that shows the live discount ---------- */
function SaleTagArt({ percent, active }) {
  const value = Number(percent);
  const shown = Number.isFinite(value) && value > 0 ? Math.min(value, 100) : 0;
  const text = shown ? `${Number.isInteger(shown) ? shown : shown.toFixed(1)}%` : '%';
  return (
    <svg viewBox="0 0 320 120" role="img" aria-label={`${shown}% off`} className="h-auto w-full max-w-sm">
      <defs>
        <linearGradient id="saleTagFill" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity="0.95" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0.7" />
        </linearGradient>
      </defs>
      {/* confetti / sparkles */}
      <g className="text-accent-tone-3" fill="currentColor" opacity="0.7">
        <circle cx="30" cy="26" r="4" /><circle cx="292" cy="90" r="5" /><circle cx="262" cy="20" r="3" />
        <path d="M54 92l4 9 9 4-9 4-4 9-4-9-9-4 9-4z" opacity="0.8" />
      </g>
      <g className="text-accent-tone-1">
        <path
          d="M70 14h120a14 14 0 0 1 10 4l64 38a14 14 0 0 1 0 24l-64 38a14 14 0 0 1-10 4H70a22 22 0 0 1-22-22V36a22 22 0 0 1 22-22z"
          fill="url(#saleTagFill)"
          className={`origin-center transition-transform duration-500 ${active ? 'scale-100' : 'scale-95'}`}
        />
        <circle cx="76" cy="60" r="9" className="fill-surface" />
        <circle cx="76" cy="60" r="9" fill="none" stroke="currentColor" strokeOpacity="0.4" strokeWidth="2" />
      </g>
      <text
        x="170" y="76" textAnchor="middle" fill="white" fontSize="48" fontWeight="800"
        style={{ fontVariantNumeric: 'tabular-nums' }}
      >
        {text}
      </text>
    </svg>
  );
}

/* ---------- Section wrapper: an icon badge replaces the text label ---------- */
function Section({ icon: Icon, label, error, children }) {
  return (
    <section className={`flex gap-3 rounded-xl border bg-surface p-3 sm:p-4 ${error ? 'border-error' : 'border-border'}`} aria-label={label}>
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-tone-1/10 text-accent-tone-1">
        <Icon size={18} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </section>
  );
}

function SaleDateTimeField({ label, value, onChange, error }) {
  const date = value ? value.slice(0, 10) : '';
  const time = value ? value.slice(11, 16) : '12:00';

  return (
    <div>
      <div className="grid gap-2 min-[420px]:grid-cols-[minmax(0,1fr)_9.5rem]">
        <DatePicker
          value={date}
          onChange={(nextDate) => onChange(nextDate ? `${nextDate}T${time || '12:00'}` : '')}
          error={Boolean(error)}
          clearable
          aria-label={`${label} date`}
        />
        <TimePicker
          value={time}
          disabled={!date}
          error={Boolean(error)}
          aria-label={`${label} time`}
          onChange={(nextTime) => onChange(date ? `${date}T${nextTime}` : '')}
        />
      </div>
      {error && <p role="alert" className="mt-1 text-sm text-error">{error}</p>}
    </div>
  );
}

export default function SaleForm({ sale, onCancel, onSaved, onNotice }) {
  const dispatch = useDispatch();
  const allSalesInStore = useSelector(selectSalesList);
  const [form, setForm] = useState(() => initialForm(sale));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  // Errors and warnings are floating messages. The drawer passes `onNotice` so a warning stays on
  // screen after the form closes; without it the form shows its own (always works on its own).
  const local = useNotices();
  const notify = useCallback(
    ({ type, message }) => (onNotice ? onNotice({ type, message }) : local.push({ type, message })),
    [onNotice, local.push] // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Products + selection
  const [products, setProducts] = useState([]);
  const [productStatus, setProductStatus] = useState('loading'); // loading | ready | failed
  const [selected, setSelected] = useState([]);
  const [initialIds, setInitialIds] = useState([]);

  const loadProducts = useCallback(async () => {
    setProductStatus('loading');
    const list = await productService.getProducts();
    if (!Array.isArray(list)) {
      setProductStatus('failed');
      notify({ type: 'error', message: 'Could not load products.' });
      return;
    }
    const current = sale ? list.filter((p) => getProductSaleIds(p).includes(sale.$id)).map((p) => p.$id) : [];
    setProducts(list);
    setInitialIds(current);
    setSelected((now) => (now.length ? now : current));
    setProductStatus('ready');
  }, [sale, notify]);

  useEffect(() => { loadProducts(); }, [loadProducts]);

  const set = (key) => (value) => {
    const normalized = key === 'name' ? toTitleCase(value) : value;
    setForm((current) => ({ ...current, [key]: normalized }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const onChange = (key) => (event) => set(key)(event.target.value);
  const onNumberChange = (key) => (event) => set(key)(normalizeNumberInput(event.target.value));

  const percentNumber = Number(form.discountPercentage);
  const liveStatus = useMemo(
    () => getSaleStatus({ startsAt: form.startsAt, endsAt: form.endsAt, autoRenew: form.autoRenew }),
    [form.startsAt, form.endsAt, form.autoRenew]
  );

  // Adds / removes this sale on products. A product can be in several sales; the highest
  // running discount wins (see buildProductSaleUpdate). Only existing productService calls are used.
  const syncProducts = async (saved) => {
    if (productStatus !== 'ready') return true; // never touch products if the list did not load
    const chosen = new Set(selected);
    const removed = initialIds.filter((id) => !chosen.has(id));
    const byId = new Map(products.map((p) => [p.$id, p]));
    const allSales = [...allSalesInStore.filter((item) => item.$id !== saved.$id), saved];
    const updates = [];

    [...selected, ...removed].forEach((id) => {
      const product = byId.get(id);
      if (!product) return;
      const ids = new Set(getProductSaleIds(product));
      if (chosen.has(id)) ids.add(saved.$id);
      else ids.delete(saved.$id);
      updates.push({ id, data: buildProductSaleUpdate(product, [...ids], allSales, productService.formatPrice) });
    });

    if (!updates.length) return true;
    return Boolean(await productService.updateProducts(updates));
  };

  const submit = async (event) => {
    event.preventDefault();
    const nextErrors = {};
    const start = new Date(form.startsAt).getTime();
    const end = new Date(form.endsAt).getTime();
    const percentage = Number(form.discountPercentage);
    if (!form.name.trim()) nextErrors.name = 'Name is required.';
    if (!Number.isFinite(start)) nextErrors.startsAt = 'Choose a valid start date and time.';
    if (!Number.isFinite(end)) nextErrors.endsAt = 'Choose a valid end date and time.';
    else if (Number.isFinite(start) && end <= start) nextErrors.endsAt = 'End must be after start.';
    if (!Number.isFinite(percentage) || percentage < 1 || percentage > 100) {
      nextErrors.discountPercentage = 'Enter a value from 1 to 100.';
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      notify({ type: 'error', message: 'Please fix the highlighted fields.' });
      return;
    }

    setSaving(true);
    const payload = {
      name: form.name.trim(),
      startsAt: new Date(form.startsAt).toISOString(),
      endsAt: new Date(form.endsAt).toISOString(),
      discountPercentage: percentage,
      makeAlert: form.makeAlert,
      autoRenew: form.autoRenew,
      type: form.type,
    };

    try {
      const saved = sale
        ? await dispatch(updateSale([sale.$id, payload])).unwrap()
        : await dispatch(addSale(payload)).unwrap();
      dispatch(addToast({ type: 'success', message: sale ? 'Sale updated' : 'Sale created' }));
      if (saved?.alertWarning) {
        notify({
          type: 'warning',
          message: saved.alertWarningType === 'create'
            ? 'Sale saved, but the alert could not be created.'
            : 'Sale saved, but its alert could not be synchronized.',
        });
      }

      const productsOk = await syncProducts(saved);
      if (!productsOk) {
        notify({ type: 'warning', message: 'Sale saved, but some products could not be updated.' });
      }
      onSaved?.(saved);
    } catch (error) {
      notify({ type: 'error', message: typeof error === 'string' ? error : error?.message || 'Could not save the sale.' });
    } finally {
      setSaving(false);
    }
  };

  const statusDot = { active: 'bg-accent-tone-7', upcoming: 'bg-accent-tone-3', ended: 'bg-muted' }[liveStatus];

  return (
    <form onSubmit={submit} noValidate className="space-y-3 sm:space-y-4">
      {!onNotice && <FloatingNotices notices={local.notices} onDismiss={local.dismiss} />}
      {/* Hero */}
      <div className="relative grid place-items-center overflow-hidden rounded-xl border border-border bg-surface-alt px-3 py-4">
        <SaleTagArt percent={form.discountPercentage} active={liveStatus === 'active'} />
        {form.autoRenew && <Repeat size={16} className="absolute left-3 top-3 text-accent-tone-1" aria-label="Auto renew" />}
        <span className={`absolute right-3 top-3 size-2.5 rounded-full ${statusDot}`} role="img" aria-label={liveStatus} />
      </div>

      {/* Name */}
      <Section icon={Tag} label="Name" error={errors.name}>
        <TextInput
          required
          maxLength={100}
          value={form.name}
          onChange={onChange('name')}
          error={errors.name}
          placeholder="Eid Sale"
          aria-label="Sale name"
        />
      </Section>

      {/* Schedule */}
      <Section icon={Calendar} label="Schedule" error={errors.startsAt || errors.endsAt}>
        <div className="space-y-2">
          <SaleDateTimeField label="Starts" value={form.startsAt} onChange={set('startsAt')} error={errors.startsAt} />
          <div className="flex justify-center text-muted" aria-hidden="true"><ArrowDown size={16} /></div>
          <SaleDateTimeField label="Ends" value={form.endsAt} onChange={set('endsAt')} error={errors.endsAt} />
        </div>
      </Section>

      {/* Auto renew */}
      <Section icon={Repeat} label="Auto renew">
        <SwitchField
          checked={form.autoRenew}
          onChange={set('autoRenew')}
          label="Auto renew"
          hint=""
        />
      </Section>

      {/* Discount */}
      <Section icon={Percent} label="Discount" error={errors.discountPercentage}>
        <TextInput
          type="number"
          min="1"
          max="100"
          step="any"
          required
          suffix="%"
          value={form.discountPercentage}
          onChange={onNumberChange('discountPercentage')}
          error={errors.discountPercentage}
          aria-label="Discount percentage"
          onWheel={(event) => event.currentTarget.blur()}
        />
        <div className="mt-2 flex flex-wrap gap-2">
          {QUICK_PERCENTS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => set('discountPercentage')(String(p))}
              aria-pressed={percentNumber === p}
              className={`h-8 min-w-12 rounded-full border px-3 text-xs font-semibold tabular-nums transition-colors ${
                percentNumber === p
                  ? 'border-accent-tone-1 bg-accent-tone-1 text-white'
                  : 'border-border text-muted hover:border-accent-tone-1/60 hover:text-text'
              }`}
            >
              {p}%
            </button>
          ))}
        </div>
      </Section>

      {/* Products */}
      <ProductPicker
        products={products}
        status={productStatus}
        selected={selected}
        onChange={setSelected}
        saleId={sale?.$id || null}
        onRetry={loadProducts}
      />

      {/* Alert */}
      <Section icon={Bell} label="Alert">
        <SwitchField
          checked={form.makeAlert}
          onChange={set('makeAlert')}
          label="Alert"
          hint=""
        />
        <Collapse open={form.makeAlert}>
          <div className="pt-3">
            <AdminSearchSelect
              className="min-w-0"
              label="Type"
              value={form.type}
              onChange={set('type')}
              options={ALERT_TYPES.map((type) => ({
                value: type,
                label: type.charAt(0).toUpperCase() + type.slice(1),
              }))}
            />
          </div>
        </Collapse>
      </Section>

      {/* Footer pinned to the bottom of the drawer (matches Modal's px-5/py-5, sm:px-6/py-5 body padding) */}
      <div className="sticky bottom-0 z-20 -mx-5 -mb-5 mt-4 grid grid-cols-2 gap-3 border-t border-border bg-surface px-5 py-3 sm:-mx-6 sm:flex sm:justify-end sm:px-6">
        <div className="[&>*]:w-full sm:w-32">
          <ActionButton variant="secondary" onClick={onCancel} disabled={saving}>Cancel</ActionButton>
        </div>
        <div className="[&>*]:w-full sm:w-32">
          <ActionButton type="submit" loading={saving}>{sale ? 'Save' : 'Create'}</ActionButton>
        </div>
      </div>
    </form>
  );
}