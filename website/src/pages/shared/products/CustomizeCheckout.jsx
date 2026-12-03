// src/pages/shared/products/CustomizeCheckout.jsx
//
// Customization order, in steps that slide sideways like a marquee:
//   1. Your order     product image, size / color picks, customizations, quantity, references and live price
//   2. Your details   saved profile / last order, delivery address and account options
//
// Reference images survive the Google sign-in redirect: they are kept in IndexedDB (lib/pendingFiles).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { useDispatch, useSelector } from 'react-redux';
import { Check, ChevronLeft, Minus, Plus } from 'lucide-react';

import { clearProductDetail, fetchProductBySlug, selectProductDetail, selectProductDetailStatus } from '../../../store/slices/productsSlice';
import { clearLastPlacedOrder, fetchMyOrders, placeCustomOrder, selectLastPlacedOrder, selectPlaceOrderError, selectPlaceOrderStatus } from '../../../store/slices/ordersSlice';
import { continueWithGoogle } from '../../../store/slices/authSlice';
import { selectSalesList } from '../../../store/slices/saleSlice';
import { getDeliveryChargesForLines } from '../../../store/slices/cartSlice';
import { placeGuestCustomOrder } from '../../../store/slices/checkoutThunks';
import { PATHS } from '../../../router/path';
import { clearDraft, fillFromProfile, loadDraft, saveDraft, validateDetails } from '../../../lib/checkoutDraft';
import { isAreaUnit, lengthUnitOf, MAX_CUSTOM_TEXT_LENGTH, parseCustomOptions, priceCustomSelection } from '../../../lib/customPricing';
import { describeSize, getSizePriceDifference, isColorAttribute, isCssColor, parseProductAttributes } from '../../../lib/productAttributes';
import { clearPending, loadPending, savePending } from '../../../lib/pendingFiles';
import { normalizeNumberInput } from '../../../lib/numberInput';
import { generatePassword } from '../../../lib/generatePassword';
import productService from '../../../lib/appwrite/product';
import { getEffectivePricing } from '../../../lib/saleMath';
import { GoogleButton, OrDivider } from '../../../ui/custom/checkout/CheckoutParts';
import PasswordNotice from '../../../ui/custom/checkout/PasswordNotice';
import PageHeader from '../../../ui/custom/PageHeader';
import TextInput from '../../../ui/custom/input/TextInput';
import SelectInput from '../../../ui/custom/input/SelectInput';
import { OrderSuccessArt } from '../../../ui/art';
import NotFound from '../structure/NotFound';

const DELIVERY_OPTIONS = [
  { value: 'regular', label: 'Regular delivery' },
  { value: 'fast', label: 'Fast delivery' },
  { value: 'pickup', label: 'Pickup' },
];
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const MAX_FILES = 5;
const PENDING_TTL = 24 * 60 * 60 * 1000;
const STEP_LABELS = ['Your order', 'Your details'];
const money = (value) => `Rs ${Number(value || 0).toLocaleString('en-PK')}`;
const baseForm = { customerName: '', customerPhone: '', customerEmail: '', city: '', address: '', notes: '', deliveryType: 'regular' };

const cardCls = 'min-w-0 space-y-4 rounded-xl border border-border bg-surface p-4 sm:p-5';
const fieldCls = (err) =>
  `h-11 w-full min-w-0 rounded-md border bg-surface px-3 text-sm text-text transition-colors placeholder:text-muted/70 focus:border-accent ${
    err ? 'border-error' : 'border-border hover:border-accent/50'
  }`;

const valuesSelected = (selection, name) => {
  const selected = selection?.[name];
  if (Array.isArray(selected)) return selected;
  return selected ? [selected] : [];
};

const quantityForValue = (counts, name, value) => {
  const quantity = counts?.[name]?.[value];
  return quantity == null || quantity === '' ? '' : String(quantity);
};

const customizationLabel = (option, attributes, picks) => {
  const base = String(option?.label || '').trim();
  const normalizedBase = base.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const matchingAttribute = attributes.find((attribute) => {
    const normalizedName = String(attribute.name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (!normalizedName) return false;
    return normalizedBase.includes(normalizedName) || normalizedName.includes(normalizedBase);
  });
  if (!matchingAttribute) return base;

  const selected = valuesSelected(picks, matchingAttribute.name);
  if (!selected.length) return base;
  if (selected.every((value) => normalizedBase.includes(String(value).toLowerCase()))) return base;
  return `${base}: ${selected.join(', ')}`;
};

const findMatchingCustomization = (option, attributes, picks) => attributes.some((attribute) => {
  if (!valuesSelected(picks, attribute.name).length) return false;
  const normalizedName = String(attribute.name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const normalizedLabel = String(option.label || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return Boolean(normalizedName) && (
    normalizedLabel.includes(normalizedName)
    || normalizedName.includes(normalizedLabel)
    || (normalizedName === 'design' && option.type === 'design')
  );
});

function initialDraft(slug, profile) {
  const saved = loadDraft();
  const draft = saved?.isCustom && saved.slug === slug ? saved : null;
  return {
    draft,
    form: fillFromProfile({ ...baseForm, ...(draft?.form || {}) }, profile || {}),
  };
}

function useReferenceFiles() {
  const [files, setFiles] = useState([]);
  const filesRef = useRef(files);
  filesRef.current = files;
  useEffect(() => () => filesRef.current.forEach((item) => URL.revokeObjectURL(item.url)), []);

  const add = (input) => {
    const next = Array.from(input || []);
    const invalidType = next.some((file) => !IMAGE_TYPES.has(file.type));
    const tooLarge = next.some((file) => file.size > MAX_FILE_SIZE);
    if (invalidType) return { error: 'Reference images must be JPG, PNG, or WebP files.' };
    if (tooLarge) return { error: 'Each reference image must be 5 MB or smaller.' };
    if (files.length + next.length > MAX_FILES) return { error: `Choose no more than ${MAX_FILES} reference images.` };
    setFiles((current) => [...current, ...next.map((file) => ({ file, url: URL.createObjectURL(file) }))]);
    return { error: '' };
  };
  const remove = (item) => {
    URL.revokeObjectURL(item.url);
    setFiles((current) => current.filter((entry) => entry !== item));
  };
  const clear = () => {
    filesRef.current.forEach((item) => URL.revokeObjectURL(item.url));
    setFiles([]);
  };
  // files read back from IndexedDB after the Google redirect
  const restore = (list) => {
    filesRef.current.forEach((item) => URL.revokeObjectURL(item.url));
    setFiles(Array.from(list || []).slice(0, MAX_FILES).map((file) => ({ file, url: URL.createObjectURL(file) })));
  };
  return { files, add, remove, clear, restore };
}

export default function CustomizeCheckout() {
  const { slug } = useParams();
  const dispatch = useDispatch();
  const location = useLocation();
  const navigate = useNavigate();
  const profile = useSelector((state) => state.auth.profile);
  const product = useSelector(selectProductDetail);
  const productStatus = useSelector(selectProductDetailStatus);
  const sales = useSelector(selectSalesList);
  const placeStatus = useSelector(selectPlaceOrderStatus);
  const placeError = useSelector(selectPlaceOrderError);
  const order = useSelector(selectLastPlacedOrder);
  const saved = useMemo(() => initialDraft(slug, profile), [slug]); // eslint-disable-line react-hooks/exhaustive-deps
  const draftKey = `custom-order:${slug}`;

  const [form, setForm] = useState(saved.form);
  const [selectedIds, setSelectedIds] = useState(saved.draft?.selectedIds || []);
  const [quantity, setQuantity] = useState(saved.draft?.quantity || 1);
  const [entries, setEntries] = useState(saved.draft?.entries || {}); // option id -> size, amount, or customer text
  const [picks, setPicks] = useState(() => ({
    ...(saved.draft?.picks || {}),
    ...(location.state?.initialPicks || {}),
  })); // attribute name -> selected values
  const [attributeCounts, setAttributeCounts] = useState(saved.draft?.attributeCounts || {});
  const [step, setStep] = useState(saved.draft?.step ?? (location.state?.reopenCustomizeCheckout ? 1 : 0));
  const [moving, setMoving] = useState(false);
  const [errors, setErrors] = useState({});
  const [fileError, setFileError] = useState('');
  const [submitError, setSubmitError] = useState(location.state?.checkoutError || '');
  const [existingAccount, setExistingAccount] = useState(false);
  const [deliveryCharge, setDeliveryCharge] = useState(0);
  const [deliveryError, setDeliveryError] = useState('');
  const [deliveryLoading, setDeliveryLoading] = useState(false);
  const [restored, setRestored] = useState(false);
  const [created, setCreated] = useState(null);
  const [needsFiles] = useState(Boolean(saved.draft?.needsReferenceFiles || saved.draft?.hasReferenceFiles || location.state?.needsReferenceFiles));
  const fileInput = useRef(null);
  const trackRef = useRef(null);
  const moveTimer = useRef(null);
  const referenceFiles = useReferenceFiles();

  const panes = 2;
  const idx = Math.min(step, panes - 1);

  useEffect(() => {
    dispatch(fetchProductBySlug(slug));
    return () => dispatch(clearProductDetail());
  }, [dispatch, slug]);

  useEffect(() => () => dispatch(clearLastPlacedOrder()), [dispatch]);
  useEffect(() => () => window.clearTimeout(moveTimer.current), []);

  /* saved account data: profile first, then the last order for anything still empty. Username is never editable. */
  useEffect(() => {
    if (profile) setForm((current) => fillFromProfile(current, profile));
  }, [profile]);

  useEffect(() => {
    if (!profile) return undefined;
    let active = true;
    dispatch(fetchMyOrders({ limit: 1, offset: 0 })).then((result) => {
      if (!active || !fetchMyOrders.fulfilled.match(result)) return;
      const latest = result.payload?.rows?.[0];
      if (!latest) return;
      setForm((current) => ({
        ...current,
        customerName: current.customerName || latest.customerName || '',
        customerPhone: current.customerPhone || latest.customerPhone || '',
        customerEmail: current.customerEmail || latest.customerEmail || '',
        city: current.city || latest.city || '',
        address: current.address || latest.address || '',
      }));
    });
    return () => { active = false; };
  }, [dispatch, profile]);

  /* come back from the Google redirect: restore the picks and the reference images */
  useEffect(() => {
    let active = true;
    loadPending(draftKey)
      .then((pending) => {
        if (!active || !pending) return;
        if (Date.now() - (pending.savedAt || 0) > PENDING_TTL) {
          clearPending(draftKey).catch(() => {});
          return;
        }
        const state = pending.state || {};
        if (Array.isArray(state.selectedIds)) setSelectedIds(state.selectedIds);
        if (state.quantity) setQuantity(state.quantity);
        if (state.entries) setEntries(state.entries);
        if (state.picks) setPicks(state.picks);
        if (state.attributeCounts) setAttributeCounts(state.attributeCounts);
        if (state.step) setStep(state.step);
        if (pending.files?.length) referenceFiles.restore(pending.files);
      })
      .catch((error) => console.error('Could not restore the saved customization:', error))
      .finally(() => { if (active) setRestored(true); });
    return () => { active = false; };
  }, [draftKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const options = useMemo(() => parseCustomOptions(product?.customOptions), [product]);
  const attributes = useMemo(() => parseProductAttributes(product?.extraAttributes), [product]);

  useEffect(() => {
    if (!options.length || !attributes.length) return;
    setSelectedIds((current) => {
      let changed = false;
      const next = [...current];
      options.forEach((option) => {
        if (!findMatchingCustomization(option, attributes, picks)) return;
        if (!next.includes(option.id)) {
          next.push(option.id);
          changed = true;
        }
      });
      return changed ? next : current;
    });
  }, [options, attributes, picks]);

  // a detail with a single value needs no choice
  useEffect(() => {
    if (!attributes.length) return;
    setPicks((current) => {
      let changed = false;
      const next = { ...current };
      attributes.forEach((attr) => {
        const selected = valuesSelected(next, attr.name);
        if (selected.length === 0 && (attr.standardSize || attr.values.length === 1)) {
          next[attr.name] = [attr.standardSize?.label || attr.values[0]];
          changed = true;
        } else if (typeof next[attr.name] === 'string') {
          next[attr.name] = selected;
          changed = true;
        }
      });
      return changed ? next : current;
    });
  }, [attributes]);

  useEffect(() => {
    const defaults = {};
    attributes.forEach((attr) => {
      valuesSelected(picks, attr.name).forEach((value) => {
        if (attributeCounts[attr.name]?.[value] == null) {
          defaults[attr.name] = { ...defaults[attr.name], [value]: '1' };
        }
      });
    });
    if (Object.keys(defaults).length) {
      setAttributeCounts((current) => ({
        ...current,
        ...Object.fromEntries(Object.entries(defaults).map(([name, values]) => [
          name,
          { ...values, ...current[name] },
        ])),
      }));
    }
  }, [attributes, picks, attributeCounts]);

  /* live price */
  const primaryAttribute = attributes.find((attr) => /^size$/i.test(attr.name)) || attributes[0];
  const sizeAttribute = attributes.find((attr) => /^size$/i.test(attr.name) && attr.standardSize);
  const selectedSize = sizeAttribute ? valuesSelected(picks, sizeAttribute.name)[0] : '';
  const sizeDifference = sizeAttribute ? getSizePriceDifference(sizeAttribute, selectedSize) : 0;
  const sizeDimensions = sizeAttribute ? describeSize(sizeAttribute, selectedSize) : '';
  const attributeQuantity = primaryAttribute
    ? valuesSelected(picks, primaryAttribute.name).reduce(
      (sum, value) => sum + (Number(attributeCounts[primaryAttribute.name]?.[value]) || 0),
      0,
    )
    : 0;
  const qty = attributes.length ? attributeQuantity : Number(quantity) || 0;
  const unitPricing = product ? getEffectivePricing(product, sales) : null;
  const basePrice = Number(unitPricing?.price) || 0;
  const originalPrice = Math.max(Number(unitPricing?.originalPrice) || 0, basePrice);
  const extras = useMemo(
    () => priceCustomSelection({ options, selectedIds, entries, quantity: qty }),
    [options, selectedIds, entries, qty],
  );
  const baseTotal = basePrice * qty;
  const saving = Math.max(0, (originalPrice - basePrice) * qty);
  const subtotal = baseTotal + sizeDifference * qty + extras.total;
  const total = subtotal + deliveryCharge;

  useEffect(() => {
    if (!product || qty < 1 || form.deliveryType === 'pickup') {
      setDeliveryCharge(0);
      setDeliveryError('');
      setDeliveryLoading(false);
      return undefined;
    }
    let active = true;
    setDeliveryLoading(true);
    setDeliveryError('');
    getDeliveryChargesForLines([{ product, quantity: qty }], subtotal)
      .then((charge) => {
        if (!active) return;
        if (charge === false || !Number.isFinite(Number(charge))) {
          setDeliveryError('Could not calculate delivery charges. Please try again.');
          return;
        }
        setDeliveryCharge(Number(charge) || 0);
      })
      .catch(() => {
        if (active) setDeliveryError('Could not calculate delivery charges. Please try again.');
      })
      .finally(() => {
        if (active) setDeliveryLoading(false);
      });
    return () => { active = false; };
  }, [product, qty, subtotal, form.deliveryType]);

  const clearError = (key) => setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current));
  const setField = (key) => (event) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
    clearError(key);
  };
  const toggleOption = (id) => {
    setSelectedIds((current) => (current.includes(id) ? current.filter((value) => value !== id) : [...current, id]));
    clearError('selectedIds');
  };
  const setEntry = (id, key, value) => {
    const nextValue = key === 'text' ? value : normalizeNumberInput(value);
    setEntries((current) => ({ ...current, [id]: { ...current[id], [key]: nextValue } }));
    clearError(`entry:${id}`);
  };
  const togglePick = (name, value) => {
    const attribute = attributes.find((item) => item.name === name);
    setPicks((current) => {
      const selected = valuesSelected(current, name);
      if (attribute?.standardSize) return { ...current, [name]: selected[0] === value ? selected : [value] };
      const next = selected.includes(value)
        ? selected.filter((item) => item !== value)
        : [...selected, value];
      return { ...current, [name]: next };
    });
    setAttributeCounts((current) => ({
      ...current,
      [name]: {
        ...current[name],
        ...(valuesSelected(picks, name).includes(value)
          ? {}
          : { [value]: attribute?.standardSize
            ? String(valuesSelected(picks, name).reduce((sum, selected) => sum + (Number(current[name]?.[selected]) || 1), 0) || 1)
            : current[name]?.[value] || '1' }),
      },
    }));
    clearError(`attr:${name}`);
  };
  const changeAttributeCount = (name, value, delta) => {
    const currentCount = Number(attributeCounts[name]?.[value]) || 1;
    const total = valuesSelected(picks, name).reduce(
      (sum, selected) => sum + (Number(attributeCounts[name]?.[selected]) || 0),
      0,
    );
    if (delta > 0 && total >= 50) return;
    const count = Math.max(1, Math.min(50, currentCount + delta));
    setAttributeCounts((current) => ({ ...current, [name]: { ...current[name], [value]: String(count) } }));
    clearError(`attr:${name}`);
  };
  const changeQuantity = (value) => {
    setQuantity(value);
    clearError('quantity');
  };

  /* steps */
  const goTo = (next) => {
    setStep(next);
    setMoving(true);
    window.clearTimeout(moveTimer.current);
    moveTimer.current = window.setTimeout(() => setMoving(false), 360);
    requestAnimationFrame(() => trackRef.current?.parentElement?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  // after the red state has rendered, bring the first problem to the middle of the screen
  const revealError = (pane, firstKey) => {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const root = trackRef.current?.querySelector(`[data-pane="${pane}"]`);
      const target = root?.querySelector('[data-field-error]')
        || root?.querySelector('[aria-invalid="true"]')
        || (firstKey ? root?.querySelector(`[name="${firstKey}"]`) : null);
      if (!target) return;
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const control = target.matches('input, textarea, select, button') ? target : target.querySelector('input, textarea, select, button');
      try {
        (control || target).focus({ preventScroll: true });
      } catch {
        // focus is a nicety only
      }
    }));
  };

  const checkDetails = () => validateDetails(form, { needEmail: !profile });
  const checkOrder = () => {
    const found = {};
    attributes.forEach((attr) => {
      const selected = valuesSelected(picks, attr.name);
      if (!selected.length) {
        found[`attr:${attr.name}`] = `Choose at least one ${attr.name.toLowerCase()}.`;
        return;
      }
      if (attr.standardSize && selected.length !== 1) {
        found[`attr:${attr.name}`] = 'Choose one size.';
        return;
      }
      const counts = selected.map((value) => Number(attributeCounts[attr.name]?.[value]));
      if (counts.some((count) => !Number.isInteger(count) || count < 1 || count > 50)) {
        found[`attr:${attr.name}`] = `Enter a quantity from 1 to 50 for every selected ${attr.name.toLowerCase()}.`;
      }
      if (counts.reduce((sum, count) => sum + (Number.isFinite(count) ? count : 0), 0) !== qty) {
        found[`attr:${attr.name}`] = `The ${attr.name.toLowerCase()} quantities must add up to ${qty}.`;
      }
    });
    if (options.length && !selectedIds.length) found.selectedIds = 'Choose at least one customization.';
    const requiresReference = options.some((option) => selectedIds.includes(option.id) && option.type === 'design');
    if (requiresReference && !referenceFiles.files.length) {
      found.referenceFiles = 'Upload at least one reference image for your selected custom design.';
    }
    extras.missing.forEach((id) => {
      const option = options.find((item) => item.id === id);
      found[`entry:${id}`] = option?.type === 'text'
        ? `Enter the text to customize (up to ${MAX_CUSTOM_TEXT_LENGTH} characters).`
        : isAreaUnit(option?.unit) ? 'Enter the width and the height.' : 'Enter the amount.';
    });
    if (!attributes.length) {
      const count = Number(quantity);
      if (!Number.isInteger(count) || count < 1 || count > 50) found.quantity = 'Choose a quantity between 1 and 50.';
    } else if (!Number.isInteger(qty) || qty < 1 || qty > 50) {
      found[`attr:${primaryAttribute?.name || attributes[0].name}`] = 'The total quantity must be between 1 and 50.';
    }
    if (!(basePrice > 0)) found.price = 'This product needs a standard price greater than Rs 0 before it can be ordered.';
    return found;
  };

  const addReferenceFiles = (input) => {
    const result = referenceFiles.add(input);
    setFileError(result.error);
    if (!result.error && input?.length) clearError('referenceFiles');
  };

  // sent inside `form` (the order thunks forward it untouched); customOrder.js re-prices everything from the product
  const customEntries = Object.fromEntries(
    extras.lines.filter((line) => line.type === 'perUnit' || line.type === 'text').map((line) => [line.id, line.entry || {}]),
  );
  const customAttributes = Object.fromEntries(attributes.map((attr) => [
    attr.name,
    valuesSelected(picks, attr.name).map((value) => ({
      value,
      quantity: Number(attributeCounts[attr.name]?.[value]) || 0,
    })),
  ]));

  const place = async (guestPassword) => {
    const payload = {
      product,
      quantity: qty,
      selectedIds,
      form: { ...form, deliveryCharges: deliveryCharge, customEntries, customAttributes },
      files: referenceFiles.files.map((item) => item.file),
    };
    const result = profile
      ? await dispatch(placeCustomOrder({ ...payload, toast: true }))
      : await dispatch(placeGuestCustomOrder({ ...payload, password: guestPassword }));
    const placed = placeCustomOrder.fulfilled.match(result) || placeGuestCustomOrder.fulfilled.match(result);
    if (placed) {
      clearDraft();
      clearPending(draftKey).catch(() => {});
      referenceFiles.clear();
      setForm({ ...baseForm, deliveryType: 'regular' });
      setSelectedIds([]);
      setEntries({});
      setPicks({});
      setAttributeCounts({});
      setQuantity(1);
      setStep(0);
      if (placeGuestCustomOrder.fulfilled.match(result) && result.meta?.accountCreated) {
        setCreated({ email: form.customerEmail.trim().toLowerCase(), password: guestPassword });
      }
    } else {
      const message = String(result.payload || result.error?.message || 'Could not place your customization request.');
      if (placeGuestCustomOrder.rejected.match(result) && result.meta?.accountCreated) {
        setCreated({ email: form.customerEmail.trim().toLowerCase(), password: guestPassword });
      }
      const alreadyExists = /wrong email or password/i.test(message);
      setExistingAccount(alreadyExists);
      setSubmitError(alreadyExists
        ? 'This email already has an account. Sign in to that account or continue with Google.'
        : message);
    }
  };

  const handlePrimary = async (event) => {
    event.preventDefault();
    setSubmitError('');
    setExistingAccount(false);

    if (idx === 0) {
      const found = checkOrder();
      setErrors(found);
      if (Object.keys(found).length) {
        revealError(0, Object.keys(found)[0]);
        return;
      }
      goTo(1);
      return;
    }

    if (idx === 1) {
      const details = checkDetails();
      if (Object.keys(details).length) {
        setErrors(details);
        revealError(1, Object.keys(details)[0]);
        return;
      }
      const found = checkOrder();
      setErrors(found);
      if (Object.keys(found).length) {
        goTo(0);
        revealError(0, Object.keys(found)[0]);
        return;
      }
      if (deliveryError || deliveryLoading) {
        if (deliveryError) setSubmitError(deliveryError);
        return;
      }
      if (profile) await place();
      else await place(generatePassword());
    }
  };

  const continueGoogle = async () => {
    setSubmitError('');
    const ok = saveDraft({
      isCustom: true,
      productId: product.$id,
      slug: product.slug,
      selectedIds,
      quantity: qty,
      entries,
      picks,
      attributeCounts,
      step: 1,
      form: { ...form, deliveryCharges: deliveryCharge, customEntries, customAttributes },
      hasReferenceFiles: referenceFiles.files.length > 0,
      returnPath: location.pathname,
    });
    if (!ok) {
      setSubmitError('Could not save your checkout details. Please try Google again or continue with the form.');
      return;
    }
    try {
      // wait for the files to be stored BEFORE the page leaves for Google
      await savePending(draftKey, {
        files: referenceFiles.files.map((item) => item.file),
        state: { selectedIds, quantity: qty, entries, picks, attributeCounts, step: 1 },
      });
    } catch (error) {
      console.error('Could not keep the reference images for sign-in:', error);
    }
    dispatch(continueWithGoogle());
  };

  const signInWithExistingAccount = async () => {
    const hasFiles = referenceFiles.files.length > 0;
    const ok = saveDraft({
      isCustom: true,
      productId: product.$id,
      slug: product.slug,
      selectedIds,
      quantity: qty,
      entries,
      picks,
      attributeCounts,
      step: 1,
      form: { ...form, deliveryCharges: deliveryCharge, customEntries, customAttributes },
      hasReferenceFiles: hasFiles,
      returnPath: location.pathname,
    });
    if (!ok) {
      setSubmitError('Could not save your checkout details. Please try signing in again.');
      return;
    }
    try {
      await savePending(draftKey, {
        files: referenceFiles.files.map((item) => item.file),
        state: { selectedIds, quantity: qty, entries, picks, attributeCounts, step: 1 },
      });
    } catch (error) {
      console.error('Could not keep the customization for sign-in:', error);
      if (hasFiles) {
        setSubmitError('Could not save your reference images for sign-in. Please use Google or place the request here.');
        return;
      }
    }
    navigate(PATHS.signin, {
      state: { from: { pathname: location.pathname, search: location.search } },
    });
  };

  if (productStatus === 'failed') return <NotFound message="This product is not available for customization." />;
  if (productStatus === 'succeeded' && product && (product.slug !== slug || product.isCustom !== true)) {
    return <NotFound message="This product is not available for customization." />;
  }
  if (placeStatus === 'succeeded' && order?.isCustom) {
    return (
      <div className="space-y-5">
        <PageHeader title="Request sent" subtitle={`Order ${order.orderNumber}`} />
        <section className="rounded-2xl border border-border bg-surface p-6 text-center sm:p-10">
          <OrderSuccessArt className="mx-auto w-full max-w-xs" decorative />
          <h2 className="mt-4 font-display text-2xl font-bold text-text">We will contact you soon to confirm</h2>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            {profile?.username && <Link className="btn btn-primary" to={PATHS.user.orders(profile.username)}>View my orders</Link>}
            <Link className="btn btn-ghost" to={PATHS.products}>Continue shopping</Link>
          </div>
        </section>
        <PasswordNotice
          open={Boolean(created)}
          email={created?.email}
          password={created?.password || ''}
          orderPlaced
          onDone={() => setCreated(null)}
        />
      </div>
    );
  }
  if (!product || product.slug !== slug) return <p className="py-12 text-center text-sm text-muted" role="status">Loading product…</p>;

  const productImage = product.imageIds?.[0] ? productService.getImageUrl(product.imageIds[0]) : '';
  const sampleImages = [...new Set([...(product.imageIds || []), ...(product.customFileId ? [product.customFileId] : [])])]
    .map((id) => productService.getImageUrl(id));
  const busy = placeStatus === 'loading';
  const blocked = busy || (idx === 1 && deliveryLoading);
  const showFilesWarning = needsFiles && restored && referenceFiles.files.length === 0;

  const primaryLabel = idx === 0
    ? 'Edit your address'
    : profile
      ? (busy ? 'Sending request…' : `Send request · ${money(total)}`)
      : (busy ? 'Please wait…' : `Create account & send request · ${money(total)}`);

  // pane wrapper: the inactive panes collapse once the slide has finished so the page is only as tall as the active step
  const paneProps = (n) => {
    const active = idx === n;
    const hidden = !active && !moving;
    return {
      'data-pane': n,
      'aria-hidden': !active,
      style: { width: `${100 / panes}%` },
      className: `min-w-0 shrink-0 px-0.5 ${hidden ? 'invisible h-0 overflow-hidden' : ''}`,
    };
  };

  const stepper = (
    <ol className="flex items-center gap-2 text-xs font-medium" aria-label="Steps">
      {STEP_LABELS.slice(0, panes).map((label, n) => {
        const done = n < idx;
        const current = n === idx;
        return (
          <li key={label} className="flex min-w-0 flex-1 items-center gap-2">
            <button
              type="button"
              disabled={!done || busy}
              onClick={() => goTo(n)}
              className="flex min-w-0 items-center gap-2 disabled:cursor-default"
              aria-current={current ? 'step' : undefined}
            >
              <span className={`grid size-6 shrink-0 place-items-center rounded-full text-[11px] ${done || current ? 'bg-accent text-on-accent' : 'bg-surface-alt text-muted'}`}>
                {done ? <Check size={13} aria-hidden="true" /> : n + 1}
              </span>
              <span className={`truncate ${current ? 'text-text' : 'text-muted'}`}>{label}</span>
            </button>
            {n < panes - 1 && <span aria-hidden="true" className={`h-px flex-1 ${done ? 'bg-accent' : 'bg-border'}`} />}
          </li>
        );
      })}
    </ol>
  );

  return (
    <div className="mx-auto min-w-0 max-w-3xl space-y-4 pb-28 sm:pb-0">
      <PageHeader
        art={productImage ? <img src={productImage} alt={product.name} className="aspect-square rounded-xl object-cover" /> : null}
        title="Customize your order"
      />
      {showFilesWarning && (
        <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-text">
          Please select your reference images again.
        </p>
      )}
      {stepper}

      <form onSubmit={handlePrimary} noValidate className="min-w-0">
        <div className="-mx-0.5 overflow-hidden">
          <div
            ref={trackRef}
            className="flex items-start transition-transform duration-300 ease-out motion-reduce:transition-none"
            style={{ width: `${panes * 100}%`, transform: `translateX(${idx === 0 ? '-50%' : '0'})` }}
          >
            {/* ---------- 2. account and delivery details ---------- */}
            <div {...paneProps(1)}>
              <section className={cardCls} aria-labelledby="custom-customer-heading">
                <h2 id="custom-customer-heading" className="text-lg font-semibold text-text">Your account and delivery details</h2>
                {!profile && (
                  <>
                    <GoogleButton onClick={continueGoogle} disabled={busy} />
                    <OrDivider />
                  </>
                )}
                {profile?.username && (
                  <div className="min-w-0">
                    <span className="mb-1.5 block text-sm font-medium text-text">Username</span>
                    <div className="flex h-11 min-w-0 items-center rounded-md border border-border bg-surface-alt px-3 text-sm text-muted" aria-readonly="true">
                      <span className="truncate">@{profile.username}</span>
                    </div>
                  </div>
                )}
                <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
                  <TextInput name="customerName" label="Name" required autoComplete="name" value={form.customerName} onChange={setField('customerName')} error={errors.customerName} maxLength={128} />
                  <TextInput name="customerPhone" label="Phone" required type="tel" autoComplete="tel" value={form.customerPhone} onChange={setField('customerPhone')} error={errors.customerPhone} maxLength={20} />
                  <TextInput name="customerEmail" label="Email" required={!profile} type="email" autoComplete="email" value={form.customerEmail} onChange={setField('customerEmail')} error={errors.customerEmail} maxLength={320} />
                  <TextInput name="city" label="City" required autoComplete="address-level2" value={form.city} onChange={setField('city')} error={errors.city} maxLength={100} />
                  <TextInput name="address" className="sm:col-span-2" label="Address" required as="textarea" rows={2} inputClassName="resize-none" autoComplete="street-address" value={form.address} onChange={setField('address')} error={errors.address} maxLength={500} />
                </div>
              </section>
            </div>

            {/* ---------- 1. product and customization ---------- */}
            <div {...paneProps(0)}>
              <div className="min-w-0 space-y-4">
                <section className="min-w-0 overflow-hidden rounded-xl border border-border bg-surface" aria-labelledby="custom-product-summary">
                  <div className="flex min-w-0 items-center gap-4 p-4 sm:p-5">
                    <div className="min-w-0 flex-1">
                      <h2 id="custom-product-summary" className="truncate text-lg font-semibold text-text">{product.name}</h2>
                      <p className="text-sm text-muted">Standard size: {money(basePrice)} each</p>
                    </div>
                    <p className="shrink-0 text-lg font-semibold tabular-nums text-text" aria-live="polite">{money(subtotal)}</p>
                  </div>
                  {(product.customDetails || sampleImages.length > 1) && (
                    <div className="space-y-3 border-t border-border p-4 sm:p-5">
                      {product.customDetails && <p className="whitespace-pre-line text-sm text-muted">{product.customDetails}</p>}
                      {sampleImages.length > 1 && (
                        <div className="flex flex-wrap gap-2" aria-label="Product sample images">
                          {sampleImages.map((url, index) => (
                            <a key={`${url}-${index}`} href={url} target="_blank" rel="noreferrer">
                              <img src={url} alt={`${product.name} sample ${index + 1}`} className="size-16 rounded-md border border-border object-cover" />
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {attributes.length > 0 && (
                  <section className={cardCls} aria-labelledby="custom-attributes-heading">
                    <h2 id="custom-attributes-heading" className="text-lg font-semibold text-text">Choose your options</h2>
                    {attributes.map((attr) => {
                      const error = errors[`attr:${attr.name}`];
                      const totalSelected = valuesSelected(picks, attr.name).reduce(
                        (sum, selected) => sum + (Number(attributeCounts[attr.name]?.[selected]) || 0),
                        0,
                      );
                      return (
                        <div key={attr.name} data-field-error={error ? '' : undefined} tabIndex={error ? -1 : undefined} className={`min-w-0 rounded-lg ${error ? 'border border-error/60 bg-error/5 p-2' : ''}`}>
                          <p className={`mb-2 text-sm font-medium ${error ? 'text-error' : 'text-text'}`}>{attr.name}</p>
                          <div
                            className="flex min-w-0 flex-wrap gap-2"
                            aria-label={attr.name}
                            role={attr.standardSize ? 'radiogroup' : undefined}
                          >
                            {attr.values.map((value) => {
                              const on = valuesSelected(picks, attr.name).includes(value);
                              return (
                                <div key={value} className="flex min-w-0 items-center gap-2">
                                  <button
                                    type="button"
                                    role={attr.standardSize ? 'radio' : 'checkbox'}
                                    aria-checked={on}
                                    aria-label={`${value}${isColorAttribute(attr.name) ? '' : ` ${attr.name}`}${attr.standardSize && describeSize(attr, value) ? `, ${describeSize(attr, value)}` : ''}`}
                                    onClick={() => togglePick(attr.name, value)}
                                    disabled={!on && !attr.standardSize && totalSelected >= 50}
                                    title={value}
                                    className={`inline-flex min-h-10 max-w-full items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                                      on ? 'border-accent bg-accent-soft text-accent' : 'border-border bg-bg text-text hover:border-accent/60'
                                    }`}
                                  >
                                    {isColorAttribute(attr.name) ? (
                                      <span aria-hidden="true" className="size-5 shrink-0 rounded-sm border border-black/20" style={{ backgroundColor: isCssColor(value) ? value : '#9ca3af' }} />
                                    ) : (
                                      <span className="min-w-0 text-left">
                                        <span className="block truncate">{value}</span>
                                        {attr.standardSize && (
                                          <span className="block text-[11px] font-normal text-muted">
                                            {describeSize(attr, value)}
                                            {getSizePriceDifference(attr, value) > 0
                                              ? ` · +${money(getSizePriceDifference(attr, value))}`
                                              : ' · Standard price'}
                                          </span>
                                        )}
                                      </span>
                                    )}
                                    {on && <Check size={14} aria-hidden="true" />}
                                  </button>
                                  {on && (
                                    <div className="flex h-10 shrink-0 items-center gap-1 rounded-md border border-border bg-surface px-1">
                                      <button
                                        type="button"
                                        aria-label={`Decrease quantity of ${value} ${attr.name}`}
                                        disabled={Number(quantityForValue(attributeCounts, attr.name, value)) <= 1}
                                        onClick={() => changeAttributeCount(attr.name, value, -1)}
                                        className="grid size-8 place-items-center rounded text-text transition hover:bg-surface-alt disabled:cursor-not-allowed disabled:opacity-40"
                                      >
                                        <Minus size={14} aria-hidden="true" />
                                      </button>
                                      <output aria-live="polite" className="min-w-6 text-center text-sm font-semibold tabular-nums text-text">
                                        {quantityForValue(attributeCounts, attr.name, value) || '1'}
                                      </output>
                                      <button
                                        type="button"
                                        aria-label={`Increase quantity of ${value} ${attr.name}`}
                                        disabled={Number(quantityForValue(attributeCounts, attr.name, value)) >= 50 || totalSelected >= 50}
                                        onClick={() => changeAttributeCount(attr.name, value, 1)}
                                        className="grid size-8 place-items-center rounded text-text transition hover:bg-surface-alt disabled:cursor-not-allowed disabled:opacity-40"
                                      >
                                        <Plus size={14} aria-hidden="true" />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                          {valuesSelected(picks, attr.name).length > 0 && attr.values.length > 1 && <span className="mt-2 block text-xs text-muted">{attr.standardSize ? 'Choose a different size to replace the current one.' : 'Enter the quantity for each selected option.'}</span>}
                          {error && <p role="alert" className="mt-1.5 text-xs font-medium text-error">{error}</p>}
                        </div>
                      );
                    })}
                  </section>
                )}

                {options.length > 0 && (
                  <section className={cardCls} aria-labelledby="custom-options-heading">
                    <h2 id="custom-options-heading" className="text-lg font-semibold text-text">Choose customizations</h2>
                    <div
                      data-field-error={errors.selectedIds ? '' : undefined}
                      tabIndex={errors.selectedIds ? -1 : undefined}
                      className={`min-w-0 space-y-2 rounded-lg ${errors.selectedIds ? 'border border-error/60 bg-error/5 p-2' : ''}`}
                    >
                      {options.map((option) => {
                        const checked = selectedIds.includes(option.id);
                        const perUnit = option.type === 'perUnit';
                        const area = perUnit && isAreaUnit(option.unit);
                        const entry = entries[option.id] || {};
                        const line = extras.lines.find((item) => item.id === option.id);
                        const entryError = errors[`entry:${option.id}`];
                        const matchingAttributes = attributes.filter((attribute) =>
                          findMatchingCustomization(option, [attribute], picks)
                        );
                        return (
                          <div key={option.id} className={`min-w-0 rounded-lg border bg-bg ${checked ? 'border-accent' : 'border-border'}`}>
                            <label className="flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2">
                              <input type="checkbox" checked={checked} onChange={() => toggleOption(option.id)} className="size-4 shrink-0 accent-accent" />
                              <span className="min-w-0 flex-1 text-sm font-medium text-text">{customizationLabel(option, attributes, picks)}</span>
                              <span className="shrink-0 text-sm tabular-nums text-muted">
                                {perUnit ? `${money(option.price)} / ${option.unit}` : `+ ${money(option.price)}`}
                              </span>
                            </label>
                            {checked && matchingAttributes.length > 0 && (
                              <div className="space-y-2 border-t border-border px-3 py-2.5">
                                {matchingAttributes.map((attribute) => (
                                  <div key={attribute.name} className="min-w-0">
                                    <span className="mb-1.5 block text-xs font-medium text-muted">Customize {attribute.name.toLowerCase()}</span>
                                    <div className="flex flex-wrap gap-2">
                                      {valuesSelected(picks, attribute.name).map((value) => (
                                        <div key={value} className="flex min-w-0 items-center gap-2 rounded-lg border border-border bg-surface px-2">
                                          <span className="min-w-0 truncate text-sm font-medium text-text">{value}</span>
                                          <div className="flex h-10 shrink-0 items-center">
                                            <button
                                              type="button"
                                              aria-label={`Decrease count for ${value} ${attribute.name}`}
                                              disabled={Number(quantityForValue(attributeCounts, attribute.name, value)) <= 1}
                                              onClick={() => changeAttributeCount(attribute.name, value, -1)}
                                              className="grid size-8 place-items-center rounded text-text transition hover:bg-surface-alt disabled:cursor-not-allowed disabled:opacity-40"
                                            >
                                              <Minus size={14} aria-hidden="true" />
                                            </button>
                                            <output aria-live="polite" className="min-w-7 text-center text-sm font-semibold tabular-nums text-text">
                                              {quantityForValue(attributeCounts, attribute.name, value) || '1'}
                                            </output>
                                            <button
                                              type="button"
                                              aria-label={`Increase count for ${value} ${attribute.name}`}
                                              disabled={qty >= 50}
                                              onClick={() => changeAttributeCount(attribute.name, value, 1)}
                                              className="grid size-8 place-items-center rounded text-text transition hover:bg-surface-alt disabled:cursor-not-allowed disabled:opacity-40"
                                            >
                                              <Plus size={14} aria-hidden="true" />
                                            </button>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                            {checked && option.type === 'design' && (
                              <p className="border-t border-border px-3 py-2 text-xs font-medium text-accent">A reference image is required to continue.</p>
                            )}
                            {checked && option.type === 'text' && (
                              <div data-field-error={entryError ? '' : undefined} tabIndex={entryError ? -1 : undefined} className="min-w-0 space-y-1.5 border-t border-border px-3 pb-3 pt-2.5">
                                <label className="block min-w-0">
                                  <span className="mb-1 block text-xs font-medium text-muted">Text to customize</span>
                                  <input
                                    type="text"
                                    maxLength={MAX_CUSTOM_TEXT_LENGTH}
                                    value={entry.text ?? ''}
                                    onChange={(event) => setEntry(option.id, 'text', event.target.value)}
                                    aria-invalid={Boolean(entryError) || undefined}
                                    className={fieldCls(entryError)}
                                  />
                                </label>
                                {entryError && <p role="alert" className="text-xs font-medium text-error">{entryError}</p>}
                              </div>
                            )}
                            {checked && perUnit && (
                              <div data-field-error={entryError ? '' : undefined} tabIndex={entryError ? -1 : undefined} className="min-w-0 space-y-2 border-t border-border px-3 pb-3 pt-2.5">
                                {area ? (
                                  <div className="grid grid-cols-2 gap-2">
                                    {[['a', 'Width'], ['b', 'Height']].map(([key, name]) => (
                                      <label key={key} className="block min-w-0">
                                        <span className="mb-1 block text-xs font-medium text-muted">{name} ({lengthUnitOf(option.unit)})</span>
                                        <input
                                          type="number"
                                          min="0.01"
                                          step="any"
                                          inputMode="decimal"
                                          max="100000"
                                          value={entry[key] ?? ''}
                                          onChange={(e) => setEntry(option.id, key, e.target.value)}
                                          aria-invalid={Boolean(entryError) || undefined}
                                          placeholder="0"
                                          className={fieldCls(entryError)}
                                        />
                                      </label>
                                    ))}
                                  </div>
                                ) : (
                                  <label className="block min-w-0">
                                    <span className="mb-1 block text-xs font-medium text-muted">Amount ({option.unit})</span>
                                    <input
                                      type="number"
                                      min="0.01"
                                      step="any"
                                      inputMode="decimal"
                                      max="100000"
                                      value={entry.a ?? ''}
                                      onChange={(e) => setEntry(option.id, 'a', e.target.value)}
                                      aria-invalid={Boolean(entryError) || undefined}
                                      placeholder="0"
                                      className={fieldCls(entryError)}
                                    />
                                  </label>
                                )}
                                <p className="text-xs tabular-nums text-muted" aria-live="polite">
                                  {line?.measure
                                    ? `${line.measure} ${option.unit}${line.standardMeasure ? ` (${line.chargeableMeasure} charged above ${line.standardMeasure} included)` : ''} × ${money(option.price)} = ${money(line.each)} each`
                                    : `${money(option.price)} per ${option.unit}`}
                                </p>
                                {entryError && <p role="alert" className="text-xs font-medium text-error">{entryError}</p>}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    {errors.selectedIds && <p role="alert" className="text-sm font-medium text-error">{errors.selectedIds}</p>}
                  </section>
                )}

                <section className={cardCls} aria-labelledby="custom-details-heading">
                  <h2 id="custom-details-heading" className="text-lg font-semibold text-text">Your request</h2>
                  {!attributes.length && (
                    <div data-field-error={errors.quantity ? '' : undefined} tabIndex={errors.quantity ? -1 : undefined} className="min-w-0">
                      <span className={`mb-1.5 block text-sm font-medium ${errors.quantity ? 'text-error' : 'text-text'}`}>Quantity</span>
                      <div className="flex min-w-0 items-center gap-2">
                        <button type="button" aria-label="Decrease quantity" disabled={qty <= 1} onClick={() => changeQuantity(String(Math.max(1, qty - 1)))} className="grid size-11 shrink-0 place-items-center rounded-md border border-border text-text disabled:opacity-40">
                          <Minus size={16} aria-hidden="true" />
                        </button>
                        <input
                          name="quantity"
                          type="number"
                          min="1"
                          max="50"
                          step="1"
                          inputMode="numeric"
                          value={quantity}
                          onChange={(e) => changeQuantity(e.target.value)}
                          aria-label="Quantity"
                          aria-invalid={Boolean(errors.quantity) || undefined}
                          className={`${fieldCls(errors.quantity)} text-center`}
                        />
                        <button type="button" aria-label="Increase quantity" disabled={qty >= 50} onClick={() => changeQuantity(String(Math.min(50, qty + 1)))} className="grid size-11 shrink-0 place-items-center rounded-md border border-border text-text disabled:opacity-40">
                          <Plus size={16} aria-hidden="true" />
                        </button>
                      </div>
                      {errors.quantity && <p role="alert" className="mt-1.5 text-xs font-medium text-error">{errors.quantity}</p>}
                    </div>
                  )}
                  {attributes.length > 0 && (
                    <p className="text-sm font-medium text-text" aria-live="polite">
                      Total items: <span className="tabular-nums">{qty}</span>
                    </p>
                  )}

                  <div
                    className="min-w-0"
                    data-field-error={errors.referenceFiles ? '' : undefined}
                    tabIndex={errors.referenceFiles ? -1 : undefined}
                  >
                    <span className={`mb-2 block text-sm font-medium ${errors.referenceFiles ? 'text-error' : 'text-text'}`}>
                      Reference images {options.some((option) => selectedIds.includes(option.id) && option.type === 'design') ? '(required)' : '(optional)'}
                    </span>
                    <label
                      tabIndex={0}
                      onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); fileInput.current?.click(); } }}
                      onDragOver={(event) => event.preventDefault()}
                      onDrop={(event) => {
                        event.preventDefault();
                        addReferenceFiles(event.dataTransfer.files);
                      }}
                      className="flex min-h-24 cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-border bg-bg p-4 text-center text-sm text-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                    >
                      <span>Choose or drop up to {MAX_FILES} JPG, PNG, or WebP images · 5 MB each</span>
                      <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" onChange={(event) => {
                        addReferenceFiles(event.target.files);
                        event.target.value = '';
                      }} />
                    </label>
                    {referenceFiles.files.length > 0 && (
                      <ul className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-5">
                        {referenceFiles.files.map((item) => (
                          <li key={item.url} className="relative min-w-0">
                            <img src={item.url} alt={item.file.name} className="aspect-square w-full rounded-md border border-border object-cover" />
                            <button type="button" aria-label={`Remove ${item.file.name}`} onClick={() => referenceFiles.remove(item)} className="absolute right-1 top-1 rounded bg-bg/90 px-2 py-1 text-xs text-text">Remove</button>
                          </li>
                        ))}
                      </ul>
                    )}
                    {fileError && <p role="alert" className="mt-2 text-sm font-medium text-error">{fileError}</p>}
                    {errors.referenceFiles && <p role="alert" className="mt-2 text-sm font-medium text-error">{errors.referenceFiles}</p>}
                  </div>
                  <TextInput name="notes" label="Describe what you want" as="textarea" rows={4} maxLength={1000} showCount value={form.notes} onChange={setField('notes')} />
                </section>

                <section className={cardCls} aria-labelledby="custom-delivery-heading">
                  <h2 id="custom-delivery-heading" className="text-lg font-semibold text-text">Delivery</h2>
                  <SelectInput className="min-w-0" label="Delivery type" value={form.deliveryType} onChange={(deliveryType) => setForm((current) => ({ ...current, deliveryType }))} options={DELIVERY_OPTIONS} size="md" />
                </section>

                <section className="min-w-0 space-y-2 rounded-xl border border-border bg-surface p-4 sm:p-5" aria-labelledby="custom-price-heading" aria-live="polite">
                  <h2 id="custom-price-heading" className="text-lg font-semibold text-text">Price summary</h2>
                  <div className="flex justify-between gap-3 text-sm text-muted">
                    <span className="min-w-0">Standard price × {qty || 0}</span>
                    <span className="shrink-0 tabular-nums">{money(originalPrice * qty)}</span>
                  </div>
                  {sizeDifference > 0 && (
                    <div className="flex justify-between gap-3 text-sm text-muted">
                      <span className="min-w-0 break-words">{selectedSize}{sizeDimensions ? ` (${sizeDimensions})` : ''} size increase × {qty || 0}</span>
                      <span className="shrink-0 tabular-nums">{money(sizeDifference * qty)}</span>
                    </div>
                  )}
                  {saving > 0 && (
                    <div className="flex justify-between gap-3 text-sm text-muted">
                      <span>Discount</span>
                      <span className="tabular-nums">− {money(saving)}</span>
                    </div>
                  )}
                  {extras.lines.map((item) => (
                    <div key={item.id} className="flex justify-between gap-3 text-sm text-muted">
                      <span className="min-w-0 break-words">
                        {item.label}
                        {item.type === 'text' && item.text ? ` · “${item.text}”` : ''}
                        {item.type === 'perUnit' && item.measure ? ` (${item.measure} ${item.unit})` : ''} × {qty || 0}
                      </span>
                      <span className="shrink-0 tabular-nums">{money(item.total)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between gap-3 text-sm text-muted">
                    <span>Delivery</span>
                    <span className="tabular-nums">{deliveryLoading ? 'Calculating…' : money(deliveryCharge)}</span>
                  </div>
                  <div className="flex justify-between gap-3 border-t border-border pt-3 font-semibold text-text">
                    <span>Total</span>
                    <span className="tabular-nums">{money(total)}</span>
                  </div>
                  <p className="text-xs text-muted">Paid in advance. Final price confirmed by our team.</p>
                  {errors.price && <p role="alert" className="text-sm font-medium text-error">{errors.price}</p>}
                  {deliveryError && <p role="alert" className="text-sm font-medium text-error">{deliveryError}</p>}
                </section>
              </div>
            </div>

          </div>
        </div>

        {(placeError || submitError || deliveryError) && (
          <div className="mt-4 text-sm font-medium text-error">
            <p role="alert">{placeError || submitError || deliveryError}</p>
            {existingAccount && !profile && (
              <button
                type="button"
                onClick={signInWithExistingAccount}
                className="mt-1 underline underline-offset-2"
              >
                Sign in to your account
              </button>
            )}
          </div>
        )}

        {/* fixed to the bottom of the screen on phones */}
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-bg/95 p-3 backdrop-blur sm:static sm:z-auto sm:mt-4 sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
          <div className="flex min-w-0 gap-2">
            {idx > 0 && (
              <button
                type="button"
                onClick={() => goTo(idx - 1)}
                disabled={busy}
                aria-label="Back"
                className="grid h-12 w-12 shrink-0 place-items-center rounded-md border border-border text-text transition hover:border-accent disabled:opacity-50"
              >
                <ChevronLeft size={20} aria-hidden="true" />
              </button>
            )}
            <button
              type="submit"
              disabled={blocked}
              className="h-12 min-w-0 flex-1 truncate rounded-md bg-accent px-4 font-semibold tabular-nums text-on-accent transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
            >
              {primaryLabel}
            </button>
          </div>
        </div>
      </form>
      <PasswordNotice
        open={Boolean(created)}
        email={created?.email}
        password={created?.password || ''}
        orderPlaced={false}
        onDone={() => setCreated(null)}
      />
    </div>
  );
}