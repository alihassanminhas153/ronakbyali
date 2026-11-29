import { ImageOff, Pencil, Star, Trash2 } from 'lucide-react';
import productService from '../../../lib/appwrite/product';
import { getEffectivePricing, getSaleStatus } from '../../../lib/saleMath';
import { selectSalesList } from '../../../store/slices/saleSlice';
import Tooltip from '../../../ui/custom/tooltip/Tooltip';
import { colorFor, tint } from '../../../ui/graphs/utils';
import { entityColorStep, toneColor } from '../../../lib/entityColors';
import { useSelector } from 'react-redux';
import SelectBox from '../reviews/SelectBox';

// props: products[], busyId, onEdit(product), onDelete(product), onToggleFeatured(product)
const rs = (n) => productService.formatPrice(n);

function Thumb({ product }) {
  const url = productService.getMainImageUrl(product);
  return (
    <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-md border border-border bg-surface-alt text-muted">
      {url ? <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" /> : <ImageOff size={18} />}
    </span>
  );
}

function CategoryChip({ name }) {
  if (!name) return null;
  const c = colorFor(name);
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium" style={{ background: tint(c, 14), color: c }}>
      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: c }} />
      <span className="truncate">{name}</span>
    </span>
  );
}

function StockBadge({ product }) {
  if (product.isCustom) {
    return <span className="text-sm font-medium text-muted">Made to order</span>;
  }
  const remaining = Number(product.remaining) || 0;
  const total = Number(product.totalAvailable) || 0;
  const out = product.status === 'outOfStock' || remaining <= 0;
  const low = !out && total > 0 && remaining / total <= 0.2;
  const tone = entityColorStep('stockStatus', out ? 'out' : low ? 'low' : 'in');
  const color = toneColor(tone);
  const pct = total ? Math.min(100, Math.round((remaining / total) * 100)) : 0;
  return (
    <div className="min-w-24">
      <span className="inline-block rounded-full px-2 py-0.5 text-xs" style={{ background: tint(color, 14), color }}>{out ? 'Out of stock' : low ? 'Low stock' : 'In stock'}</span>
      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-surface-alt">
        <div className="h-full rounded-full bg-current transition-[width] duration-700" style={{ width: `${pct}%`, color }} />
      </div>
      <p className="mt-1 text-[11px] text-muted tabular-nums">{remaining} left · {Number(product.sold) || 0} sold</p>
    </div>
  );
}

function Price({ pricing }) {
  const discounted = pricing.discountPercentage > 0 && pricing.originalPrice > pricing.price;
  const percentage = Math.round(pricing.discountPercentage || (
    discounted ? ((pricing.originalPrice - pricing.price) / pricing.originalPrice) * 100 : 0
  ));
  return (
    <div className="whitespace-nowrap">
      <p className="text-sm font-medium text-text tabular-nums">{rs(pricing.price)}</p>
      {discounted && (
        <p className="text-xs text-muted">
          <s>{rs(pricing.originalPrice)}</s> <span className="text-accent-tone-4">-{percentage}%</span>
        </p>
      )}
    </div>
  );
}

function Sale({ product, sales }) {
  const sale = sales.find((item) => item.$id === product.saleId);
  if (!sale) return <span className="text-sm text-error bg-error-light inline-block">no sale</span>;
  const status = getSaleStatus(sale);
  const tones = {
    active: 'bg-success/10 text-success',
    upcoming: 'bg-warning/10 text-warning',
    ended: 'bg-surface-alt text-muted',
  };
  return (
    <span className="inline-flex max-w-full flex-col items-start gap-1">
      <span className="max-w-40 truncate text-sm text-text" title={sale.name}>{sale.name}</span>
      <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${tones[status]}`}>{status}</span>
    </span>
  );
}

function CustomBadge({ product }) {
  return product.isCustom
    ? <span className="rounded-full bg-accent-tone-6/10 px-2 py-0.5 text-xs font-medium text-accent-tone-6">Custom</span>
    : <span className="text-sm text-info">Generic</span>;
}

function openProductFromRow(event, product, onEdit) {
  if (event.target.closest('button, input, a, label')) return;
  onEdit?.(product);
}

function openProductFromKeyboard(event, product, onEdit) {
  if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
  event.preventDefault();
  onEdit?.(product);
}

function Actions({ product, busy, onEdit, onDelete, onToggleFeatured }) {
  const btn = 'grid h-9 w-9 place-items-center rounded-md transition-colors disabled:opacity-50';
  const featured = Boolean(product.featured);
  return (
    <div className="flex items-center gap-0.5">
      <Tooltip label={featured ? 'Featured · click to remove' : 'Mark as featured'} tone={featured ? 'accent' : 'default'} hideOnClick={false}>
        <button
          type="button"
          disabled={busy}
          onClick={() => onToggleFeatured(product)}
          aria-label={featured ? 'Remove from featured' : 'Mark as featured'}
          aria-pressed={featured}
          className={`${btn} hover:bg-surface-alt ${featured ? 'text-accent' : 'text-muted hover:text-accent'}`}
        >
          <Star size={16} className={`transition-transform duration-200 ${featured ? 'scale-110' : ''}`} fill={featured ? 'currentColor' : 'none'} />
        </button>
      </Tooltip>
      <Tooltip label="Edit product">
        <button type="button" onClick={() => onEdit(product)} aria-label="Edit product" className={`${btn} text-muted hover:bg-surface-alt hover:text-text`}>
          <Pencil size={16} />
        </button>
      </Tooltip>
      <Tooltip label="Delete product" tone="danger">
        <button type="button" onClick={() => onDelete(product)} aria-label="Delete product" className={`${btn} text-muted hover:bg-error/10 hover:text-error`}>
          <Trash2 size={16} />
        </button>
      </Tooltip>
    </div>
  );
}

export default function ProductTable({
  products = [],
  busyId,
  onEdit,
  onDelete,
  onToggleFeatured,
  selectedIds = new Set(),
  onSelect,
  selectionDisabled = false,
}) {
  const sales = useSelector(selectSalesList);
  const actions = { onEdit, onDelete, onToggleFeatured };
  const rise = (i) => ({ animationDelay: `${Math.min(i, 12) * 35}ms` });

  return (
    <>
      {/* phones: cards */}
      <ul className="space-y-3 md:hidden">
        {products.map((p, i) => (
          <li
            key={p.$id}
            style={rise(i)}
            tabIndex={0}
            onClick={(event) => openProductFromRow(event, p, onEdit)}
            onKeyDown={(event) => openProductFromKeyboard(event, p, onEdit)}
            className="animate-rise cursor-pointer rounded-lg border border-border bg-surface p-3 transition-colors hover:border-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <div className="flex gap-3">
              <label className="mt-1 cursor-pointer">
                <SelectBox
                  checked={selectedIds.has(p.$id)}
                  disabled={selectionDisabled}
                  onChange={(checked) => onSelect?.(p.$id, checked)}
                  label={`Select ${p.name}`}
                />
              </label>
              <Thumb product={p} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-text">{p.name}</p>
                {p.hasDesigns && <p className="text-[11px] text-accent-tone-6">{(p.imageIds || []).length} designs</p>}
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5"><CategoryChip name={p.category} />{p.group && <span className="truncate text-xs text-muted">{p.group}</span>}</div>
                <div className="mt-1.5"><Price pricing={getEffectivePricing(p, sales)} /></div>
                <div className="mt-1.5"><Sale product={p} sales={sales} /></div>
                <div className="mt-1.5"><CustomBadge product={p} /></div>
              </div>
            </div>
            <div className="mt-3 flex items-end justify-between gap-3 border-t border-border pt-3">
              <StockBadge product={p} />
              <Actions product={p} busy={busyId === p.$id} {...actions} />
            </div>
          </li>
        ))}
      </ul>

      {/* tablets and up: table */}
      <div className="hidden overflow-x-auto rounded-lg border border-border bg-surface md:block">
        <table className="w-full min-w-[56rem] text-left">
          <thead className="bg-surface-alt/60 text-xs text-muted">
            <tr>
              <th className="w-12 px-4 py-3 font-medium"><span className="sr-only">Select</span></th>
              <th className="px-4 py-3 font-medium">Product</th>
              <th className="px-4 py-3 font-medium">Category</th>
              <th className="px-4 py-3 font-medium">Price</th>
              <th className="px-4 py-3 font-medium">Sale</th>
              <th className="px-4 py-3 font-medium">Custom</th>
              <th className="px-4 py-3 font-medium">Stock</th>
              <th className="px-4 py-3 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {products.map((p, i) => (
              <tr
                key={p.$id}
                style={rise(i)}
                tabIndex={0}
                onClick={(event) => openProductFromRow(event, p, onEdit)}
                onKeyDown={(event) => openProductFromKeyboard(event, p, onEdit)}
                className="group/row animate-rise cursor-pointer transition-colors hover:bg-surface-alt/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
              >
                <td className="px-4 py-3">
                  <SelectBox
                    checked={selectedIds.has(p.$id)}
                    disabled={selectionDisabled}
                    onChange={(checked) => onSelect?.(p.$id, checked)}
                    label={`Select ${p.name}`}
                  />
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <Thumb product={p} />
                    <div className="min-w-0">
                      <p className="max-w-64 truncate text-sm font-medium text-text">{p.name}</p>
                      <p className="max-w-64 truncate text-xs text-muted transition-colors duration-200 group-hover/row:text-accent-tone-7">/{p.slug}</p>
                      {p.hasDesigns && <p className="text-[11px] text-accent-tone-6">{(p.imageIds || []).length} designs</p>}
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3 text-sm text-text">
                  <CategoryChip name={p.category} />
                  {p.group && <span className="mt-1 block text-xs text-muted">{p.group}</span>}
                </td>
                <td className="px-4 py-3"><Price pricing={getEffectivePricing(p, sales)} /></td>
                <td className="px-4 py-3"><Sale product={p} sales={sales} /></td>
                <td className="px-4 py-3"><CustomBadge product={p} /></td>
                <td className="px-4 py-3"><StockBadge product={p} /></td>
                <td className="px-4 py-3"><div className="flex justify-end"><Actions product={p} busy={busyId === p.$id} {...actions} /></div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}