import { useMemo, useState } from 'react';
import { Check, ChevronDown, ListChecks, Package, RefreshCw, Search, Tag, X } from 'lucide-react';

import TextInput from '../../../ui/custom/input/TextInput';
import { getProductSaleIds } from '../../../lib/saleMath';
import Collapse from '../../../ui/custom/motion/Collapse';
import { getMainImageUrl } from '../../../store/slices/productsSlice';

const PAGE = 60;

const nameOf = (p) => p?.name || p?.title || '—';
const categoryOf = (p) => (typeof p?.category === 'string' ? p.category : p?.type) || '';
// Same helper the storefront ProductCard uses (product.imageIds -> bucket URL).
const imageOf = (p) => {
  try { return getMainImageUrl(p) || ''; } catch { return ''; }
};
const priceOf = (p) => p?.priceFormat || (p?.originalPrice != null ? String(p.originalPrice) : '');

// Custom checkbox drawn in SVG, the tick draws itself.
function Box({ on }) {
  return (
    <svg viewBox="0 0 24 24" className="size-6 shrink-0" aria-hidden="true">
      <rect
        x="2.5" y="2.5" width="19" height="19" rx="6"
        className={`transition-colors duration-200 ${on ? 'fill-accent-tone-1 stroke-accent-tone-1' : 'fill-transparent stroke-border'}`}
        strokeWidth="1.8"
      />
      <path
        d="M7.5 12.5l3 3 6-6.5" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
        strokeDasharray="16" strokeDashoffset={on ? 0 : 16} className="transition-[stroke-dashoffset] duration-300"
      />
    </svg>
  );
}

function Thumb({ product, className = 'size-14' }) {
  const src = imageOf(product);
  const [failed, setFailed] = useState(false);
  return (
    <span className={`grid shrink-0 place-items-center overflow-hidden rounded-lg bg-surface-alt text-muted ${className}`}>
      {src && !failed ? (
        <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} className="size-full object-cover object-[50%_25%]" />
      ) : (
        <Package size={20} aria-hidden="true" />
      )}
    </span>
  );
}

function Chip({ active, onClick, children, icon: Icon, label }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={label}
      className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${
        active ? 'border-accent-tone-1 bg-accent-tone-1/10 text-accent-tone-1' : 'border-border text-muted hover:border-accent-tone-1/50 hover:text-text'
      }`}
    >
      {Icon && <Icon size={14} aria-hidden="true" />}
      {children}
    </button>
  );
}

/**
 * Product selection box. Controlled: `selected` is an array of product ids.
 *   <ProductPicker products={list} status="ready" selected={ids} onChange={setIds} saleId={sale?.$id} />
 */
export default function ProductPicker({ products = [], status = 'ready', selected, onChange, saleId = null, onRetry, error = false }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [mode, setMode] = useState('all'); // all | picked | free | other
  const [limit, setLimit] = useState(PAGE);

  const picked = useMemo(() => new Set(selected), [selected]);
  const categories = useMemo(() => [...new Set(products.map(categoryOf).filter(Boolean))].sort(), [products]);
  const inOtherSale = (p) => getProductSaleIds(p).some((id) => id !== saleId);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter((p) => {
      if (q && !`${nameOf(p)} ${categoryOf(p)}`.toLowerCase().includes(q)) return false;
      if (category && categoryOf(p) !== category) return false;
      if (mode === 'picked' && !picked.has(p.$id)) return false;
      if (mode === 'free' && picked.has(p.$id)) return false;
      if (mode === 'other' && !inOtherSale(p)) return false;
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, query, category, mode, picked, saleId]);

  const visible = filtered.slice(0, limit);
  const allFilteredOn = filtered.length > 0 && filtered.every((p) => picked.has(p.$id));
  const previews = products.filter((p) => picked.has(p.$id)).slice(0, 4);

  const toggle = (id) => onChange(picked.has(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const toggleFiltered = () => {
    const ids = filtered.map((p) => p.$id);
    onChange(allFilteredOn ? selected.filter((id) => !ids.includes(id)) : [...new Set([...selected, ...ids])]);
  };
  const reset = (fn) => (value) => { setLimit(PAGE); fn(value); };

  return (
    <div className={`rounded-xl border bg-surface transition-colors ${error ? 'border-error' : open ? 'border-accent-tone-1/60' : 'border-border'}`}>
      {/* Trigger — like the attach-file button */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Choose products"
        className="flex min-h-14 w-full items-center gap-3 rounded-xl px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-accent"
      >
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent-tone-1/10 text-accent-tone-1">
          <Package size={20} aria-hidden="true" />
        </span>
        <span className="flex min-w-0 flex-1 items-center">
          <span className="flex -space-x-2">
            {previews.map((p) => <Thumb key={p.$id} product={p} className="size-8 ring-2 ring-surface" />)}
          </span>
          <span className={`${previews.length ? 'ml-3' : ''} rounded-full bg-surface-alt px-2.5 py-1 text-xs font-semibold tabular-nums text-text`}>
            {selected.length}
            <span className="text-muted"> / {products.length}</span>
          </span>
        </span>
        {status === 'loading' && <RefreshCw size={16} className="animate-spin text-muted" aria-hidden="true" />}
        <ChevronDown size={18} aria-hidden="true" className={`shrink-0 text-muted transition-transform duration-300 ${open ? 'rotate-180' : ''}`} />
      </button>

      <Collapse open={open} clip unmount={false}>
        <div className="space-y-3 border-t border-border p-3">
          {status === 'failed' ? (
            <div role="alert" className="flex items-center justify-center gap-2 py-8 text-sm text-error">
              <X size={16} aria-hidden="true" />
              <button type="button" onClick={onRetry} aria-label="Try again" className="grid size-9 place-items-center rounded-md hover:bg-error/10">
                <RefreshCw size={16} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <TextInput
                    type="search"
                    value={query}
                    onChange={(e) => reset(setQuery)(e.target.value)}
                    placeholder="Search"
                    aria-label="Search products"
                    inputClassName="!h-10"
                  />
                </div>
                <button
                  type="button"
                  onClick={toggleFiltered}
                  disabled={!filtered.length}
                  aria-label={allFilteredOn ? 'Unselect shown products' : 'Select shown products'}
                  aria-pressed={allFilteredOn}
                  className={`grid size-10 shrink-0 place-items-center rounded-md border transition-colors disabled:opacity-40 ${
                    allFilteredOn ? 'border-accent-tone-1 bg-accent-tone-1 text-white' : 'border-border text-muted hover:border-accent-tone-1/60 hover:text-text'
                  }`}
                >
                  <ListChecks size={18} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onChange([])}
                  disabled={!selected.length}
                  aria-label="Clear selection"
                  className="grid size-10 shrink-0 place-items-center rounded-md border border-border text-muted transition-colors hover:border-error/50 hover:text-error disabled:opacity-40"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>

              {/* Filters: scroll sideways on small screens */}
              <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
                <Chip active={mode === 'all'} onClick={() => reset(setMode)('all')} icon={Package} label="All products">{products.length}</Chip>
                <Chip active={mode === 'picked'} onClick={() => reset(setMode)('picked')} icon={Check} label="Selected products">{selected.length}</Chip>
                <Chip active={mode === 'free'} onClick={() => reset(setMode)('free')} icon={X} label="Not selected">{products.length - selected.length}</Chip>
                <Chip active={mode === 'other'} onClick={() => reset(setMode)('other')} icon={Tag} label="Already in another sale">
                  {products.filter(inOtherSale).length}
                </Chip>
                {categories.length > 0 && <span className="mx-1 w-px shrink-0 bg-border" aria-hidden="true" />}
                {categories.map((c) => (
                  <Chip key={c} active={category === c} onClick={() => reset(setCategory)(category === c ? '' : c)}>{c}</Chip>
                ))}
              </div>

              {status === 'loading' && !products.length ? (
                <div role="status" className="grid gap-2 sm:grid-cols-2" aria-label="Loading products">
                  {Array.from({ length: 4 }, (_, i) => <div key={i} className="h-16 animate-pulse rounded-lg bg-surface-alt" />)}
                </div>
              ) : filtered.length === 0 ? (
                <div className="grid place-items-center py-8 text-muted" role="status" aria-label="No products found">
                  <Search size={28} aria-hidden="true" />
                </div>
              ) : (
                <ul className="grid max-h-[22rem] gap-2 overflow-y-auto pr-1 [scrollbar-width:thin] min-[520px]:grid-cols-2">
                  {visible.map((p) => {
                    const on = picked.has(p.$id);
                    return (
                      <li key={p.$id}>
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={on}
                          onClick={() => toggle(p.$id)}
                          className={`flex w-full items-center gap-3 rounded-lg border p-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-accent ${
                            on ? 'border-accent-tone-1 bg-accent-tone-1/5' : 'border-border hover:border-accent-tone-1/50 hover:bg-surface-alt'
                          }`}
                        >
                          <Box on={on} />
                          <Thumb product={p} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-text">{nameOf(p)}</span>
                            <span className="flex items-center gap-2 text-xs text-muted">
                              <span className="truncate tabular-nums">{priceOf(p)}</span>
                              {inOtherSale(p) && <Tag size={13} className="shrink-0 text-accent-tone-3" aria-label="Already in another sale" />}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                  {filtered.length > limit && (
                    <li className="min-[520px]:col-span-2">
                      <button
                        type="button"
                        onClick={() => setLimit((n) => n + PAGE)}
                        aria-label="Show more products"
                        className="grid h-10 w-full place-items-center rounded-lg border border-dashed border-border text-muted transition-colors hover:text-text"
                      >
                        <ChevronDown size={18} aria-hidden="true" />
                      </button>
                    </li>
                  )}
                </ul>
              )}
            </>
          )}
        </div>
      </Collapse>
    </div>
  );
}