import { useEffect, useMemo, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Lock } from "lucide-react";

import {
  ORDER_STATUS,
  PAYMENT_METHODS,
  PAYMENT_STATUS,
  deleteLatestOrderDetail,
  clearStaffWarning,
  clearTrackerError,
  fetchStaffCustomOrders,
  fetchTracker,
  orderItemKey,
  parseOrderItems,
  postOrderDetail,
  rejectOrderReturn,
  selectCustomOrderForOrder,
  selectStaffOrderById,
  selectStaffCustomOrdersUpdateError,
  selectStaffUpdateError,
  selectStaffWarning,
  selectTrackerByOrder,
  selectTrackerError,
  setOrderAdminNotes,
  setOrderTracking,
  setTrackerLink,
  updateOrderFields,
  updateOrderConfirmation,
  updateOrderPayment,
  updateOrderStatus,
  updateStaffCustomOrder,
} from "../../../store/slices/ordersSlice";
import { editableKeysFor, nextStatusesFor, normalizeStatus } from "../../../lib/appwrite/order";
import customOrderService from "../../../lib/appwrite/customOrder";
import { fetchProductById, getProductImageUrl, selectAllProducts } from "../../../store/slices/productsSlice";
import ConfirmDialog from "../../../ui/custom/modal/ConfirmDialog";
import AdminSearchSelect from "../AdminSearchSelect";
import DatePicker from "../../../ui/custom/input/DatePicker";
import TextInput from "../../../ui/custom/input/TextInput";
import { buildWhatsAppUrl } from "../../../lib/phone";

import { DrawerShell, Field, ReadValue, SectionHead, inputCls } from "./FormParts";
import { ConfirmationBadge, DeliveryChip, PaymentBadge, StatusBadge } from "./OrderBadges";
import OrderTracker from "./OrderTracker";
import SendMessageModal from "./SendMessageModal";
import { METHOD_LABEL, PAYMENT_META, STATUS_META, fullDate, money } from "./orderMeta";

/* ------------------------------------------------------------------ */
/* Choices                                                             */
/* ------------------------------------------------------------------ */

const STATUS_CHOICES = ORDER_STATUS.map((v) => ({ value: v, label: STATUS_META[v].label, tone: STATUS_META[v].tone }));
const CONFIRMATION_CHOICES = [
  { value: "false", label: "Not confirmed" },
  { value: "true", label: "Confirmed" },
];
const PAYMENT_CHOICES = PAYMENT_STATUS.map((v) => ({ value: v, label: PAYMENT_META[v].label, tone: PAYMENT_META[v].tone }));
const METHOD_CHOICES = PAYMENT_METHODS.map((v) => ({ value: v, label: METHOD_LABEL[v], tone: 1 }));
const CUSTOM_STATUS_CHOICES = [
  { value: "requested", label: "Requested" },
  { value: "contacted", label: "Contacted" },
  { value: "confirmed", label: "Confirmed" },
  { value: "in_progress", label: "In progress" },
  { value: "ready", label: "Ready" },
  { value: "cancelled", label: "Cancelled" },
];
const CONTACT_CHOICES = [
  { value: "whatsapp", label: "WhatsApp" },
  { value: "call", label: "Call" },
  { value: "email", label: "Email" },
  { value: "other", label: "Other" },
];

// cancelled / returned change stock and the customer's totals, so they ask first
const CONFIRM_STATUSES = ["cancelled", "returned"];
const FINAL_STATUSES = ["delivered", "cancelled", "returned"];

// custom request status -> order status it also moves
const CUSTOM_TO_ORDER_STATUS = { in_progress: "processing", ready: "dispatched", cancelled: "cancelled" };

const FIELDS = ["customerName", "customerPhone", "customerEmail", "city", "address", "paymentMethod", "deliveryTime", "estimatedDelivery"];

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const dateKey = (date) => {
  const p = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
};

const toDateKey = (value) => {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : dateKey(date);
};

const parseDateKey = (value) => {
  if (!value) return null;
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day, 12);
};

const addDays = (value, days) => {
  const date = parseDateKey(value);
  if (!date) return "";
  date.setDate(date.getDate() + days);
  return dateKey(date);
};

const daysBetween = (start, end) => {
  const from = parseDateKey(start);
  const to = parseDateKey(end);
  if (!from || !to) return null;
  return Math.round((Date.UTC(to.getFullYear(), to.getMonth(), to.getDate()) - Date.UTC(from.getFullYear(), from.getMonth(), from.getDate())) / 86400000);
};

const parseDeliveryDays = (value) => {
  const days = String(value ?? "").match(/\d+/g)?.map(Number).filter((n) => Number.isFinite(n) && n > 0) || [];
  return days.length ? Math.max(...days) : null;
};

const describeDeliveryTime = (days, value) => {
  const date = parseDateKey(value);
  if (days == null || !date) return "";
  const duration = `${days} ${days === 1 ? "day" : "days"}`;
  const dateLabel = date.toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long" });
  return `${duration} · ${dateLabel}`;
};

const fromOrder = (o) => ({
  customerName: o?.customerName || "",
  customerPhone: o?.customerPhone || "",
  customerEmail: o?.customerEmail || "",
  city: o?.city || "",
  address: o?.address || "",
  paymentMethod: o?.paymentMethod || "cod",
  deliveryTime: o?.deliveryTime || "",
  estimatedDelivery: toDateKey(o?.estimatedDelivery),
});

// First non-empty string of the given values.
const pickText = (...values) => values.map((v) => (typeof v === "string" ? v.trim() : "")).find(Boolean) || "";

// parseSelections can throw on rows it does not understand; never let that blank the drawer.
const safeSelections = (source) => {
  if (!source) return [];
  try {
    return customOrderService.parseSelections(source) || [];
  } catch {
    return [];
  }
};

/* ------------------------------------------------------------------ */
/* Small building blocks                                               */
/* ------------------------------------------------------------------ */

const btnCls = (primary) => `btn ${primary ? "btn-primary" : "btn-ghost"} min-h-10 gap-2 px-4 py-2 text-sm disabled:opacity-50`;

// Plain buttons (global .btn classes), so nothing depends on another component's props.
function Btn({ children, onClick, disabled, busy, primary, busyLabel = "Saving…" }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled || busy} className={btnCls(primary)}>
      {busy ? busyLabel : children}
    </button>
  );
}

// One card per task. Everything stays visible; the page scrolls, nothing hides behind tabs.
function Panel({ title, subtitle, appIcon, tone = 1, lockLabel, children }) {
  return (
    <section aria-label={title} className="min-w-0 rounded-xl border border-border bg-surface p-4 shadow-soft sm:p-5">
      <SectionHead appIcon={appIcon} title={title} subtitle={subtitle} tone={tone} lockLabel={lockLabel} />
      <div className="mt-4 grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function Row({ label, value, strong }) {
  return (
    <div className={`flex items-center justify-between gap-3 text-sm ${strong ? "font-semibold" : "text-muted"}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums text-text">{value}</dd>
    </div>
  );
}

function Stat({ label, value }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 truncate text-sm font-semibold tabular-nums text-text">{value}</dd>
    </div>
  );
}

function HelpText({ children }) {
  return <p className="mt-1.5 text-xs text-muted">{children}</p>;
}

// One selected customization (size, text, design, per-unit measure ...).
function CustomSelection({ selection }) {
  return (
    <li className="flex min-w-0 flex-wrap justify-between gap-x-3 gap-y-1 text-sm text-muted">
      <span className="min-w-0 break-words text-text">{selection.label}</span>
      <span className="shrink-0 tabular-nums">{money(selection.price)}</span>
      {selection.type === "text" && selection.text && (
        <span className="w-full min-w-0 break-words text-xs text-text">Text to customize: “{selection.text}”</span>
      )}
      {selection.type === "design" && (
        <span className="w-full text-xs font-medium text-accent-tone-6">Custom design selected. See the reference images below.</span>
      )}
      {selection.sizeDifference > 0 && (
        <span className="w-full text-xs text-muted">
          Size increase over Standard: {money(selection.sizeDifference)} per item{selection.dimensions ? ` · ${selection.dimensions}` : ""}
        </span>
      )}
      {selection.type === "perUnit" && selection.entry && (
        <span className="w-full min-w-0 break-words text-xs text-muted">
          {selection.entry.a}
          {selection.entry.b ? ` × ${selection.entry.b}` : ""} {selection.unit}
          {selection.standardMeasure > 0 ? ` · ${selection.chargeableMeasure} charged above ${selection.standardMeasure} included` : ""}
          {selection.quantity > 1 ? ` · quantity ${selection.quantity}` : ""}
        </span>
      )}
    </li>
  );
}

/* ------------------------------------------------------------------ */
/* The form                                                            */
/* ------------------------------------------------------------------ */

// Admin > Orders > one order (right-hand drawer).
//
// Layout: a summary strip on top (who, what state, how much, quick contact), then two
// columns on large screens that stack on small ones.
//   Left  = "work on the order": status and payment, custom request, tracking, notes
//   Right = "what was ordered": customer and delivery, items and customization, amounts
// Status, confirmation and payment are selections that save the moment one is picked
// (cancelled / returned ask first). Text fields keep an explicit Save button.
// The result of the last action is always shown in the footer.
export default function OrderForm({ open, orderId, onClose }) {
  const dispatch = useDispatch();
  const confirmedBy = useSelector((state) => state.auth.profile?.$id);
  const order = useSelector(selectStaffOrderById(orderId));
  const products = useSelector(selectAllProducts);
  const customOrder = useSelector(selectCustomOrderForOrder(orderId));
  const tracker = useSelector(selectTrackerByOrder(orderId));
  const updateError = useSelector(selectStaffUpdateError);
  const customUpdateError = useSelector(selectStaffCustomOrdersUpdateError);
  const warning = useSelector(selectStaffWarning);
  const trackerError = useSelector(selectTrackerError);
  const productsById = useMemo(() => new Map(products.map((product) => [product.$id, product])), [products]);
  const orderProductIds = useMemo(
    () => [...new Set(parseOrderItems(order).map((item) => item.productId).filter(Boolean))],
    [order],
  );
  const productDeliveryDays = useMemo(() => {
    if (!orderProductIds.length) return null;
    const durations = orderProductIds.map((id) => parseDeliveryDays(productsById.get(id)?.deliveryTime));
    return durations.every((days) => days != null) ? Math.max(...durations) : null;
  }, [orderProductIds, productsById]);

  const [form, setForm] = useState(() => fromOrder(order));
  const base = useRef(fromOrder(order));
  const [trackingId, setTrackingId] = useState(order?.trackingId || "");
  const [link, setLink] = useState("");
  const [adminNotes, setAdminNotes] = useState(order?.adminNotes || "");
  const [detailDraft, setDetailDraft] = useState("");
  const [pendingStatus, setPendingStatus] = useState(null); // status waiting for the confirm dialog
  const [deleteDetailOpen, setDeleteDetailOpen] = useState(false);
  const [customContactMethod, setCustomContactMethod] = useState("");
  const [customQuotedTotal, setCustomQuotedTotal] = useState("");
  const [customAdminNotes, setCustomAdminNotes] = useState("");
  const [customLoaded, setCustomLoaded] = useState(false);
  const [busy, setBusy] = useState(""); // which control is working
  const [flash, setFlash] = useState("");
  const [messageOpen, setMessageOpen] = useState(false);
  const [deliveryLookupError, setDeliveryLookupError] = useState("");
  const requestedProductIds = useRef(new Set());

  useEffect(() => {
    requestedProductIds.current = new Set();
    setDeliveryLookupError("");
  }, [orderId]);

  useEffect(() => {
    if (!order || !["pending", "processing"].includes(normalizeStatus(order.status))) return;
    const missingIds = orderProductIds.filter((id) => !productsById.has(id) && !requestedProductIds.current.has(id));
    if (!missingIds.length) return;
    missingIds.forEach((id) => requestedProductIds.current.add(id));
    missingIds.forEach((id) => {
      dispatch(fetchProductById(id)).unwrap().catch(() => {
        setDeliveryLookupError("Could not load delivery timing for one or more products.");
      });
    });
  }, [dispatch, order, orderProductIds, productsById]);

  useEffect(() => {
    dispatch(clearStaffWarning());
    dispatch(clearTrackerError());
    setCustomLoaded(false);
    if (!orderId) return undefined;
    let cancelled = false;
    dispatch(fetchTracker({ orderId }));
    if (order?.isCustom) {
      Promise.resolve(dispatch(fetchStaffCustomOrders({ orderId }))).then(() => {
        if (!cancelled) setCustomLoaded(true);
      });
    } else {
      setCustomLoaded(true);
    }
    return () => {
      cancelled = true;
    };
  }, [dispatch, orderId, order?.isCustom]);

  // After a save the row changes: take the new values, but keep what is still being typed.
  useEffect(() => {
    if (!order) return;
    const next = fromOrder(order);
    setForm((f) => {
      const out = { ...next };
      FIELDS.forEach((k) => {
        if (f[k] !== base.current[k]) out[k] = f[k];
      });
      return out;
    });
    base.current = next;
  }, [order?.$updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!order || !["pending", "processing"].includes(normalizeStatus(order.status))) return;
    const startDate = toDateKey(order.$createdAt) || dateKey(new Date());
    const savedDate = toDateKey(order.estimatedDelivery);
    const estimatedDate = savedDate || (productDeliveryDays != null ? addDays(startDate, productDeliveryDays) : "");
    const days = daysBetween(startDate, estimatedDate);
    const deliveryTime = describeDeliveryTime(days, estimatedDate);
    if (!estimatedDate || !deliveryTime) return;
    setForm((current) => {
      if (current.estimatedDelivery !== savedDate || current.deliveryTime !== (order.deliveryTime || "")) return current;
      return { ...current, estimatedDelivery: estimatedDate, deliveryTime };
    });
  }, [order, productDeliveryDays]);

  useEffect(() => {
    setTrackingId(order?.trackingId || "");
  }, [order?.trackingId]);
  useEffect(() => {
    setAdminNotes(order?.adminNotes || "");
  }, [order?.adminNotes]);
  useEffect(() => {
    setLink(tracker?.link || "");
  }, [tracker?.link]);
  useEffect(() => {
    if (!customOrder) return;
    setCustomContactMethod(customOrder.contactMethod || "");
    setCustomQuotedTotal(customOrder.quotedTotal == null ? "" : String(customOrder.quotedTotal));
    setCustomAdminNotes(customOrder.adminNotes || "");
  }, [customOrder]);

  if (!order) return null;

  /* ---------- derived state ---------- */

  const allowed = editableKeysFor(order.status);
  const currentStatus = normalizeStatus(order.status);
  const isFinalStatus = FINAL_STATUSES.includes(currentStatus);
  const nextStatuses = nextStatusesFor(order.status);
  const returnRequested = order.returnRequestStatus === "requested";
  // "Returned" can only be picked while the customer has an open return request.
  const statusChoices = STATUS_CHOICES.filter(
    (c) => c.value === currentStatus || (nextStatuses.includes(c.value) && (c.value !== "returned" || returnRequested)),
  );
  const changed = FIELDS.filter((k) => allowed.includes(k) && form[k] !== base.current[k]);
  const lock = allowed.includes("customerName") ? "" : allowed.includes("address") ? "Address only" : "Read only";
  const items = parseOrderItems(order);
  const orderCreatedDate = toDateKey(order.$createdAt) || dateKey(new Date());
  const hasLoadedAllProducts = orderProductIds.every((id) => productsById.has(id));
  const missingProductDeliveryTime = orderProductIds.length > 0 && hasLoadedAllProducts && productDeliveryDays == null;
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const setEstimatedDelivery = (value) => {
    const days = daysBetween(orderCreatedDate, value);
    setForm((current) => ({
      ...current,
      estimatedDelivery: value,
      deliveryTime: value ? describeDeliveryTime(days, value) : "",
    }));
  };
  const problem = updateError || customUpdateError || trackerError;
  const isConfirmed = Boolean(order.isConfirmed);
  const whatsappUrl = buildWhatsAppUrl(order.customerPhone);

  // Customization: the order row, then the custom request row. Show "none" only when both are loaded and empty.
  const customText = pickText(
    order.customDetails,
    customOrder?.customDetails,
    customOrder?.details,
    customOrder?.description,
    customOrder?.requirements,
    customOrder?.customerNotes,
  );
  const orderSelections = safeSelections(order);
  const selections = orderSelections.length ? orderSelections : safeSelections(customOrder);
  const referenceUrls = customOrder?.referenceFileIds?.length ? customOrderService.getReferenceUrls(customOrder.referenceFileIds) : [];
  const hasCustomInfo = Boolean(customText) || selections.length > 0 || referenceUrls.length > 0;

  const customDirty = customOrder
    ? (customContactMethod || "") !== (customOrder.contactMethod || "") ||
      customQuotedTotal !== (customOrder.quotedTotal == null ? "" : String(customOrder.quotedTotal)) ||
      customAdminNotes !== (customOrder.adminNotes || "")
    : false;
  const trackingDirty = trackingId.trim() !== (order.trackingId || "");
  const linkDirty = link.trim() !== (tracker?.link || "");

  /* ---------- actions ---------- */

  // Runs one thunk. Failures land in the store and show in the footer.
  const run = async (key, action, done) => {
    setBusy(key);
    setFlash("");
    try {
      await dispatch(action).unwrap();
      setFlash(done);
      return true;
    } catch {
      return false;
    } finally {
      setBusy("");
    }
  };

  const saveStatus = async (value) => {
    await run("status", updateOrderStatus({ orderId, status: value }), `Status changed to ${STATUS_META[value]?.label || value}`);
    setPendingStatus(null);
  };
  const changeStatus = (value) => {
    if (!value || value === currentStatus) return;
    if (CONFIRM_STATUSES.includes(value)) setPendingStatus(value);
    else saveStatus(value);
  };

  const changeConfirmation = (value) => {
    if (isFinalStatus || (value === "true") === isConfirmed) return;
    run("confirmation", updateOrderConfirmation({ orderId, isConfirmed: value === "true", confirmedBy }), "Confirmation updated");
  };
  const changePayment = (value) => {
    if (isFinalStatus || !value || value === order.paymentStatus) return;
    run("payment", updateOrderPayment({ orderId, paymentStatus: value }), `Payment set to ${PAYMENT_META[value]?.label || value}`);
  };

  const changeCustomStatus = async (value) => {
    if (isFinalStatus || !customOrder || !value || value === customOrder.status) return;
    const mapped = CUSTOM_TO_ORDER_STATUS[value];
    if (mapped && mapped !== order.status) {
      if (CONFIRM_STATUSES.includes(mapped)) setPendingStatus(mapped);
      else await run("custom-status", updateOrderStatus({ orderId, status: mapped }), "Request status updated");
      return;
    }
    const patch = { status: value };
    if (value === "contacted") patch.contactedAt = new Date().toISOString();
    await run("custom-status", updateStaffCustomOrder({ rowId: customOrder.$id, patch }), "Request status updated");
  };

  const saveCustomDetails = () => {
    if (isFinalStatus || !customOrder) return;
    return run(
      "custom-details",
      updateStaffCustomOrder({
        rowId: customOrder.$id,
        patch: { contactMethod: customContactMethod || null, quotedTotal: customQuotedTotal, adminNotes: customAdminNotes },
      }),
      "Custom request saved",
    );
  };

  const saveDetails = () => {
    if (isFinalStatus) return;
    const data = {};
    changed.forEach((k) => {
      data[k] = form[k];
    });
    if (data.estimatedDelivery) data.estimatedDelivery = `${data.estimatedDelivery}T12:00`;
    run("details", updateOrderFields({ orderId, data }), "Customer details saved");
  };

  const saveTracking = async () => {
    if (isFinalStatus) return;
    if (trackingDirty && !(await run("tracking", setOrderTracking({ orderId, trackingId: trackingId.trim() }), "Tracking saved"))) return;
    if (linkDirty) await run("tracking", setTrackerLink({ orderId, link }), "Tracking saved");
  };

  const postDetail = async () => {
    if (await run("detail", postOrderDetail({ orderId, detail: detailDraft }), "Customer update posted")) setDetailDraft("");
  };
  const deleteDetail = async () => {
    if (isFinalStatus) return;
    if (await run("delete-detail", deleteLatestOrderDetail({ orderId }), "Latest update deleted")) setDeleteDetailOpen(false);
  };

  // A field the order's status still allows is an input, otherwise plain text.
  const field = (key, label, { optional, area, type = "text", className = "" } = {}) =>
    allowed.includes(key) ? (
      area ? (
        <Field key={key} label={label} optional={optional} className={className}>
          <textarea aria-label={label} value={form[key]} onChange={set(key)} rows={3} className={`${inputCls()} resize-none py-2`} />
        </Field>
      ) : (
        <TextInput
          key={key}
          label={optional ? `${label} (optional)` : label}
          type={type}
          value={form[key]}
          onChange={set(key)}
          className={className}
        />
      )
    ) : (
      <ReadValue key={key} label={label} className={className}>
        {order[key] || "—"}
      </ReadValue>
    );

  const pendingLabel = STATUS_META[pendingStatus]?.label?.toLowerCase() || "updated";

  /* ---------- render ---------- */

  return (
    <>
      <DrawerShell
        open={open}
        onClose={onClose}
        label="Order details"
        title={<span className="tabular-nums">{order.orderNumber}</span>}
        subtitle={`Placed ${fullDate(order.$createdAt)}`}
        footer={
          <>
            <p
              role={problem ? "alert" : undefined}
              aria-live="polite"
              className={`min-w-0 flex-1 text-xs ${problem ? "text-error" : warning ? "text-warning" : flash ? "text-success" : "text-muted"}`}
            >
              {problem || warning || flash || (busy ? "Saving…" : "Changes to a selection save as soon as you pick it.")}
            </p>
            <div className="flex shrink-0 items-center gap-2">
              <Btn onClick={() => setMessageOpen(true)}>Send message</Btn>
              <Btn onClick={onClose}>Close</Btn>
            </div>
          </>
        }
      >
        {/* summary: who, what state, how much, quick contact */}
        <div className="rounded-xl border border-border bg-surface p-4 shadow-soft sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={currentStatus} />
                <PaymentBadge status={order.paymentStatus} />
                <ConfirmationBadge confirmed={isConfirmed} />
                <DeliveryChip type={order.deliveryType} />
                {order.isCustom && (
                  <span className="inline-flex rounded-full bg-accent-tone-6/10 px-2 py-0.5 text-[11px] font-medium text-accent-tone-6">
                    Custom order
                  </span>
                )}
              </div>
              <div>
                <p className="truncate text-base font-semibold text-text">{order.customerName || "Customer"}</p>
                <p className="truncate text-xs text-muted">{[order.customerPhone, order.city].filter(Boolean).join(" · ")}</p>
              </div>
            </div>
          </div>
          <dl className="mt-4 grid grid-cols-3 gap-3 border-t border-border pt-4">
            <Stat label="Order total" value={money(order.total)} />
            <Stat label="Paid in advance" value={money(order.advanceAmount)} />
            <Stat label="To collect on delivery" value={money(order.codAmount)} />
          </dl>
        </div>

        {isFinalStatus && (
          <div role="note" className="flex items-start gap-2 rounded-lg border border-border bg-surface-alt px-3 py-2.5 text-sm text-muted">
            <Lock size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
            <span>This order is {STATUS_META[currentStatus]?.label.toLowerCase()}, so status, payment and tracking are locked.</span>
          </div>
        )}

        <div className="space-y-4">
          <Panel title="Status and payment" subtitle="Pick an option to save it" appIcon="donut_chart" tone={1}>
            {returnRequested && (
              <div className="space-y-2 rounded-md border border-warning/30 bg-warning/5 p-3 sm:col-span-2">
                <p className="text-sm font-medium text-text">
                  Customer asked to return this order{order.returnRequestedAt ? ` on ${fullDate(order.returnRequestedAt)}` : ""}
                </p>
                {order.returnRequestNote && <p className="whitespace-pre-wrap text-sm text-muted">{order.returnRequestNote}</p>}
                <div className="flex flex-wrap gap-2">
                  <Btn primary busy={busy === "status"} onClick={() => setPendingStatus("returned")}>
                    Approve return
                  </Btn>
                  <Btn
                    busy={busy === "return-request"}
                    disabled={isFinalStatus}
                    onClick={() => run("return-request", rejectOrderReturn({ orderId }), "Return request declined")}
                  >
                    Decline request
                  </Btn>
                </div>
              </div>
            )}

            <Field label="Order status" hint={busy === "status" ? "Saving…" : ""} className="min-w-0 sm:col-span-2">
              <AdminSearchSelect
                className="min-w-0"
                aria-label="Order status"
                value={currentStatus}
                onChange={changeStatus}
                options={statusChoices}
                size="md"
                disabled={busy === "status" || statusChoices.length < 2}
              />
              {!isFinalStatus && !returnRequested && nextStatuses.includes("returned") && (
                <HelpText>“Returned” appears here once the customer requests a return.</HelpText>
              )}
            </Field>

            <Field label="Confirmation" hint={busy === "confirmation" ? "Saving…" : ""} className="min-w-0">
              <AdminSearchSelect
                className="min-w-0"
                aria-label="Order confirmation"
                value={isConfirmed ? "true" : "false"}
                onChange={changeConfirmation}
                options={CONFIRMATION_CHOICES}
                size="md"
                disabled={isFinalStatus || busy === "confirmation"}
              />
              {isConfirmed && order.confirmedAt && <HelpText>Confirmed {fullDate(order.confirmedAt)}</HelpText>}
            </Field>

            <Field label="Payment status" hint={busy === "payment" ? "Saving…" : ""} className="min-w-0">
              <AdminSearchSelect
                className="min-w-0"
                aria-label="Payment status"
                value={order.paymentStatus}
                onChange={changePayment}
                options={PAYMENT_CHOICES}
                size="md"
                disabled={isFinalStatus || busy === "payment"}
              />
            </Field>
          </Panel>

          {order.isCustom && (
            <Panel title="Custom request" subtitle="Quote, contact and progress for this customization" appIcon="single_box" tone={6}>
              {customOrder ? (
                <>
                  <Field label="Request status" hint={busy === "custom-status" ? "Saving…" : ""} className="min-w-0 sm:col-span-2">
                    <AdminSearchSelect
                      className="min-w-0"
                      aria-label="Request status"
                      value={customOrder.status || "requested"}
                      onChange={changeCustomStatus}
                      options={CUSTOM_STATUS_CHOICES}
                      size="md"
                      disabled={isFinalStatus || busy === "custom-status" || busy === "status"}
                    />
                    {whatsappUrl && (
                      <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className={`${btnCls(false)} mt-3`}>
                        Open WhatsApp
                      </a>
                    )}
                    {customOrder.contactedAt && <HelpText>Contacted {fullDate(customOrder.contactedAt)}</HelpText>}
                    <HelpText>“In progress” also sets the order to Processing, and “Ready” sets it to Dispatched.</HelpText>
                  </Field>
                  <Field label="How you contacted them" optional className="min-w-0">
                    <AdminSearchSelect
                      className="min-w-0"
                      aria-label="Contact method"
                      value={customContactMethod}
                      onChange={(v) => setCustomContactMethod(v || "")}
                      options={CONTACT_CHOICES}
                      placeholder="Choose a method"
                      clearable
                      size="md"
                      disabled={isFinalStatus}
                    />
                  </Field>
                  <TextInput
                    label="Quoted total (Rs)"
                    type="number"
                    min="0"
                    value={customQuotedTotal}
                    onChange={(event) => setCustomQuotedTotal(event.target.value)}
                    disabled={isFinalStatus}
                  />
                  <Field label="Notes for the team" optional className="sm:col-span-2">
                    <textarea
                      aria-label="Custom request notes"
                      value={customAdminNotes}
                      onChange={(event) => setCustomAdminNotes(event.target.value)}
                      maxLength={2000}
                      rows={3}
                      className={`${inputCls()} resize-none py-2`}
                      disabled={isFinalStatus}
                    />
                  </Field>
                  <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                    <Btn primary busy={busy === "custom-details"} disabled={isFinalStatus || !customDirty} onClick={saveCustomDetails}>
                      Save quote and notes
                    </Btn>
                  </div>
                </>
              ) : (
                <p className="text-sm text-muted sm:col-span-2">
                  {customLoaded ? "No custom request record was found for this order." : "Loading the custom request…"}
                </p>
              )}
            </Panel>
          )}

          <Panel title="Tracking and customer updates" subtitle="What the customer sees on their order page" appIcon="truck" tone={2}>
            <TextInput
              label="Courier tracking number (optional)"
              value={trackingId}
              onChange={(e) => setTrackingId(e.target.value)}
              maxLength={100}
              placeholder="e.g. 3012345678"
              disabled={isFinalStatus}
            />
            <TextInput
              label="Courier link (optional)"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="Paste the tracking link"
              disabled={isFinalStatus}
            />
            <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
              <Btn primary busy={busy === "tracking"} disabled={isFinalStatus || (!trackingDirty && !linkDirty)} onClick={saveTracking}>
                Save tracking
              </Btn>
            </div>

            <div className="border-t border-border pt-4 sm:col-span-2">
              <h4 className="mb-3 text-sm font-medium text-text">Timeline</h4>
              <OrderTracker order={order} tracker={tracker} loading={!tracker && !trackerError} />
            </div>

            <div className="space-y-2 border-t border-border pt-4 sm:col-span-2">
              <TextInput
                label="Write an update for the customer"
                value={detailDraft}
                onChange={(event) => setDetailDraft(event.target.value)}
                maxLength={300}
                showCount
              />
              <div className="flex flex-wrap items-center gap-3">
                <Btn primary busy={busy === "detail"} busyLabel="Posting…" disabled={!detailDraft.trim()} onClick={postDetail}>
                  Post update
                </Btn>
                {!isFinalStatus && tracker?.updates?.[0]?.kind === "detail" && (
                  <button type="button" onClick={() => setDeleteDetailOpen(true)} className="text-sm text-error underline">
                    Delete latest update
                  </button>
                )}
              </div>
            </div>
          </Panel>

          <Panel
            title="Customer and delivery"
            subtitle={lock ? "Some details are locked at this stage" : "Edit, then save"}
            appIcon="customers"
            tone={3}
            lockLabel={lock}
          >
            {field("customerName", "Name")}
            {field("customerPhone", "Phone")}
            {field("customerEmail", "Email", { optional: true, type: "email" })}
            {field("city", "City")}
            {field("address", "Address", { area: true, className: "sm:col-span-2" })}
            {field("deliveryTime", "Preferred delivery time", { optional: true })}
            {allowed.includes("estimatedDelivery") ? (
              <Field label="Estimated delivery" optional>
                <DatePicker
                  aria-label="Estimated delivery date"
                  value={form.estimatedDelivery}
                  onChange={setEstimatedDelivery}
                  min={orderCreatedDate}
                  clearable
                  placeholder="Pick an estimated date"
                />
                {deliveryLookupError ? (
                  <p role="alert" className="mt-1.5 text-xs text-error">{deliveryLookupError}</p>
                ) : missingProductDeliveryTime ? (
                  <p className="mt-1.5 text-xs text-muted">Set delivery days on each product to calculate an estimate automatically.</p>
                ) : null}
              </Field>
            ) : (
              <ReadValue label="Estimated delivery">{order.estimatedDelivery ? fullDate(order.estimatedDelivery) : "—"}</ReadValue>
            )}
            <Field label="Payment method" className="min-w-0 sm:col-span-2">
              {allowed.includes("paymentMethod") ? (
                <AdminSearchSelect
                  className="min-w-0"
                  aria-label="Payment method"
                  value={form.paymentMethod}
                  onChange={(paymentMethod) => setForm((f) => ({ ...f, paymentMethod }))}
                  options={METHOD_CHOICES}
                  size="md"
                />
              ) : (
                <p className="text-sm text-text">{METHOD_LABEL[order.paymentMethod] || "—"}</p>
              )}
            </Field>
            {order.notes && (
              <ReadValue label="Note from the customer" className="sm:col-span-2">
                {order.notes}
              </ReadValue>
            )}
            {lock !== "Read only" && (
              <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                <Btn primary busy={busy === "details"} disabled={!changed.length} onClick={saveDetails}>
                  Save details
                </Btn>
              </div>
            )}
          </Panel>

          <Panel
            title="Items"
            subtitle={`${items.length} ${items.length === 1 ? "item" : "items"} on this order`}
            appIcon="single_box"
            tone={5}
            lockLabel="Read only"
          >
            {items.length > 0 ? (
              <ul className="divide-y divide-border rounded-md border border-border bg-surface-alt/30 sm:col-span-2">
                {items.map((i) => {
                  const image = getProductImageUrl(i.fileId);
                  return (
                    <li key={orderItemKey(i)} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="size-12 shrink-0 overflow-hidden rounded-md border border-border bg-surface-alt">
                          {image && <img src={image} alt="" loading="lazy" className="size-full object-cover" />}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-medium text-text">{i.name || "Product"}</p>
                          <p className="text-xs text-muted">
                            {i.quantity} × {money(i.price)}
                            {i.variant ? ` · ${i.variant}` : ""}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 font-medium tabular-nums text-text">{money((Number(i.price) || 0) * (Number(i.quantity) || 0))}</span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-muted sm:col-span-2">No items are listed on this order.</p>
            )}
          </Panel>

          {order.isCustom && (
            <Panel title="Customization" subtitle="Exactly what the customer asked for" appIcon="single_box" tone={6} lockLabel="Read only">
              <div className="space-y-4 sm:col-span-2">
                {customText && <p className="whitespace-pre-line break-words text-sm text-text">{customText}</p>}

                {selections.length > 0 && (
                  <ul className="space-y-2 rounded-md border border-accent-tone-6/30 bg-accent-tone-6/5 p-3">
                    {selections.map((selection) => (
                      <CustomSelection key={selection.id} selection={selection} />
                    ))}
                  </ul>
                )}

                {referenceUrls.length > 0 && (
                  <div>
                    <p className="mb-2 text-xs font-medium text-text">Reference images from the customer</p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {referenceUrls.map((url, index) => (
                        <a key={url} href={url} target="_blank" rel="noopener noreferrer" aria-label={`Open customer reference image ${index + 1}`}>
                          <img
                            src={url}
                            alt={`Customer reference ${index + 1}`}
                            loading="lazy"
                            className="aspect-square w-full rounded-md border border-border object-cover"
                          />
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {!hasCustomInfo && (
                  <p className="text-sm text-muted">
                    {customLoaded
                      ? "The customer did not leave any customization details. Contact them to confirm what they want."
                      : "Loading customization details…"}
                  </p>
                )}
              </div>
            </Panel>
          )}

          <Panel title="Amounts" subtitle="What the customer pays" appIcon="coins" tone={4} lockLabel="Read only">
            <dl className="space-y-1.5 sm:col-span-2">
              <Row label="Subtotal" value={money(order.subtotal)} />
              <Row label="Delivery" value={money(order.deliveryCharges)} />
              {Number(order.discount) > 0 && <Row label="Discount" value={`− ${money(order.discount)}`} />}
              <div className="border-t border-border pt-2">
                <Row label="Total" value={money(order.total)} strong />
              </div>
              {Number(order.advanceAmount) > 0 && <Row label="Paid in advance" value={money(order.advanceAmount)} />}
              <Row label="To collect on delivery" value={money(order.codAmount)} />
            </dl>
          </Panel>

          <Panel title="Notes for the team" subtitle="Only staff can see these" appIcon="disclaimer" tone={8}>
            <div className="space-y-3 sm:col-span-2">
              <textarea
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
                rows={3}
                maxLength={1000}
                aria-label="Notes for the team"
                placeholder="Anything the team should know about this order"
                className={`${inputCls()} resize-none py-2`}
                disabled={isFinalStatus}
              />
              <Btn
                primary
                busy={busy === "notes"}
                disabled={isFinalStatus || adminNotes.trim() === (order.adminNotes || "")}
                onClick={() => run("notes", setOrderAdminNotes({ orderId, adminNotes: adminNotes.trim() }), "Notes saved")}
              >
                Save notes
              </Btn>
            </div>
          </Panel>
        </div>
      </DrawerShell>

      <ConfirmDialog
        open={Boolean(pendingStatus)}
        danger
        busy={busy === "status"}
        title={`Mark order as ${pendingLabel}?`}
        message={
          pendingStatus === "cancelled"
            ? "This cancels the order. It is only possible before the order is dispatched."
            : pendingStatus === "returned"
              ? "This completes the customer’s return request and restores the items to stock."
              : "Update the order status?"
        }
        confirmLabel={`Mark ${pendingLabel}`}
        onConfirm={() => saveStatus(pendingStatus)}
        onCancel={() => setPendingStatus(null)}
      />
      <SendMessageModal open={messageOpen} order={order} onClose={() => setMessageOpen(false)} />
      <ConfirmDialog
        open={deleteDetailOpen}
        danger
        busy={busy === "delete-detail"}
        title="Delete the latest customer update?"
        message="The customer will no longer see this update. The previous order detail will become current."
        confirmLabel="Delete update"
        onConfirm={deleteDetail}
        onCancel={() => setDeleteDetailOpen(false)}
      />
    </>
  );
}