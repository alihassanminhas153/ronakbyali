import { useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { CalendarDays, Pencil, Plus, RefreshCw, Repeat, Tag, Trash2 } from 'lucide-react';

import { alertService } from '../../../lib/appwrite';
import productService from '../../../lib/appwrite/product';
import { addToast } from '../../../store/slices/uiSlice';
import {
  deleteSale,
  fetchSales,
  selectSalesError,
  selectSalesList,
  selectSalesStatus,
  updateSale,
} from '../../../store/slices/saleSlice';
import { buildProductSaleUpdate, getProductSaleIds, getSaleStatus, getSaleWindow } from '../../../lib/saleMath';
import ActionButton from '../../../ui/custom/button/ActionButton';
import ConfirmDialog from '../../../ui/custom/modal/ConfirmDialog';
import Modal from '../../../ui/custom/modal/Modal';
import FloatingNotices, { useNotices } from '../../../ui/custom/toast/FloatingNotice';
import Collapse from '../../../ui/custom/motion/Collapse';
import SaleForm from './SaleForm';

const DATE_FORMAT = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function dateLabel(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Unknown date' : DATE_FORMAT.format(date);
}

function StatusBadge({ sale }) {
  const status = getSaleStatus(sale);
  const style = {
    active: 'bg-accent-tone-7/10 text-accent-tone-7',
    upcoming: 'bg-accent-tone-3/10 text-accent-tone-3',
    ended: 'bg-surface-alt text-muted',
  }[status];
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${style}`}>{status}</span>;
}

export default function SalesDrawer({ open, onClose }) {
  const dispatch = useDispatch();
  const sales = useSelector(selectSalesList);
  const status = useSelector(selectSalesStatus);
  const error = useSelector(selectSalesError);
  const { notices, push: notify, dismiss } = useNotices();
  const [view, setView] = useState('list');
  const [editing, setEditing] = useState(null);
  const [toDelete, setToDelete] = useState(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  // Saves the new start / end for auto-renew sales that have expired (runs whenever an admin opens Sales).
  const renewing = useRef(false);
  const renewExpired = async (rows = []) => {
    if (renewing.current) return;
    const due = rows.filter((sale) => sale.autoRenew && getSaleWindow(sale).cycles > 0);
    if (!due.length) return;
    renewing.current = true;
    try {
      for (const sale of due) {
        const { startsAt, endsAt } = getSaleWindow(sale);
        await dispatch(updateSale([sale.$id, { startsAt, endsAt }])).unwrap().catch(() => {});
      }
    } finally {
      renewing.current = false;
    }
  };

  useEffect(() => {
    if (!open) return;
    setView('list');
    setEditing(null);
    dispatch(fetchSales())
      .unwrap()
      .then((rows) => renewExpired(rows))
      .catch(() => {});
  }, [dispatch, open]); // eslint-disable-line react-hooks/exhaustive-deps

  const startAdd = () => {
    setEditing(null);
    setView('form');
  };
  const startEdit = (sale) => {
    setEditing(sale);
    setView('form');
  };
  const onSaved = () => {
    setView('list'); // editing is kept until the next add/edit so the form doesn't blank while closing
    dispatch(fetchSales());
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    setDeleting(true);
    setDeleteError('');
    try {
      const all = await productService.getProducts();
      if (!Array.isArray(all)) throw new Error('Could not load products using this sale.');

      // products keep any other sale they are in; the best remaining one is applied
      const remaining = sales.filter((item) => item.$id !== toDelete.$id);
      const updates = all
        .filter((product) => getProductSaleIds(product).includes(toDelete.$id))
        .map((product) => ({
          id: product.$id,
          data: buildProductSaleUpdate(
            product,
            getProductSaleIds(product).filter((id) => id !== toDelete.$id),
            remaining,
            productService.formatPrice
          ),
        }));
      if (updates.length && !(await productService.updateProducts(updates))) {
        throw new Error('Could not clear this sale from every product.');
      }

      if (toDelete.alertId && !(await alertService.deleteAlert(toDelete.alertId))) {
        throw new Error('Could not delete the sale’s linked alert.');
      }
      await dispatch(deleteSale(toDelete.$id)).unwrap();
      dispatch(addToast({ type: 'success', message: 'Sale deleted' }));
      setDeleteOpen(false);
      setToDelete(null);
    } catch (error) {
      // shown as a floating message instead of inside the dialog
      notify({ type: 'error', message: typeof error === 'string' ? error : error?.message || 'Could not delete the sale.' });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        busy={deleting}
        variant="drawer"
        title={view === 'form' ? (editing ? 'Edit sale' : 'Add sale') : 'Sales'}
        description={view === 'form' ? 'Set the sale period and discount.' : 'Manage product sales and their dates.'}
      >
        <Collapse open={view === 'form'} duration={350}>
          {/* key restarts the form for each add / edit */}
          <SaleForm key={editing?.$id || 'new'} sale={editing} onCancel={() => setView('list')} onSaved={onSaved} onNotice={notify} />
        </Collapse>
        <Collapse open={view === 'list'} duration={350} clip>
          <div className="space-y-5">
            <div className="flex justify-end">
              <ActionButton icon={Plus} onClick={startAdd}>Add sale</ActionButton>
            </div>

            {status === 'loading' && (
              <div role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-muted">
                <RefreshCw size={16} className="animate-spin" aria-hidden="true" />
                Loading sales…
              </div>
            )}
            {status === 'failed' && (
              <div role="alert" className="rounded-md border border-error/40 bg-error/10 p-4 text-sm text-error">
                {error || 'Could not load sales.'}
                <button type="button" onClick={() => dispatch(fetchSales())} className="ml-2 underline">Try again</button>
              </div>
            )}
            {status !== 'loading' && status !== 'failed' && sales.length === 0 && (
              <div className="rounded-lg border border-dashed border-border p-8 text-center">
                <Tag size={24} className="mx-auto text-muted" aria-hidden="true" />
                <p className="mt-3 font-medium text-text">No sales yet</p>
                <p className="mt-1 text-sm text-muted">Create a sale to apply a discount to products.</p>
              </div>
            )}
            <ul className="space-y-3">
              {sales.map((sale) => (
                <li key={sale.$id} className="rounded-lg border border-border bg-bg p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="truncate font-semibold text-text">{sale.name}</h3>
                        <StatusBadge sale={sale} />
                      </div>
                      <p className="mt-1 text-sm font-medium text-accent">
                        {Number(sale.discountPercentage) || 0}% off
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => startEdit(sale)}
                        aria-label={`Edit ${sale.name}`}
                        className="grid size-9 place-items-center rounded-md text-muted hover:bg-surface-alt hover:text-text focus-visible:outline-2 focus-visible:outline-accent"
                      >
                        <Pencil size={16} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => { setToDelete(sale); setDeleteError(''); setDeleteOpen(true); }}
                        aria-label={`Delete ${sale.name}`}
                        className="grid size-9 place-items-center rounded-md text-muted hover:bg-error/10 hover:text-error focus-visible:outline-2 focus-visible:outline-error"
                      >
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <p className="mt-3 flex items-start gap-2 text-xs leading-5 text-muted">
                    <CalendarDays size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                    <span>{dateLabel(getSaleWindow(sale).startsAt)} – {dateLabel(getSaleWindow(sale).endsAt)}</span>
                    {sale.autoRenew && <Repeat size={14} className="ml-1 inline text-accent" aria-label="Auto renew" />}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </Collapse>
      </Modal>

      {/* lives here (not in the form) so warnings after saving stay visible when the form closes */}
      <FloatingNotices notices={notices} onDismiss={dismiss} />

      <ConfirmDialog
        open={deleteOpen}
        danger
        busy={deleting}
        error={deleteError}
        title="Delete sale?"
        message={toDelete ? `Delete “${toDelete.name}”, remove it from its products, and delete its linked alert?` : ''}
        confirmLabel="Delete sale"
        onConfirm={confirmDelete}
        onCancel={() => setDeleteOpen(false)}
      />
    </>
  );
}