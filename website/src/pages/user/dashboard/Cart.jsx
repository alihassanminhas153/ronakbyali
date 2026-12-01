// src/pages/user/dashboard/Cart.jsx   (route: /:username/cart)
// Same look as Profile.jsx / Orders.jsx. Uses the existing cartSlice unchanged.
import PageHeader from '../../../ui/custom/PageHeader';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CircleDollarSign,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  ShoppingBag,
  Trash2,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import Tooltip from '../../../ui/custom/tooltip/Tooltip';
import { formatCardNumber, formatCardMoney, formatFullCardMoney } from '../../../ui/graphs/CardMoney';

import { useAppDispatch, useAppSelector } from '../../../store/slices/hooks';
import {
  fetchCart,
  setCartQuantity,
  removeFromCart,
  clearCart,
  selectCartLines,
  selectCartCount,
  selectCartSubtotal,
  selectCartDeliveryCharges,
  selectCartTotal,
  selectCartStatus,
  selectCartUpdating,
  selectCartError,
} from '../../../store/slices/cartSlice';
import { getMainImageUrl } from '../../../store/slices/productsSlice';
import productService from '../../../lib/appwrite/product';
import { selectSalesList } from '../../../store/slices/saleSlice';
import { getEffectivePricing } from '../../../lib/saleMath';
import { isProductOutOfStock } from '../../../lib/productStock';
import { PATHS } from '../../../router/path';

import ConfirmDialog from '../../../ui/custom/modal/ConfirmDialog';
import CountUp from '../../../ui/custom/motion/CountUp';
import useEntered from '../../../ui/custom/motion/useEntered';
import ActionButton from '../../../ui/custom/button/ActionButton';
import { formatMoney } from '../../../components/user/profile/profileMeta';

/* ---------- helpers ---------- */

function useTimeAgo(date) {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 10000);
    return () => clearInterval(id);
  }, []);
  if (!date) return '';
  const sec = Math.max(0, Math.round((Date.now() - date.getTime()) / 1000));
  if (sec < 10) return 'just now';
  if (sec < 60) return `${sec}s ago`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
  return `${Math.floor(sec / 3600)}h ago`;
}

// Stock available to a cart line after accounting for the product's other options/designs.
function stockOf(line, otherQuantity = 0) {
  const p = line.product;
  const isCustom = p.isCustom === true;
  const rawRemaining = isCustom || p.remaining == null ? null : Number(p.remaining);
  const remaining = Number.isFinite(rawRemaining) ? rawRemaining : null;
  const out = !isCustom && isProductOutOfStock(p);
  const other = Math.max(0, Number(otherQuantity) || 0);
  const available = remaining == null ? null : Math.max(0, remaining - other);
  const over = !isCustom && !out && available != null && Number(line.quantity) > available;
  return { remaining, available, other, out, over };
}

const lineKey = (l) => `${l.productId}:${l.variant ?? ''}`;

/* ---------- small pieces (same look as Profile) ---------- */

function Notice({ type, text, onDismiss }) {
  const entered = useEntered();
  const isError = type === 'error';
  const Icon = isError ? AlertCircle : Check;
  return (
    <div
      role={isError ? 'alert' : 'status'}
      className={`flex items-center gap-3 rounded-lg border px-4 py-3 text-sm transition-all duration-300 motion-reduce:transition-none ${
        isError ? 'border-error/40 bg-error/10 text-error' : 'border-success/40 bg-success/10 text-success'
      } ${entered ? 'translate-y-0 opacity-100' : '-translate-y-2 opacity-0'}`}
    >
      <Icon size={16} className="shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">{text}</span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="rounded-full p-1 transition-colors hover:bg-black/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function StatTile({ icon: Icon, label, color, children, tooltip }) {
  return (
    <Tooltip label={tooltip ?? children} block className="h-full w-full">
    <div className="group flex h-full min-h-[6.5rem] w-full min-w-0 flex-col gap-1.5 rounded-xl border border-border bg-surface p-2.5 shadow-soft transition-all duration-200 hover:-translate-y-0.5 hover:border-[color:var(--tile)] hover:bg-surface-alt/40 sm:gap-2 sm:p-3" style={{ '--tile': color }}>
      <p className="flex min-h-5 min-w-0 items-center truncate text-[11px] text-muted sm:text-xs">{label}</p>
      <div className="flex min-w-0 items-start gap-2 sm:gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg transition-transform duration-300 group-hover:scale-105 sm:size-9" style={{ background: `color-mix(in srgb, ${color} 15%, transparent)`, color }}>
          <Icon size={16} aria-hidden="true" />
        </span>
        <p className="heading min-w-0 truncate text-lg leading-tight text-text sm:text-xl">{children}</p>
      </div>
    </div>
    </Tooltip>
  );
}

function Row({ label, value, strong }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <dt className={strong ? 'font-semibold text-text' : 'text-muted'}>{label}</dt>
      <dd className={`tabular-nums text-text ${strong ? 'font-display text-xl font-semibold' : ''}`}>{value}</dd>
    </div>
  );
}

/* ---------- one cart line ---------- */

function CartLine({ line, price, busy, onQty, onRemove, index, otherQuantity = 0 }) {
  const entered = useEntered();
  const p = line.product;
  const qty = Number(line.quantity) || 0;
  const { available, out, over, other } = stockOf(line, otherQuantity);
  const max = available ?? 99;
  // A design line shows its own design picture; other lines show the main image.
  const img = (line.imageId && productService.getThumbUrl(line.imageId, 300)) || getMainImageUrl(p);
  const href = PATHS.product(p.category, p.group, p.slug);
  const problem = out || over;
  const color = problem ? 'var(--error)' : 'var(--accent-tone-1)';

  return (
    <li
      className={`flex gap-4 rounded-xl border bg-surface p-3 shadow-soft transition-all duration-500 hover:border-[color:var(--tile)] motion-reduce:transition-none sm:p-4 ${
        problem ? 'border-error/50' : 'border-border'
      } ${entered ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0'}`}
      style={{ '--tile': color, transitionDelay: `${Math.min(index, 6) * 40}ms` }}
    >
      <Link to={href} className="h-28 w-24 shrink-0 overflow-hidden rounded-lg bg-surface-alt sm:h-32 sm:w-28">
        {img && <img src={img} alt="" loading="lazy" className={`size-full object-cover ${out ? 'opacity-50' : ''}`} />}
      </Link>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex justify-between gap-3">
          <div className="min-w-0">
            <Link to={href} className="block truncate font-heading text-base font-semibold text-text hover:text-accent">
              {p.name}
            </Link>
            <p className="truncate text-xs text-muted">
              {[p.category, line.variant && `${p.hasDesigns ? 'Design' : 'Option'}: ${line.variant}`].filter(Boolean).join(' · ')}
            </p>
          </div>
          <p className="shrink-0 font-display text-lg font-semibold tabular-nums text-text">
            {formatMoney(price * qty)}
          </p>
        </div>

        <p className="mt-0.5 text-xs tabular-nums text-muted">{formatMoney(price)} each</p>

        {out && <p className="mt-1 text-xs font-medium text-error">Out of stock. Remove it to continue.</p>}
        {over && (
          <p className="mt-1 text-xs font-medium text-warning">
            Only {available} available for this line{other > 0 ? ` (${other} in other options).` : '.'} Lower the quantity.
          </p>
        )}

        <div className="mt-auto flex items-center justify-between gap-3 pt-3">
          <div className="flex items-center overflow-hidden rounded-lg border border-border" role="group" aria-label={`Quantity of ${p.name}`}>
            <button
              type="button"
              onClick={() => onQty(qty - 1)}
              disabled={busy || qty <= 1}
              aria-label="Decrease quantity"
              className="grid size-9 place-items-center text-text transition-colors hover:bg-surface-alt active:scale-90 disabled:opacity-40"
            >
              <Minus size={15} aria-hidden="true" />
            </button>
            <span className="w-9 text-center text-sm tabular-nums text-text">{qty}</span>
            <button
              type="button"
              onClick={() => onQty(qty + 1)}
              disabled={busy || out || qty >= max}
              aria-label="Increase quantity"
              className="grid size-9 place-items-center text-text transition-colors hover:bg-surface-alt active:scale-90 disabled:opacity-40"
            >
              <Plus size={15} aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={onRemove}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm text-error transition-colors hover:bg-error/10 disabled:opacity-40"
          >
            <Trash2 size={15} aria-hidden="true" />
            Remove
          </button>
        </div>
      </div>
    </li>
  );
}

/* ---------- page ---------- */

export default function Cart() {
  const dispatch = useAppDispatch();
  const { username } = useParams();
  const entered = useEntered();

  const lines = useAppSelector(selectCartLines);
  const sales = useAppSelector(selectSalesList);
  const count = useAppSelector(selectCartCount);
  const subtotal = useAppSelector(selectCartSubtotal);
  const delivery = useAppSelector(selectCartDeliveryCharges);
  const total = useAppSelector(selectCartTotal);
  const status = useAppSelector(selectCartStatus);
  const updating = useAppSelector(selectCartUpdating);
  const error = useAppSelector(selectCartError);

  const [clearOpen, setClearOpen] = useState(false);
  const [visibleLines, setVisibleLines] = useState(10);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [errorShown, setErrorShown] = useState(true);
  const [refreshRequested, setRefreshRequested] = useState(false);
  const ago = useTimeAgo(updatedAt);
  const productQuantities = useMemo(
    () => lines.reduce((totals, line) => {
      totals.set(line.productId, (totals.get(line.productId) || 0) + (Number(line.quantity) || 0));
      return totals;
    }, new Map()),
    [lines]
  );

  // Refresh prices and stock whenever the page opens.
  useEffect(() => {
    dispatch(fetchCart()).then(() => setUpdatedAt(new Date()));
  }, [dispatch]);

  // A new error should show again even if an old one was dismissed.
  useEffect(() => setErrorShown(true), [error]);
  useEffect(() => setVisibleLines(10), [lines.length]);

  const refresh = async () => {
    setRefreshRequested(true);
    try {
      await dispatch(fetchCart());
      setUpdatedAt(new Date());
    } finally {
      setRefreshRequested(false);
    }
  };

  const setQty = (line, quantity) =>
    dispatch(setCartQuantity({ productId: line.productId, quantity, variant: line.variant ?? undefined }));
  const remove = (line) => dispatch(removeFromCart({ productId: line.productId, variant: line.variant ?? undefined }));

  const confirmClear = async () => {
    await dispatch(clearCart());
    setClearOpen(false);
  };

  const hasProblem = useMemo(
    () =>
      lines.some((l) => {
        const quantity = Number(l.quantity) || 0;
        const other = (productQuantities.get(l.productId) || 0) - quantity;
        const s = stockOf(l, other);
        return s.out || s.over;
      }),
    [lines, productQuantities]
  );

  const loadingFirst = status === 'idle' || (status === 'loading' && lines.length === 0 && !refreshRequested);
  const refreshing = refreshRequested || (status === 'loading' && lines.length > 0);
  const busy = updating || refreshing;

  if (loadingFirst) {
    return (
      <div role="status" className="flex items-center gap-2 text-muted">
        <Loader2 size={18} className="animate-spin" aria-hidden="true" />
        Loading your cart…
      </div>
    );
  }

  if (status === 'failed' && lines.length === 0) {
    return (
      <div role="alert" className="space-y-4">
        <p className="text-error">{error || 'Could not load your cart.'}</p>
        <button type="button" onClick={refresh} className="btn btn-primary">Try again</button>
      </div>
    );
  }

  return (
    <div
      className={`space-y-5 transition-all duration-500 motion-reduce:transition-none ${
        entered ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0'
      }`}
    >
      <PageHeader
        art="cart"
        title="Cart"
        subtitle="Review your items, then check out."
        actions={(
          <div className="flex w-full min-w-0 flex-wrap items-center justify-end gap-3">
            {ago && (
              <span className="order-last flex w-full min-w-0 basis-full items-center justify-end gap-1.5 text-xs text-muted" aria-live="polite">
                <span className={`h-1.5 w-1.5 rounded-full ${busy ? 'animate-pulse bg-accent-tone-3' : 'bg-accent-tone-7'}`} />
                {busy ? 'Syncing…' : `Updated ${ago}`}
              </span>
            )}
            {lines.length > 0 && (
              <ActionButton icon={Trash2} disabled={busy} onClick={() => setClearOpen(true)}>
                Clear cart
              </ActionButton>
            )}
            <button
              type="button"
              onClick={refresh}
              disabled={busy}
              title="Fetch the latest prices and stock"
              className="group inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-surface pl-3 pr-3.5 text-sm font-medium text-text shadow-soft transition-all duration-200 hover:-translate-y-px hover:border-accent-tone-1 hover:bg-surface-alt hover:text-accent-tone-1 active:translate-y-0 active:scale-95 disabled:translate-y-0 disabled:opacity-70 disabled:hover:border-border disabled:hover:bg-surface disabled:hover:text-text"
            >
              <RefreshCw size={16} className={refreshing ? 'animate-spin' : 'transition-transform duration-500 group-hover:rotate-180'} />
              <span>{refreshing ? 'Refreshing' : 'Refresh'}</span>
            </button>
          </div>
        )}
      />

      {error && errorShown && <Notice type="error" text={error} onDismiss={() => setErrorShown(false)} />}

      {lines.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-6 py-16 text-center">
          <span className="mx-auto grid size-14 place-items-center rounded-full bg-accent-soft text-accent">
            <ShoppingBag size={26} aria-hidden="true" />
          </span>
          <p className="mt-4 font-heading text-lg font-semibold text-text">Your cart is empty</p>
          <p className="mt-1 text-sm text-muted">Add something you like and it will wait for you here.</p>
          <Link to={PATHS.products} className="btn btn-primary mt-6 hover:text-on-brown">Browse products</Link>
        </div>
      ) : (
        <>
          {/* Stats */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile icon={ShoppingBag} label="Items" color="var(--accent-tone-1)">
              <CountUp value={count} format={formatCardNumber} />
            </StatTile>
            <StatTile icon={Wallet} label="Subtotal" color="var(--accent-tone-2)" tooltip={formatFullCardMoney(subtotal)}>
              {formatCardMoney(subtotal)}
            </StatTile>
            <StatTile icon={Truck} label="Delivery" color="var(--accent-tone-3)" tooltip={delivery === 0 ? 'Free' : formatFullCardMoney(delivery)}>
              {delivery === 0 ? 'Free' : formatCardMoney(delivery)}
            </StatTile>
            <StatTile icon={CircleDollarSign} label="Total" color="var(--accent-tone-7)" tooltip={formatFullCardMoney(total)}>
              {formatCardMoney(total)}
            </StatTile>
          </div>

          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_21rem]">
            <ul className={`space-y-3 transition-opacity ${updating ? 'opacity-70' : ''}`} aria-busy={updating}>
              {lines.slice(0, visibleLines).map((line, i) => (
                <CartLine
                  key={lineKey(line)}
                  line={line}
                  price={getEffectivePricing(line.product, sales).price}
                  index={i}
                  busy={busy}
                  otherQuantity={(productQuantities.get(line.productId) || 0) - (Number(line.quantity) || 0)}
                  onQty={(q) => setQty(line, q)}
                  onRemove={() => remove(line)}
                />
              ))}
            </ul>
            {lines.length > visibleLines && (
              <button type="button" onClick={() => setVisibleLines((count) => count + 10)} className="btn btn-ghost w-full">
                Show more ({lines.length - visibleLines} left)
              </button>
            )}

            <aside className="rounded-xl border border-border bg-surface p-5 shadow-soft lg:sticky lg:top-6">
              <h2 className="heading-sm">Order summary</h2>
              <dl className="mt-4 space-y-2 text-sm">
                <Row label="Subtotal" value={formatMoney(subtotal)} />
                <Row label="Delivery" value={delivery === 0 ? 'Free' : formatMoney(delivery)} />
                <div className="border-t border-border pt-3">
                  <Row label="Total" value={formatMoney(total)} strong />
                </div>
              </dl>

              {hasProblem && (
                <p className="mt-4 flex items-start gap-2 rounded-lg bg-warning/10 p-3 text-sm text-warning">
                  <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                  Some items are unavailable or over stock. Fix the highlighted items to continue.
                </p>
              )}

              {hasProblem || busy ? (
                <button type="button" disabled className="btn btn-primary mt-5 w-full opacity-50">
                  Checkout
                </button>
              ) : (
                <Link
                  to={PATHS.user.checkout(username)}
                  className="btn btn-primary group mt-5 w-full gap-2 hover:text-on-brown"
                >
                  Checkout
                  <ArrowRight size={16} className="transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </Link>
              )}
              <Link to={PATHS.products} className="mt-3 block text-center text-sm text-muted hover:text-accent">
                Continue shopping
              </Link>
            </aside>
          </div>
        </>
      )}

      <ConfirmDialog
        open={clearOpen}
        danger
        busy={updating}
        title="Clear your cart?"
        message="Every item will be removed from your cart."
        confirmLabel="Clear cart"
        onConfirm={confirmClear}
        onCancel={() => setClearOpen(false)}
      />
    </div>
  );
}