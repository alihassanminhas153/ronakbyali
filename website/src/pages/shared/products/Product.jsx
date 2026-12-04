// src/pages/shared/products/Product.jsx
//
// Routes that render this page (see App.jsx):
//   /:category/:group/:productId   (productId is the slug)
//   /:productSlug
import { useEffect, useId, useLayoutEffect, useMemo, useState, useCallback, useRef } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router";
import { createPortal } from "react-dom";
import { useDispatch, useSelector } from "react-redux";
import {
  ArrowUpRight,
  Banknote,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Flame,
  Heart,
  Layers,
  LayoutGrid,
  Loader2,
  Package,
  RotateCcw,
  Share2,
  ShoppingCart,
  Star,
  Tag,
  Truck,
  Wallet,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  FaFacebookF,
  FaInstagram,
  FaLinkedinIn,
  FaPinterestP,
  FaRedditAlien,
  FaTelegram,
  FaWhatsapp,
  FaXTwitter,
} from "react-icons/fa6";

import {
  fetchProductBySlug,
  fetchRelatedProducts,
  clearProductDetail,
  selectProductDetail,
  selectProductDetailStatus,
  selectProductDetailError,
  selectRelatedProducts,
  getProductImageUrls,
} from "../../../store/slices/productsSlice";
import { PATHS, pathSegment, PRODUCT_LIST_ALIASES } from "../../../router/path";
import { LOGIN_REQUIRED } from "../../../store/slices/utils";
import AlertPopupHost from "../../../components/shared/AlertPopupHost";
import {
  addToCart,
  addDesignsToCart,
  selectCartLines,
  selectCartUpdating,
} from "../../../store/slices/cartSlice";
import { useDesignChooser } from "../../../components/shop/DesignChooser";
import { hasDesigns } from "../../../lib/designPicks";
import {
  describeSize,
  getSizePriceDifference,
  isColorAttribute,
  isCssColor,
  parseProductAttributes,
} from "../../../lib/productAttributes";
import {
  toggleWishlist,
  selectIsWished,
} from "../../../store/slices/wishlistSlice";
import { selectMe } from "../../../store/slices/userSlice";
import { selectSalesList } from "../../../store/slices/saleSlice";
import { getEffectivePricing, getSaleWindow } from "../../../lib/saleMath";
import { isProductOutOfStock } from "../../../lib/productStock";
import ProductCheckoutDrawer from "./ProductCheckoutDrawer";
import { loadDraft, saveDraft } from "../../../lib/checkoutDraft";
import PageArt from "../../../ui/art/PageArt";
import DeliveryArt from "../../../ui/art/DeliveryArt";
import NoPhotoArt from "../../../ui/art/NoPhotoArt";
import useScrollLock from "../../../ui/custom/motion/useScrollLock";
import useCopied from "../../../lib/useCopied";
import ProductCard from "../../../components/shop/ProductCard";
import ProductReviews from "../../../components/shop/reviews/ProductReviews";
import Footer from "../../../components/home/Footer";
import { setCanonical, setJsonLd, setMeta } from "../../../lib/seo";

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

const money = (v) => `Rs ${Number(v || 0).toLocaleString("en-PK")}`;

const LOW_STOCK_AT = 5;
const MAX_QTY_WITHOUT_LIMIT = 10;
const RESERVED_SHORT_PRODUCT_SLUGS = new Set([
  ...PRODUCT_LIST_ALIASES,
  "products",
  "p",
  "team",
  "contact",
  "privacy",
  "disclaimer",
  "faqs",
  "custom-studio",
  "create-account",
  "welcome-back",
]);

const productPathFor = (product) =>
  RESERVED_SHORT_PRODUCT_SLUGS.has(product.slug)
    ? PATHS.product(product.category, product.group, product.slug)
    : PATHS.productShort(product.slug);

const productShareLinks = (product, url, image) => {
  const encodedUrl = encodeURIComponent(url);
  const encodedName = encodeURIComponent(product.name || "Product");
  const encodedMessage = encodeURIComponent(`Check out ${product.name || "this product"}: ${url}`);
  const encodedImage = encodeURIComponent(image);

  return [
    { label: "Facebook", icon: FaFacebookF, color: "#1877F2", href: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}` },
    { label: "WhatsApp", icon: FaWhatsapp, color: "#25D366", href: `https://wa.me/?text=${encodedMessage}` },
    { label: "X", icon: FaXTwitter, color: "var(--text)", href: `https://twitter.com/intent/tweet?text=${encodedName}&url=${encodedUrl}` },
    { label: "Telegram", icon: FaTelegram, color: "#26A5E4", href: `https://t.me/share/url?url=${encodedUrl}&text=${encodedName}` },
    { label: "LinkedIn", icon: FaLinkedinIn, color: "#0A66C2", href: `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}` },
    { label: "Pinterest", icon: FaPinterestP, color: "#E60023", href: `https://pinterest.com/pin/create/button/?url=${encodedUrl}&media=${encodedImage}&description=${encodedName}` },
    { label: "Reddit", icon: FaRedditAlien, color: "#FF4500", href: `https://www.reddit.com/submit?url=${encodedUrl}&title=${encodedName}` },
    { label: "Instagram", icon: FaInstagram, color: "#E4405F", href: "https://www.instagram.com/" },
  ];
};

const formatRemaining = (count, cap) => {
  const amount = Number(count);
  if (!Number.isFinite(amount)) return "";
  return amount > cap ? `${cap}+` : String(amount);
};

/* ---------- description formatting ---------- */

// Turns the raw description text into tidy blocks: paragraphs, headings, bullet / numbered
// lists and "Label: value" rows. Long paragraphs are split into short readable chunks.
const DESC_BULLET = /^(?:[-–—•*·▪●◦]|\d{1,2}[.)])\s+(\S.*)$/;
const DESC_KEY_VALUE = /^([^:]{2,28}):\s+(\S.*)$/;
const upFirst = (t) => t.charAt(0).toUpperCase() + t.slice(1);

const chunkSentences = (text) => {
  if (text.length <= 300) return [text];
  const sentences = text.split(/(?<=[.!?۔])\s+/);
  const out = [];
  let cur = "";
  sentences.forEach((sentence) => {
    const next = cur ? `${cur} ${sentence}` : sentence;
    if (cur && next.length > 260) {
      out.push(cur);
      cur = sentence;
    } else {
      cur = next;
    }
  });
  if (cur) out.push(cur);
  return out;
};

const formatDescription = (raw) => {
  const lines = String(raw || "").replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  lines.forEach((line) => {
    const t = line.replace(/[ \t]+/g, " ").trim();
    if (!t) {
      // a blank line ends the current list / key-value group
      const last = blocks[blocks.length - 1];
      if (last && (last.type === "list" || last.type === "kv")) last.closed = true;
      return;
    }
    const bullet = t.match(DESC_BULLET);
    if (bullet) {
      const ordered = /^\d/.test(t);
      const last = blocks[blocks.length - 1];
      if (last && last.type === "list" && !last.closed && last.ordered === ordered) last.items.push(upFirst(bullet[1]));
      else blocks.push({ type: "list", ordered, items: [upFirst(bullet[1])] });
      return;
    }
    const keyValue = t.match(DESC_KEY_VALUE);
    if (keyValue && !/[.!?]/.test(keyValue[1])) {
      const row = { label: upFirst(keyValue[1].trim()), value: keyValue[2].trim() };
      const last = blocks[blocks.length - 1];
      if (last && last.type === "kv" && !last.closed) last.rows.push(row);
      else blocks.push({ type: "kv", rows: [row] });
      return;
    }
    const isCaps = t.length <= 50 && /[A-Za-z]/.test(t) && t === t.toUpperCase();
    if (t.length <= 50 && (t.endsWith(":") || isCaps)) {
      blocks.push({ type: "h", text: upFirst(t.replace(/:$/, "")) });
      return;
    }
    chunkSentences(t).forEach((chunk) => blocks.push({ type: "p", text: upFirst(chunk) }));
  });
  return blocks;
};

// Presentation only: icon per detail label and shared button styles.
const DETAIL_ICONS = { Category: LayoutGrid, Group: Layers };

const ICON_BTN =
  "grid size-8 md:size-10 place-items-center rounded-full border bg-surface transition-all duration-200 hover:-translate-y-0.5 hover:shadow-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none motion-reduce:hover:translate-y-0";
const ICON_BTN_IDLE = "border-border text-muted hover:border-accent/60 hover:bg-accent-soft hover:text-accent";
const ICON_BTN_ACTIVE = "border-success/50 bg-success-soft text-success-fg";

function SectionTitle({ id, eyebrow, children }) {
  return (
    <div>
      {eyebrow && (
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">{eyebrow}</p>
      )}
      <h2 id={id} className="font-heading text-lg font-semibold tracking-tight text-text sm:text-xl">
        {children}
      </h2>
      <span aria-hidden="true" className="mt-2 block h-0.5 w-10 rounded-full bg-thread" />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* page                                                                */
/* ------------------------------------------------------------------ */

export default function Product({ slug: slugProp }) {
  const dispatch = useDispatch();
  const params = useParams();

  // Long form uses :productId; the short form lives under :username in App.jsx.
  const slug = slugProp ?? params.productId ?? params.productSlug ?? params.username;

  const product = useSelector(selectProductDetail);
  const status = useSelector(selectProductDetailStatus);
  const error = useSelector(selectProductDetailError);
  const related = useSelector(selectRelatedProducts);
  const sales = useSelector(selectSalesList);
  const navigate = useNavigate();
  const account = useSelector(selectMe);
  const authProfile = useSelector((state) => state.auth.profile);
  // Live numbers counted from approved reviews (the product row can lag until an admin syncs it).
  const [ratingSummary, setRatingSummary] = useState(null);

  useEffect(() => {
    const pageTitle = product?.slug === slug
      ? product.name
      : status === "failed"
        ? "Product not found"
        : "Product";
    document.title = `${pageTitle} | Ronak By Ali`;
    if (product?.slug === slug) {
      const url = new URL(productPathFor(product), window.location.origin).toString();
      const image = getProductImageUrls(product)[0] || "";
      const description = product.description?.trim()
        ? `${product.description.trim().replace(/\s+/g, " ").slice(0, 155)} | Ronak By Ali`
        : `Shop ${product.name} from Ronak By Ali (Ronaq) - ready-made and custom products in Pakistan.`;
      setCanonical(url.replace(window.location.origin, "https://ronakbyali.com"));
      setMeta("description", description);
      setMeta("og:title", `${product.name} | Ronak By Ali`);
      setMeta("og:description", description, true);
      setMeta("og:type", "product", true);
      setMeta("og:url", url.replace(window.location.origin, "https://ronakbyali.com"), true);
      if (image) setMeta("og:image", image, true);
      setMeta("twitter:title", `${product.name} | Ronak By Ali`);
      setMeta("twitter:description", description);
      if (image) setMeta("twitter:image", image);
      setJsonLd("product", {
        "@context": "https://schema.org",
        "@type": "Product",
        name: product.name,
        description,
        image: image ? [image] : undefined,
        brand: { "@type": "Brand", name: "Ronak By Ali" },
        category: [product.category, product.group].filter(Boolean).join(" "),
        url: url.replace(window.location.origin, "https://ronakbyali.com"),
        offers: {
          "@type": "Offer",
          url: url.replace(window.location.origin, "https://ronakbyali.com"),
          priceCurrency: "PKR",
          price: Number(product.price) || 0,
          availability: isProductOutOfStock(product)
            ? "https://schema.org/OutOfStock"
            : "https://schema.org/InStock",
        },
      });
    }
  }, [product, slug, status]);

  useEffect(() => {
    if (!slug) return undefined;
    window.scrollTo({ top: 0 });
    dispatch(fetchProductBySlug(slug));
    return () => {
      dispatch(clearProductDetail());
    };
  }, [dispatch, slug]);

  useEffect(() => {
    if (product?.$id) dispatch(fetchRelatedProducts({ product, limit: 4 }));
  }, [dispatch, product?.$id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (status === "failed") return <NotFound message={error} />;
  if (!product || product.slug !== slug) return <PageSkeleton />;

  // /wrong-category/wrong-group/slug -> fix the URL (long form only).
  if (
    params.category &&
    (params.category !== pathSegment(product.category) ||
      params.group !== pathSegment(product.group))
  ) {
    return (
      <Navigate
        to={PATHS.product(product.category, product.group, product.slug)}
        replace
      />
    );
  }

  // a running sale adds the countdown row to the fixed mobile buy bar, so the page needs more room under it
  const hasSaleBar = Boolean(getEffectivePricing(product, sales).sale);

  return (
    <>
      <AlertPopupHost />
      <main className="mx-auto w-full min-w-0 max-w-6xl overflow-x-clip bg-bg px-4 pb-[calc(var(--buybar,10rem)+env(safe-area-inset-bottom))] pt-3 text-text sm:px-6 sm:pt-4 md:pb-12 lg:px-8"
        style={{ "--buybar": hasSaleBar ? "15rem" : "10rem" }}
      >
        <Breadcrumb product={product} />

        <div className="mt-3 grid grid-cols-1 gap-5 sm:mt-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-12">
          <Gallery key={`gallery-${product.$id}`} product={product} />
          <Details
            key={`details-${product.$id}`}
            product={product}
            ratingSummary={ratingSummary?.productId === product.$id ? ratingSummary : null}
          />
        </div>

        <ProductReviews
          key={product.$id}
          product={product}
          profile={account || authProfile || null}
          onRequireLogin={() => navigate("/welcome-back")}
          onSummary={setRatingSummary}
        />
        {related.length > 0 && <Related items={related} />}
      </main>
      <Footer />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* breadcrumb                                                          */
/* ------------------------------------------------------------------ */

function Breadcrumb({ product }) {
  const crumb =
    "inline-flex max-w-[8.5rem] items-center rounded-full px-2 py-0.5 text-[13px] text-muted transition-colors hover:bg-surface-alt hover:text-accent sm:max-w-[12rem]";
  const Sep = () => (
    <li aria-hidden="true" className="text-muted/50">
      <ChevronRight size={13} />
    </li>
  );
  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex flex-wrap items-center gap-y-1">
        <li>
          <Link to={PATHS.home} className={crumb}>Home</Link>
        </li>
        <Sep />
        <li>
          <Link to={PATHS.products} className={crumb}>Products</Link>
        </li>
        {product.category && (
          <>
            <Sep />
            <li className="min-w-0">
              <Link
                to={`${PATHS.products}?category=${encodeURIComponent(product.category)}`}
                title={product.category}
                className={crumb}
              >
                <span className="truncate">{product.category}</span>
              </Link>
            </li>
          </>
        )}
        {product.group && (
          <>
            <Sep />
            <li className="min-w-0">
              <Link
                to={`${PATHS.products}?category=${encodeURIComponent(product.category)}&group=${encodeURIComponent(product.group)}`}
                title={product.group}
                className={crumb}
              >
                <span className="truncate">{product.group}</span>
              </Link>
            </li>
          </>
        )}
        <Sep />
        {/* the current product as a compact label, so a very long name never breaks the layout */}
        <li aria-current="page" className="min-w-0 max-w-full">
          <span
            title={product.name}
            className="inline-flex max-w-[11rem] items-center gap-1.5 rounded-full border border-accent/30 bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent sm:max-w-[18rem]"
          >
            <Tag size={12} className="shrink-0" aria-hidden="true" />
            <span className="truncate">{product.name}</span>
          </span>
        </li>
      </ol>
    </nav>
  );
}

/* ------------------------------------------------------------------ */
/* gallery                                                             */
/* ------------------------------------------------------------------ */

function Gallery({ product }) {
  const images = useMemo(() => [...new Set(getProductImageUrls(product))], [product]);
  const [index, setIndex] = useState(0);
  const [viewerIndex, setViewerIndex] = useState(0);
  const [viewerOpen, setViewerOpen] = useState(false);
  useScrollLock(viewerOpen);

  const count = images.length;
  const go = useCallback(
    (step) => setIndex((i) => (count ? (i + step + count) % count : 0)),
    [count]
  );

  const onKeyDown = (e) => {
    if (viewerOpen) return; // the viewer handles its own keys
    if (e.key === "ArrowRight") go(1);
    if (e.key === "ArrowLeft") go(-1);
  };

  if (count === 0) {
    return (
      <div className="flex aspect-[4/5] w-full flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-border bg-surface-alt p-6 text-center">
        <NoPhotoArt decorative className="w-full max-w-[17rem]" />
        <p className="text-sm font-semibold text-text">No photos yet</p>
        <p className="text-xs text-muted">Photos for this product will appear here.</p>
      </div>
    );
  }

  return (
    <section
      aria-label={`${product.name} photos`}
      onKeyDown={onKeyDown}
      className="flex w-full min-w-0 max-w-full flex-col gap-2 lg:sticky lg:top-20 lg:self-start"
    >
      <div className="group relative aspect-[4/5] w-full max-w-full overflow-hidden rounded-2xl border border-border bg-surface-alt shadow-soft [contain:layout_paint]">
        <div
          className="flex h-full transition-transform duration-500 ease-out motion-reduce:transition-none"
          style={{
            width: `${count * 100}%`,
            transform: `translateX(-${(index * 100) / count}%)`,
          }}
        >
          {images.map((src, i) => (
            <div key={src} className="h-full shrink-0" style={{ width: `${100 / count}%` }}>
              <button
                type="button"
                onClick={() => {
                  setViewerIndex(i);
                  setViewerOpen(true);
                }}
                aria-label={`View photo ${i + 1} of ${count} full screen`}
                className="h-full w-full cursor-zoom-in"
              >
                <img
                  src={src}
                  alt={`${product.name}, photo ${i + 1} of ${count}`}
                  className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03] motion-reduce:transition-none"
                  loading={i === 0 ? "eager" : "lazy"}
                />
              </button>
            </div>
          ))}
        </div>

        {count > 1 && (
          <>
            <ArrowButton side="left" label="Previous photo" onClick={() => go(-1)} />
            <ArrowButton side="right" label="Next photo" onClick={() => go(1)} />
            <span className="absolute bottom-3 right-3 rounded bg-text/85 px-2 py-1 text-xs tabular-nums text-bg">
              {index + 1} / {count}
            </span>
          </>
        )}
      </div>

      {count > 1 && (
        <ScrollStrip label="All photos" className="max-w-full" listClassName="flex max-w-full gap-2 overflow-x-auto px-1 pb-2">
          {images.map((src, i) => (
            <li key={src} className="shrink-0">
              <button
                type="button"
                onClick={() => setIndex(i)}
                aria-label={`Show photo ${i + 1}`}
                aria-current={i === index}
                className={`block h-20 w-16 overflow-hidden rounded-lg border-2 transition-all duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  i === index
                    ? "border-accent shadow-soft"
                    : "border-transparent opacity-70 hover:scale-[1.03] hover:opacity-100"
                }`}
              >
                <img src={src} alt="" className="h-full w-full object-cover" loading="lazy" />
              </button>
            </li>
          ))}
        </ScrollStrip>
      )}

      {viewerOpen && (
        <ImageViewer
          images={images}
          name={product.name}
          index={viewerIndex}
          onIndexChange={(i) => {
            setViewerIndex(i);
            setIndex(i);
          }}
          onClose={() => setViewerOpen(false)}
        />
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Thumbnail strip: thin scrollbar, arrow buttons, mouse-wheel scroll  */
/* ------------------------------------------------------------------ */

const STRIP_CSS = `
.pv-strip { scrollbar-width: thin; scrollbar-color: var(--strip-thumb) transparent; overscroll-behavior: contain; }
.pv-strip::-webkit-scrollbar { width: 4px; height: 4px; }
.pv-strip::-webkit-scrollbar-track { background: transparent; }
.pv-strip::-webkit-scrollbar-thumb { background: var(--strip-thumb); border-radius: 999px; }
`;

// verticalFrom: viewport width (px) from which the strip becomes a vertical column (null = always a row)
function ScrollStrip({ label, innerRef, verticalFrom = null, tone = "light", className = "", listClassName = "", children }) {
  const localRef = useRef(null);
  const [vertical, setVertical] = useState(() =>
    verticalFrom != null && typeof window !== "undefined" ? window.matchMedia(`(min-width: ${verticalFrom}px)`).matches : false
  );
  const [edge, setEdge] = useState({ start: false, end: false });

  useEffect(() => {
    if (verticalFrom == null) return undefined;
    const mq = window.matchMedia(`(min-width: ${verticalFrom}px)`);
    const onChange = () => setVertical(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [verticalFrom]);

  const measure = useCallback(() => {
    const el = localRef.current;
    if (!el) return;
    const pos = vertical ? el.scrollTop : el.scrollLeft;
    const max = vertical ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth;
    const next = { start: pos > 2, end: pos < max - 2 };
    setEdge((prev) => (prev.start === next.start && prev.end === next.end ? prev : next));
  }, [vertical]);

  // re-measure whenever the content or the size changes
  useEffect(() => {
    const el = localRef.current;
    if (!el) return undefined;
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    [...el.children].forEach((c) => ro?.observe(c));
    return () => {
      el.removeEventListener("scroll", measure);
      ro?.disconnect();
    };
  }, [measure, children]);

  // mouse wheel: a row moves sideways, a column moves up and down
  useEffect(() => {
    const el = localRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1;
      const raw = vertical ? e.deltaY : Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      const d = raw * unit;
      if (!d) return;
      const pos = vertical ? el.scrollTop : el.scrollLeft;
      const max = vertical ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth;
      if (max <= 1) return;
      if ((d < 0 && pos <= 0) || (d > 0 && pos >= max - 1)) return; // at the end: let the page scroll
      e.preventDefault();
      e.stopPropagation();
      el.scrollBy({ [vertical ? "top" : "left"]: d, behavior: "auto" });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [vertical]);

  const nudge = (dir) => {
    const el = localRef.current;
    if (!el) return;
    const step = (vertical ? el.clientHeight : el.clientWidth) * 0.8;
    el.scrollBy({ [vertical ? "top" : "left"]: dir * step, behavior: "smooth" });
  };

  const dark = tone === "dark";
  const arrow = `absolute z-10 grid size-7 place-items-center rounded-full border shadow-sm backdrop-blur transition-opacity duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${
    dark ? "border-white/20 bg-black/60 text-white hover:bg-black/80 focus-visible:outline-white" : "border-border bg-surface/95 text-text hover:bg-surface-alt focus-visible:outline-accent"
  }`;
  const startPos = vertical ? "left-1/2 top-1 -translate-x-1/2" : "left-1 top-1/2 -translate-y-1/2";
  const endPos = vertical ? "bottom-1 left-1/2 -translate-x-1/2" : "right-1 top-1/2 -translate-y-1/2";
  const thumbColor = dark ? "rgba(255,255,255,0.35)" : "color-mix(in srgb, var(--text) 35%, transparent)";

  return (
    <div className={`relative ${className}`} style={{ "--strip-thumb": thumbColor }}>
      <style>{STRIP_CSS}</style>
      <ul
        ref={(node) => {
          localRef.current = node;
          if (innerRef) innerRef.current = node;
        }}
        aria-label={label}
        className={`pv-strip relative ${listClassName}`}
      >
        {children}
      </ul>
      <button
        type="button"
        onClick={() => nudge(-1)}
        aria-label={vertical ? "Scroll photos up" : "Scroll photos left"}
        tabIndex={edge.start ? 0 : -1}
        className={`${arrow} ${startPos} ${edge.start ? "opacity-100" : "pointer-events-none opacity-0"}`}
      >
        {vertical ? <ChevronDown size={16} className="rotate-180" aria-hidden="true" /> : <ChevronLeft size={16} aria-hidden="true" />}
      </button>
      <button
        type="button"
        onClick={() => nudge(1)}
        aria-label={vertical ? "Scroll photos down" : "Scroll photos right"}
        tabIndex={edge.end ? 0 : -1}
        className={`${arrow} ${endPos} ${edge.end ? "opacity-100" : "pointer-events-none opacity-0"}`}
      >
        {vertical ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* full-screen image viewer                                            */
/* wheel / pinch / double-tap zoom, drag to pan, swipe, thumbnails     */
/* ------------------------------------------------------------------ */

const VIEWER_MIN = 1;
const VIEWER_MAX = 5;
const clampNum = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const VIEWER_CSS = `
@keyframes pv-fade { from { opacity: 0; } to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .pv-fade { animation: none !important; } }
`;

function ImageViewer({ images, name, index, onIndexChange, onClose }) {
  const count = images.length;
  const dialogRef = useRef(null);
  const stageRef = useRef(null);
  const imgRef = useRef(null);
  const listRef = useRef(null);
  const thumbRefs = useRef([]);
  const pointers = useRef(new Map());
  const gesture = useRef(null);
  const lastTap = useRef({ t: 0, x: 0, y: 0 });
  const uiTimer = useRef(null);
  const viewRef = useRef({ s: 1, x: 0, y: 0 });
  const [view, setView] = useState(viewRef.current);
  const [animate, setAnimate] = useState(false);
  const [uiHidden, setUiHidden] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [dragging, setDragging] = useState(false);

  // open as a native modal dialog (focus trap + Escape) and give focus back when it closes.
  // Do NOT call dialog.close() in the cleanup: it fires a `close` event that would call onClose
  // and shut the viewer straight after opening it (React StrictMode runs the cleanup once in dev).
  // Removing the element from the page closes a modal dialog on its own.
  const openerRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!openerRef.current) openerRef.current = document.activeElement;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      window.clearTimeout(uiTimer.current);
    };
  }, []);
  useEffect(() => () => {
    const opener = openerRef.current;
    window.setTimeout(() => opener?.isConnected && opener.focus?.(), 0);
  }, []);

  // keep the image inside the screen: no panning when it fits, limited panning when zoomed
  const commit = useCallback((next, smooth = false) => {
    const stage = stageRef.current;
    const img = imgRef.current;
    const s = clampNum(next.s, VIEWER_MIN, VIEWER_MAX);
    let x = next.x;
    let y = next.y;
    if (!stage || !img || s <= 1.001) {
      x = 0;
      y = 0;
    } else {
      const maxX = Math.max(0, (img.offsetWidth * s - stage.clientWidth) / 2);
      const maxY = Math.max(0, (img.offsetHeight * s - stage.clientHeight) / 2);
      x = clampNum(x, -maxX, maxX);
      y = clampNum(y, -maxY, maxY);
    }
    const v = { s: s <= 1.001 ? 1 : s, x, y };
    viewRef.current = v;
    setView(v);
    setAnimate(smooth);
  }, []);

  // zoom so that the point `anchor` (where the gesture started) ends up under `m` (where it is now)
  const zoomTo = useCallback((nextScale, mx, my, base, ax, ay, smooth = false) => {
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const s2 = clampNum(nextScale, VIEWER_MIN, VIEWER_MAX);
    const k = s2 / base.s;
    commit({ s: s2, x: mx - cx - (ax - cx - base.x) * k, y: my - cy - (ay - cy - base.y) * k }, smooth);
  }, [commit]);

  // wheel / touch zoom hides the controls for a moment so the picture is fully visible
  const pokeUi = useCallback(() => {
    setUiHidden(true);
    window.clearTimeout(uiTimer.current);
    uiTimer.current = window.setTimeout(() => setUiHidden(false), 1300);
  }, []);

  const zoomBy = useCallback((factor) => {
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const base = viewRef.current;
    zoomTo(base.s * factor, cx, cy, base, cx, cy, true);
  }, [zoomTo]);

  const resetZoom = useCallback(() => commit({ s: 1, x: 0, y: 0 }, true), [commit]);
  const go = useCallback((step) => onIndexChange((index + step + count) % count), [count, index, onIndexChange]);

  // mouse wheel / trackpad pinch (needs a non-passive listener to stop the page from scrolling)
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return undefined;
    const onWheel = (e) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1;
      const factor = Math.exp(-e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.002));
      const base = viewRef.current;
      zoomTo(base.s * factor, e.clientX, e.clientY, base, e.clientX, e.clientY, false);
      pokeUi();
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [zoomTo, pokeUi]);

  // new photo: reset zoom, preload the neighbours, keep its thumbnail in view
  useEffect(() => {
    viewRef.current = { s: 1, x: 0, y: 0 };
    setView(viewRef.current);
    setLoaded(Boolean(imgRef.current?.complete && imgRef.current.naturalWidth));
    [index + 1, index - 1].forEach((i) => {
      const src = images[(i + count) % count];
      if (src) new Image().src = src;
    });
    const list = listRef.current;
    const el = thumbRefs.current[index];
    if (list && el) {
      list.scrollTo({
        left: el.offsetLeft - (list.clientWidth - el.offsetWidth) / 2,
        top: el.offsetTop - (list.clientHeight - el.offsetHeight) / 2,
        behavior: "smooth",
      });
    }
  }, [index, images, count]);

  /* ----- touch + mouse gestures (pointer events) ----- */

  const onPointerDown = (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    if (pts.length === 2) {
      const [a, b] = pts;
      gesture.current = {
        mode: "pinch",
        dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        mx: (a.x + b.x) / 2,
        my: (a.y + b.y) / 2,
        base: { ...viewRef.current },
      };
    } else if (pts.length === 1) {
      gesture.current = { mode: "drag", sx: e.clientX, sy: e.clientY, base: { ...viewRef.current }, moved: false };
      setDragging(viewRef.current.s > 1);
    }
  };

  const onPointerMove = (e) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (!g) return;
    if (g.mode === "pinch" && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      zoomTo(g.base.s * (dist / g.dist), (a.x + b.x) / 2, (a.y + b.y) / 2, g.base, g.mx, g.my, false);
      pokeUi();
    } else if (g.mode === "drag") {
      const dx = e.clientX - g.sx;
      const dy = e.clientY - g.sy;
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) g.moved = true;
      if (g.base.s > 1.001) {
        commit({ s: g.base.s, x: g.base.x + dx, y: g.base.y + dy });
        if (g.moved) pokeUi();
      }
    }
  };

  const onPointerEnd = (e) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    const rest = [...pointers.current.values()];
    if (!g) return;

    if (g.mode === "pinch") {
      if (rest.length === 1) {
        // one finger left: carry on as a pan, never as a tap
        gesture.current = { mode: "drag", sx: rest[0].x, sy: rest[0].y, base: { ...viewRef.current }, moved: true };
      } else if (rest.length === 0) {
        gesture.current = null;
        if (viewRef.current.s < 1.03) commit({ s: 1, x: 0, y: 0 }, true);
      }
      return;
    }

    if (rest.length > 0) return;
    gesture.current = null;
    setDragging(false);
    if (e.type === "pointercancel") return;

    const dx = e.clientX - g.sx;
    const dy = e.clientY - g.sy;
    // swipe left / right to change photo (only when not zoomed in)
    if (viewRef.current.s <= 1.001 && count > 1 && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      go(dx < 0 ? 1 : -1);
      return;
    }
    if (g.moved) return;

    // double tap / double click: zoom to the tapped spot, or back out
    const now = Date.now();
    const lt = lastTap.current;
    if (now - lt.t < 320 && Math.hypot(e.clientX - lt.x, e.clientY - lt.y) < 32) {
      lastTap.current = { t: 0, x: 0, y: 0 };
      const base = viewRef.current;
      if (base.s > 1.001) commit({ s: 1, x: 0, y: 0 }, true);
      else zoomTo(2.5, e.clientX, e.clientY, base, e.clientX, e.clientY, true);
    } else {
      lastTap.current = { t: now, x: e.clientX, y: e.clientY };
    }
  };

  const onKeyDown = (e) => {
    if (e.key === "ArrowRight") go(1);
    else if (e.key === "ArrowLeft") go(-1);
    else if (e.key === "+" || e.key === "=") zoomBy(1.4);
    else if (e.key === "-" || e.key === "_") zoomBy(1 / 1.4);
    else if (e.key === "0") resetZoom();
  };

  const ui = `transition-opacity duration-300 ${uiHidden ? "pointer-events-none opacity-0" : "opacity-100"}`;
  const round = "grid shrink-0 place-items-center rounded-full bg-white/10 transition hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white disabled:opacity-40";
  const zoomed = view.s > 1.001;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="product-image-viewer-title"
      onClose={onClose}
      onKeyDown={onKeyDown}
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden border-0 bg-black/95 p-0 text-white backdrop:bg-black/90"
    >
      <style>{VIEWER_CSS}</style>
      <div className="flex h-full flex-col pb-[env(safe-area-inset-bottom)]">
        {/* top bar */}
        <div className={`flex shrink-0 items-center gap-3 px-3 pb-2 pt-[calc(env(safe-area-inset-top)+0.5rem)] sm:px-5 sm:pt-[calc(env(safe-area-inset-top)+0.75rem)] ${ui}`}>
          <div className="min-w-0 flex-1">
            <h2 id="product-image-viewer-title" className="truncate text-sm font-medium">
              {name}
            </h2>
            <p className="text-xs tabular-nums text-white/60">Photo {index + 1} of {count}</p>
          </div>
          <div className="flex items-center gap-1 rounded-full bg-white/10 p-1" role="group" aria-label="Zoom">
            <button type="button" onClick={() => zoomBy(1 / 1.4)} disabled={view.s <= 1.001} aria-label="Zoom out" className={`${round} size-8 sm:size-9`}>
              <ZoomOut size={17} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={resetZoom}
              disabled={!zoomed}
              aria-label="Reset zoom"
              title="Reset zoom"
              className="min-w-11 rounded-full px-1 text-center text-xs font-medium tabular-nums transition hover:bg-white/10 disabled:cursor-default disabled:hover:bg-transparent sm:min-w-12 sm:text-sm"
            >
              {Math.round(view.s * 100)}%
            </button>
            <button type="button" onClick={() => zoomBy(1.4)} disabled={view.s >= VIEWER_MAX - 0.01} aria-label="Zoom in" className={`${round} size-8 sm:size-9`}>
              <ZoomIn size={17} aria-hidden="true" />
            </button>
          </div>
          <button type="button" onClick={onClose} aria-label="Close image viewer" className={`${round} size-9 sm:size-10`}>
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {/* thumbnails: a column on the left on tablets and desktops, a row at the bottom on phones */}
          {count > 1 && (
            <ScrollStrip
              innerRef={listRef}
              label="All photos"
              verticalFrom={768}
              tone="dark"
              className={`order-last shrink-0 md:order-first md:min-h-0 md:w-24 lg:w-28 ${ui}`}
              listClassName="flex gap-2 overflow-x-auto px-3 py-2 max-md:[&>li:first-child]:ml-auto max-md:[&>li:last-child]:mr-auto md:absolute md:inset-0 md:flex-col md:overflow-y-auto md:overflow-x-hidden md:px-3 md:py-3"
            >
              {images.map((src, i) => (
                <li key={src} ref={(el) => { thumbRefs.current[i] = el; }} className="shrink-0 md:w-full">
                  <button
                    type="button"
                    onClick={() => onIndexChange(i)}
                    aria-label={`Show photo ${i + 1}`}
                    aria-current={i === index}
                    className={`block aspect-[4/5] h-14 overflow-hidden rounded-lg border-2 transition-all duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white sm:h-16 md:h-auto md:w-full ${
                      i === index ? "border-white" : "border-transparent opacity-60 hover:opacity-100"
                    }`}
                  >
                    <img src={src} alt="" draggable={false} className="h-full w-full object-cover" loading="lazy" />
                  </button>
                </li>
              ))}
            </ScrollStrip>
          )}

          <div className="relative min-h-0 min-w-0 flex-1">
            <div
              ref={stageRef}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerEnd}
              onPointerCancel={onPointerEnd}
              className={`absolute inset-0 touch-none select-none overflow-hidden ${
                zoomed ? (dragging ? "cursor-grabbing" : "cursor-grab") : "cursor-zoom-in"
              }`}
            >
              <div className="absolute inset-0 flex items-center justify-center p-2 sm:p-4">
                {!loaded && <Loader2 size={28} className="absolute animate-spin text-white/70" aria-hidden="true" />}
                <img
                  key={index}
                  ref={imgRef}
                  src={images[index]}
                  alt={`${name}, photo ${index + 1} of ${count}`}
                  draggable={false}
                  onLoad={() => setLoaded(true)}
                  className="pv-fade max-h-full max-w-full object-contain will-change-transform"
                  style={{
                    transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.s})`,
                    transition: animate ? "transform 220ms ease-out" : "none",
                    animation: "pv-fade 250ms ease-out",
                  }}
                />
              </div>
            </div>

            {/* arrows sit beside the stage (not inside it) so their clicks are never captured by the gestures */}
            {count > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => go(-1)}
                  aria-label="Previous photo"
                  className={`${round} absolute left-2 top-1/2 size-10 -translate-y-1/2 border border-white/15 bg-black/50 backdrop-blur hover:bg-black/70 sm:left-4 sm:size-12 ${ui}`}
                >
                  <ChevronLeft size={22} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => go(1)}
                  aria-label="Next photo"
                  className={`${round} absolute right-2 top-1/2 size-10 -translate-y-1/2 border border-white/15 bg-black/50 backdrop-blur hover:bg-black/70 sm:right-4 sm:size-12 ${ui}`}
                >
                  <ChevronRight size={22} aria-hidden="true" />
                </button>
              </>
            )}
            <p
              className={`pointer-events-none absolute bottom-2 left-1/2 max-w-[90%] -translate-x-1/2 truncate rounded-full bg-black/55 px-3 py-1 text-[11px] text-white/80 transition-opacity duration-300 ${
                zoomed || uiHidden ? "opacity-0" : "opacity-100"
              }`}
            >
              Scroll, pinch or double-tap to zoom
            </p>
          </div>
        </div>
      </div>
    </dialog>
  );
}

function ArrowButton({ side, label, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={`absolute top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-bg/90 text-text shadow-soft transition hover:bg-bg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
        side === "left" ? "left-3" : "right-3"
      }`}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={side === "left" ? "M15 18l-6-6 6-6" : "M9 18l6-6-6-6"} />
      </svg>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* details + buying                                                    */
/* ------------------------------------------------------------------ */

function StarRating({ rating, label, size = 16 }) {
  const rounded = Math.round(rating);
  return (
    <span className="inline-flex items-center gap-0.5" role="img" aria-label={label}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          size={size}
          fill={star <= rounded ? "currentColor" : "none"}
          className={star <= rounded ? "text-warning" : "text-border"}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

function ProductRating({ product, summary }) {
  const count = Number(summary ? summary.total : product.reviewCount) || 0;
  const rating = Number(summary ? summary.average : product.ratingAverage) || 0;

  return (
    <div className="inline-flex max-w-full flex-wrap items-center gap-x-2.5 gap-y-1 self-start rounded-full border border-border bg-surface px-3.5 py-1.5 shadow-soft">
      <StarRating
        rating={rating}
        label={count ? `${rating.toFixed(1)} out of 5 stars` : "No ratings yet"}
        size={16}
      />
      {count > 0 ? (
        <span className="flex items-center gap-2 text-sm text-muted">
          <span className="font-semibold tabular-nums text-text">{rating.toFixed(1)}</span>
          <span aria-hidden="true" className="h-3.5 w-px bg-border" />
          <span>{count} {count === 1 ? "review" : "reviews"}</span>
        </span>
      ) : (
        <span className="text-sm text-muted">No reviews yet</span>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Extra details (size, color, ...) set by the admin, highlighted      */
/* ------------------------------------------------------------------ */

const ATTR_ROWS_VISIBLE = 3;
const ATTR_VALUES_VISIBLE = 8;
const TAGS_VISIBLE = 8;

const MORE_BTN =
  "inline-flex items-center gap-1 rounded-md border border-dashed border-accent/60 bg-surface px-2 py-1 text-[11px] font-semibold text-accent transition-colors hover:bg-accent-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const defaultAttributeSelections = (extraAttributes) => Object.fromEntries(
  parseProductAttributes(extraAttributes)
    .filter((attribute) => attribute.standardSize || attribute.values.length === 1)
    .map((attribute) => [attribute.name, attribute.standardSize?.label || attribute.values[0]]),
);

function AttributeRow({ attribute, selectedValue, onSelect }) {
  const [all, setAll] = useState(false);
  const { name, values } = attribute;
  const shown = all ? values : values.slice(0, ATTR_VALUES_VISIBLE);
  const hidden = values.length - ATTR_VALUES_VISIBLE;
  const color = isColorAttribute(name);
  return (
    <div className="min-w-0">
      <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
        {name}{values.length > 1 ? " · Choose one" : ""}
      </dt>
      <dd className="m-0 mt-1 flex min-w-0 flex-wrap gap-1.5">
        {shown.map((value) => (
          <button
            type="button"
            key={value}
            title={value}
            aria-label={`${name}: ${value}`}
            aria-pressed={selectedValue === value}
            onClick={() => onSelect(name, value)}
            className={`inline-flex min-w-8 max-w-full items-center justify-center gap-1.5 break-words rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              selectedValue === value
                ? "border-accent bg-accent text-on-accent"
                : "border-accent/50 bg-surface text-text hover:border-accent"
            }`}
          >
            {color && (
              <>
                <span aria-hidden="true" className="size-3.5 shrink-0 rounded-sm border border-border" style={{ backgroundColor: isCssColor(value) ? value : "#9ca3af" }} />
                <span className="sr-only">{value}</span>
              </>
            )}
            {!color && (
              <span>
                {value}
                {describeSize(attribute, value) && ` · ${describeSize(attribute, value)}`}
              </span>
            )}
            {getSizePriceDifference(attribute, value) > 0 && (
              <span className="whitespace-nowrap">+{money(getSizePriceDifference(attribute, value))}</span>
            )}
          </button>
        ))}
        {hidden > 0 && (
          <button type="button" onClick={() => setAll((v) => !v)} aria-expanded={all} className={MORE_BTN}>
            {all ? "Show less" : `+${hidden} more`}
          </button>
        )}
      </dd>
    </div>
  );
}

function ProductAttributes({ product, selectedAttributes, onSelectAttribute }) {
  const items = parseProductAttributes(product.extraAttributes);
  const [allRows, setAllRows] = useState(false);
  if (!items.length) return null;
  const rows = allRows ? items : items.slice(0, ATTR_ROWS_VISIBLE);
  const hiddenRows = items.length - ATTR_ROWS_VISIBLE;
  return (
    <section className="mt-4 min-w-0 rounded-2xl border border-accent/30 bg-accent-soft p-3 sm:p-3.5" aria-label="Product options">
      <dl className="m-0 space-y-2.5">
        {rows.map((attribute) => (
          <AttributeRow
            key={attribute.name}
            attribute={attribute}
            selectedValue={selectedAttributes[attribute.name]}
            onSelect={onSelectAttribute}
          />
        ))}
      </dl>
      {hiddenRows > 0 && (
        <button
          type="button"
          onClick={() => setAllRows((v) => !v)}
          aria-expanded={allRows}
          className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-accent/30 bg-surface py-2 text-sm font-medium text-accent transition-colors hover:bg-accent-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {allRows ? "See fewer options" : `See ${hiddenRows} more ${hiddenRows === 1 ? "option" : "options"}`}
          <ChevronDown size={16} aria-hidden="true" className={`transition-transform duration-300 motion-reduce:transition-none ${allRows ? "rotate-180" : ""}`} />
        </button>
      )}
    </section>
  );
}

function TagList({ tags }) {
  const [all, setAll] = useState(false);
  const shown = all ? tags : tags.slice(0, TAGS_VISIBLE);
  const hidden = tags.length - TAGS_VISIBLE;
  return (
    <ul className="mt-3 flex flex-wrap gap-2">
      {shown.map((t, i) => (
        <li key={`${i}-${t}`}>
          <Link
            to={`${PATHS.products}?q=${encodeURIComponent(t)}`}
            className="group inline-flex items-center gap-1.5 rounded-full border border-border bg-surface py-1.5 pl-2.5 pr-3.5 text-sm font-medium text-muted transition-all duration-200 hover:-translate-y-0.5 hover:border-accent/60 hover:bg-accent-soft hover:text-accent hover:shadow-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none motion-reduce:hover:translate-y-0"
          >
            <span className="grid size-5 place-items-center rounded-full bg-surface-alt text-muted transition-colors group-hover:bg-accent group-hover:text-on-accent">
              <Tag size={11} aria-hidden="true" />
            </span>
            {t}
          </Link>
        </li>
      ))}
      {hidden > 0 && (
        <li>
          <button
            type="button"
            onClick={() => setAll((v) => !v)}
            aria-expanded={all}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-dashed border-accent/60 px-3.5 text-sm font-medium text-accent transition-colors hover:bg-accent-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {all ? "Show less" : `+${hidden} more`}
          </button>
        </li>
      )}
    </ul>
  );
}

/* ------------------------------------------------------------------ */
/* Sale countdown: days (if any) + hours / minutes / seconds boxes.    */
/* The seconds box flashes red on every tick and fades back.           */
/* ------------------------------------------------------------------ */

const SALE_TIMER_CSS = `
@keyframes sale-sec {
  0%   { background-color: rgb(239 68 68 / .9); color: #fff; }
  100% { background-color: rgb(239 68 68 / .12); color: rgb(239 68 68); }
}
@media (prefers-reduced-motion: reduce) {
  .sale-sec { animation: none !important; background-color: rgb(239 68 68 / .3) !important; }
}
`;

const pad2 = (n) => String(n).padStart(2, "0");

function useCountdown(endIso, onExpire) {
  const end = new Date(endIso).getTime();
  const [now, setNow] = useState(() => Date.now());
  const fired = useRef(false);

  useEffect(() => {
    fired.current = false;
    if (!Number.isFinite(end)) return undefined;
    const tick = () => {
      const current = Date.now();
      setNow(current);
      if (current >= end && !fired.current) {
        fired.current = true;
        onExpire?.();
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [end, onExpire]);

  const total = Math.max(0, Math.floor((end - now) / 1000));
  return {
    end,
    days: Math.floor(total / 86400),
    hours: Math.floor((total % 86400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  };
}

function TimerBox({ value, label, size = "lg", seconds = false }) {
  const box = size === "lg" ? "h-14 w-14 text-2xl" : "h-12 w-12 text-xl";
  return (
    <span className="flex flex-col items-center gap-1">
      <span
        key={seconds ? value : "static"}
        className={`grid ${box} place-items-center rounded-lg font-bold leading-none tabular-nums shadow-sm ${
          seconds ? "sale-sec bg-error/15 text-error ring-1 ring-inset ring-error/30" : "bg-text text-bg"
        }`}
        style={seconds ? { animation: "sale-sec 1s ease-out" } : undefined}
      >
        {pad2(value)}
      </span>
      <span className="text-[10px] font-semibold uppercase leading-none tracking-wider text-muted">{label}</span>
    </span>
  );
}

// size "lg": desktop card under the price. size "sm": mobile buy bar, where `lead` (price block) sits on the left.
function SaleTimer({ sale, onExpire, size = "lg", lead = null, discountLabel = null, className = "" }) {
  const endIso = getSaleWindow(sale).endsAt;
  const { end, days, hours, minutes, seconds } = useCountdown(endIso, onExpire);
  if (!Number.isFinite(end)) return null;

  const label = `Sale ends in ${days ? `${days} days ` : ""}${hours} hours ${minutes} minutes ${seconds} seconds`;
  // days are counted first and shown as small plain text; hours / minutes / seconds are what is left after the days
  const daysText = days > 0 ? `${days} ${days === 1 ? "day" : "days"}` : "";
  const colon = (
    <span
      aria-hidden="true"
      className={`font-bold leading-none text-muted ${size === "lg" ? "text-2xl" : "text-xl"}`}
    >
      :
    </span>
  );
  const timer = (
    <div className="flex items-end gap-1.5" role="timer" aria-label={label}>
      {daysText && (
        <span
          className={`mr-0.5 whitespace-nowrap font-semibold leading-none tabular-nums text-muted ${
            size === "lg" ? "text-xs" : "text-[10px]"
          }`}
        >
          {daysText}
        </span>
      )}
      <TimerBox value={hours} label="hrs" size={size} />
      {colon}
      <TimerBox value={minutes} label="min" size={size} />
      {colon}
      <TimerBox value={seconds} label="sec" size={size} seconds />
    </div>
  );

  if (size === "sm" && lead) {
    return (
      <div className={`grid w-full grid-cols-[minmax(0,1fr)_auto] items-end gap-x-2 gap-y-1 rounded-xl border border-error/30 bg-error/5 px-2 py-2 ${className}`}>
        <style>{SALE_TIMER_CSS}</style>
        <div className="col-span-2 flex items-center justify-between gap-2">
          {discountLabel}
          <span className="text-[10px] font-bold uppercase tracking-wider text-error">Sale ends in</span>
        </div>
        <div className="min-w-0 self-end">{lead}</div>
        {timer}
      </div>
    );
  }

  return (
    <div
      className={`flex items-center justify-between rounded-xl border border-error/30 bg-error/5 ${
        size === "lg" ? "flex-wrap gap-x-3 gap-y-2.5 p-3.5" : "flex-nowrap gap-x-2 px-2 py-2"
      } ${className}`}
    >
      <style>{SALE_TIMER_CSS}</style>
      {lead ? (
        <div className="min-w-0 flex-1">{lead}</div>
      ) : (
        <div className="min-w-0">
          <span className="flex items-center gap-1.5 text-sm font-semibold text-text">
            <Clock size={16} aria-hidden="true" className="text-error" />
            Sale ends in
          </span>
          <span className="mt-0.5 block text-xs text-muted">Limited-time offer</span>
        </div>
      )}
      <div className="ml-auto flex shrink-0 flex-col items-end gap-1.5">
        {timer}
      </div>
    </div>
  );
}

function Details({ product, ratingSummary }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const sales = useSelector(selectSalesList);
  // bumped when a sale's timer reaches zero, so the price is worked out again
  const [, bumpPricing] = useState(0);
  const refreshPricing = useCallback(() => bumpPricing((n) => n + 1), []);
  const [qty, setQty] = useState(1);
  const productAttributes = useMemo(
    () => parseProductAttributes(product.extraAttributes),
    [product.extraAttributes],
  );
  const [selectedAttributes, setSelectedAttributes] = useState(() => defaultAttributeSelections(product.extraAttributes));
  useEffect(() => {
    setSelectedAttributes(defaultAttributeSelections(product.extraAttributes));
  }, [product.$id, product.extraAttributes]);
  const needsDesign = hasDesigns(product);
  const chooser = useDesignChooser();
  const [draftPicks, setDraftPicks] = useState([]);
  const [added, setAdded] = useState(false);
  const [reviewsReached, setReviewsReached] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareError, setShareError] = useState("");
  const [cartError, setCartError] = useState(null);
  const [checkoutMounted, setCheckoutMounted] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutSession, setCheckoutSession] = useState(0);
  const closeTimer = useRef(null);
  const checkoutTrigger = useRef(null);
  const reopened = useRef(false);
  const shareMenuRef = useRef(null);
  const shareButtonRef = useRef(null);
  const sharePopoverRef = useRef(null);
  const [sharePopoverPosition, setSharePopoverPosition] = useState(null);
  const location = useLocation();
  const { copied, copy } = useCopied();

  const wished = useSelector(selectIsWished(product.$id));
  const account = useSelector(selectMe);
  const authProfile = useSelector((state) => state.auth.profile);
  const lines = useSelector(selectCartLines);
  const updating = useSelector(selectCartUpdating);
  const inCart = lines
    .filter((l) => l.productId === product.$id)
    .reduce((n, l) => n + (Number(l.quantity) || 0), 0);

  const pricing = getEffectivePricing(product, sales);
  const price = pricing.price;
  const original = pricing.originalPrice;
  const sizeAttribute = productAttributes.find((attribute) => attribute.standardSize);
  const selectedSize = sizeAttribute ? selectedAttributes[sizeAttribute.name] : null;
  const sizePriceDifference = selectedSize
    ? getSizePriceDifference(sizeAttribute, selectedSize)
    : 0;
  const selectedOptionDetails = productAttributes
    .filter((attribute) => selectedAttributes[attribute.name])
    .map((attribute) => ({
      name: attribute.name,
      value: selectedAttributes[attribute.name],
      displayValue: [
        selectedAttributes[attribute.name],
        describeSize(attribute, selectedAttributes[attribute.name]),
      ].filter(Boolean).join(" · "),
    }));
  const totalPrice = (price + sizePriceDifference) * qty;
  const totalOriginal = (original + sizePriceDifference) * qty;
  const totalSavings = (original - price) * qty;
  const displayPrice = qty === 1 && !pricing.sale && sizePriceDifference === 0
    ? product.priceFormat || money(totalPrice)
    : money(totalPrice);
  const hasDiscount = original > price;
  const percent = hasDiscount
    ? Math.round(pricing.discountPercentage || ((original - price) / original) * 100)
    : 0;

  const remaining = product.remaining == null ? null : Number(product.remaining);
  const inStock = !isProductOutOfStock(product) && (product.isCustom === true || remaining == null || remaining > 0);
  // Units still available after what is already in this person's cart.
  const room = remaining != null ? Math.max(0, remaining - inCart) : MAX_QTY_WITHOUT_LIMIT;
  const maxQty = Math.max(1, room);
  const atLimit = inStock && remaining != null && room === 0;
  const lowStock = inStock && remaining != null && remaining <= LOW_STOCK_AT;
  const stockCount = remaining != null && Number.isFinite(remaining)
    ? formatRemaining(remaining, 500)
    : "";
  const productUrl = new URL(productPathFor(product), window.location.origin).toString();
  const shareImage = getProductImageUrls(product)[0] || "";
  const shareLinks = productShareLinks(product, productUrl, shareImage);
  const canShareFromDevice = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const step = (d) => setQty((q) => Math.min(maxQty, Math.max(1, q + d)));

  const finishAdd = (result, thunk) => {
    if (thunk.fulfilled.match(result)) {
      setAdded(true);
      setQty(1);
      window.setTimeout(() => setAdded(false), 2000);
    } else if (result.payload && result.payload !== LOGIN_REQUIRED) {
      setCartError(String(result.payload));
    }
  };

  const handleAdd = async () => {
    setCartError(null);
    // A product with designs asks for the designs first, then adds one line per design.
    if (needsDesign) {
      chooser.ask(product, {
        confirmLabel: "Add to cart",
        onConfirm: async (picks) => {
          const result = await dispatch(addDesignsToCart({ productId: product.$id, picks, toast: true }));
          finishAdd(result, addDesignsToCart);
        },
      });
      return;
    }
    // Guests: the thunk opens the login modal and rejects with LOGIN_REQUIRED.
    const result = await dispatch(
      addToCart({ productId: product.$id, quantity: qty, toast: true })
    );
    finishAdd(result, addToCart);
  };

  // Optimistic: the heart flips at once and rolls back if saving fails.
  const handleWish = () => dispatch(toggleWishlist({ productId: product.$id }));
  const copyProductLink = async () => {
    const success = await copy(
      "product-link",
      productUrl
    );
    setCopyError(!success);
    setShareError(success ? "" : "Could not copy the product link.");
  };
  const shareWithDevice = async () => {
    if (!canShareFromDevice) {
      await copyProductLink();
      setShareOpen(false);
      return;
    }
    try {
      await navigator.share({
        title: product.name,
        text: `Check out ${product.name}`,
        url: productUrl,
      });
      setShareOpen(false);
    } catch (error) {
      if (error?.name !== "AbortError") {
        setShareError("Could not open device sharing. Choose a platform below.");
      }
    }
  };
  const openCustomOrder = () => {
    if (!inStock) return;
    navigate(PATHS.customize(product.slug), {
      state: {
        initialPicks: Object.fromEntries(
          Object.entries(selectedAttributes).map(([name, value]) => [name, [value]]),
        ),
      },
    });
  };

  const openCheckout = () => {
    if (!inStock || qty > room) return;
    checkoutTrigger.current = document.activeElement;
    window.clearTimeout(closeTimer.current);
    setCheckoutSession((session) => session + 1);
    setCheckoutMounted(true);
    window.requestAnimationFrame(() => setCheckoutOpen(true));
  };

  const closeCheckout = useCallback(() => {
    checkoutTrigger.current?.focus?.();
    setCheckoutOpen(false);
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setCheckoutMounted(false), 350);
  }, []);

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  useEffect(() => {
    if (!shareOpen) return undefined;
    const closeOnOutsideClick = (event) => {
      if (
        !shareMenuRef.current?.contains(event.target) &&
        !sharePopoverRef.current?.contains(event.target)
      ) {
        setShareOpen(false);
      }
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setShareOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [shareOpen]);

  useLayoutEffect(() => {
    if (!shareOpen) return undefined;

    const updateSharePopoverPosition = () => {
      const trigger = shareButtonRef.current;
      const popover = sharePopoverRef.current;
      if (!trigger || !popover) return;

      const triggerRect = trigger.getBoundingClientRect();
      const popoverRect = popover.getBoundingClientRect();
      const margin = 12;
      const gap = 12;
      const maxLeft = Math.max(margin, window.innerWidth - margin - popoverRect.width);
      const left = Math.min(maxLeft, Math.max(margin, triggerRect.right - popoverRect.width));
      const maxTop = Math.max(margin, window.innerHeight - margin - popoverRect.height);
      const belowTop = triggerRect.bottom + gap;
      const aboveTop = triggerRect.top - gap - popoverRect.height;
      const top = belowTop <= maxTop
        ? belowTop
        : aboveTop >= margin
          ? aboveTop
          : maxTop;
      const arrowRight = Math.max(
        12,
        Math.min(popoverRect.width - 24, left + popoverRect.width - triggerRect.left - triggerRect.width / 2 - 6),
      );

      setSharePopoverPosition((current) => (
        current?.left === left && current?.top === top && current?.arrowRight === arrowRight
          ? current
          : { left, top, arrowRight }
      ));
    };

    updateSharePopoverPosition();
    window.addEventListener("resize", updateSharePopoverPosition);
    window.addEventListener("scroll", updateSharePopoverPosition, true);
    return () => {
      window.removeEventListener("resize", updateSharePopoverPosition);
      window.removeEventListener("scroll", updateSharePopoverPosition, true);
    };
  }, [shareOpen]);

  useEffect(() => {
    const reviews = document.getElementById("reviews");
    if (!reviews || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        const boundary = entry.rootBounds?.bottom ?? window.innerHeight - 96;
        setReviewsReached(entry.boundingClientRect.top <= boundary);
      },
      { rootMargin: "0px 0px -96px 0px" }
    );
    observer.observe(reviews);
    return () => observer.disconnect();
  }, [product.$id]);

  // Back from Google login with something still missing: reopen the form.
  useEffect(() => {
    const draft = loadDraft();
    const reopenAfterSignin = draft?.reopenAfterSignin && draft.productId === product.$id;
    if (reopened.current || (!location.state?.reopenCheckout && !reopenAfterSignin) || !authProfile) return;
    if (!inStock || room < 1) return;
    reopened.current = true;
    if (draft?.productId === product.$id) {
      setQty(Math.min(maxQty, Math.max(1, Number(draft.quantity) || 1)));
      if (Array.isArray(draft.designs)) setDraftPicks(draft.designs);
      if (Array.isArray(draft.attributeSelections)) {
        setSelectedAttributes(Object.fromEntries(
          draft.attributeSelections.map(({ name, value }) => [name, value]),
        ));
      }
      if (reopenAfterSignin) saveDraft({ ...draft, reopenAfterSignin: false });
    }
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    openCheckout();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authProfile, location.state, inStock, room]);

  const categories = [
    product.category && {
      label: "Category",
      value: product.category,
      to: `${PATHS.products}?category=${encodeURIComponent(product.category)}`,
    },
    product.group && {
      label: "Group",
      value: product.group,
      to: `${PATHS.products}?category=${encodeURIComponent(product.category || "")}&group=${encodeURIComponent(product.group)}`,
    },
  ].filter(Boolean);

  return (
    <section className="flex min-w-0 flex-col">
      <div className="mb-2 flex min-w-0 flex-wrap items-center justify-between gap-2">
        <ProductRating product={product} summary={ratingSummary} />
        <div className="relative flex shrink-0 gap-2" ref={shareMenuRef}>
          <button
            type="button"
            onClick={copyProductLink}
            aria-label={copied === "product-link" ? "Product link copied" : "Copy product link"}
            title={copied === "product-link" ? "Copied" : "Copy product link"}
            className={`${ICON_BTN} ${copied === "product-link" ? ICON_BTN_ACTIVE : ICON_BTN_IDLE}`}
          >
            {copied === "product-link" ? <Check size={18} aria-hidden="true" /> : <Copy size={18} aria-hidden="true" />}
          </button>
          <button
            type="button"
            onClick={() => {
              setShareError("");
              setShareOpen((open) => !open);
            }}
            aria-label="Share this product"
            aria-haspopup="dialog"
            aria-expanded={shareOpen}
            title="Share this product"
            className={`${ICON_BTN} ${shareOpen ? "border-accent bg-accent-soft text-accent" : ICON_BTN_IDLE}`}
            ref={shareButtonRef}
          >
            <Share2 size={18} aria-hidden="true" />
          </button>
          {shareOpen && createPortal(
            <div
              ref={sharePopoverRef}
              role="dialog"
              aria-label={`Share ${product.name}`}
              style={sharePopoverPosition
                ? { left: sharePopoverPosition.left, top: sharePopoverPosition.top }
                : { visibility: "hidden" }}
              className="fixed z-50 max-h-[calc(100dvh-1.5rem)] w-[min(20rem,calc(100vw-2rem))] animate-rise overflow-y-auto rounded-2xl border border-border bg-surface p-4 shadow-[0_18px_48px_-12px_rgba(0,0,0,0.35)]"
            >
              <span
                aria-hidden="true"
                style={{ right: sharePopoverPosition?.arrowRight ?? 16 }}
                className="absolute -top-1.5 size-3 rotate-45 border-l border-t border-border bg-surface"
              />
              <p className="font-heading text-sm font-semibold text-text">Share this product</p>
              <p className="mt-0.5 line-clamp-1 text-xs text-muted">{product.name}</p>

              <div className="mt-3 flex items-center gap-1 rounded-xl border border-border bg-bg p-1 transition-colors focus-within:border-accent">
                <input
                  readOnly
                  value={productUrl.replace(/^https?:\/\//i, "")}
                  aria-label="Product link"
                  onFocus={(event) => event.target.select()}
                  onCopy={(event) => {
                    event.preventDefault();
                    copy("product-link", productUrl);
                  }}
                  className="!min-h-0 min-w-0 flex-1 !border-0 !bg-transparent !px-2.5 !py-2 !text-xs text-muted outline-none"
                />
                <button
                  type="button"
                  onClick={copyProductLink}
                  aria-label="Copy product link"
                  title="Copy product link"
                  className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${
                    copied === "product-link"
                      ? "bg-success-soft text-success-fg"
                      : "bg-brown text-on-brown hover:bg-brown-hover"
                  }`}
                >
                  {copied === "product-link" ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                  {copied === "product-link" ? "Copied" : "Copy"}
                </button>
              </div>

              <button
                type="button"
                onClick={shareWithDevice}
                aria-label="Share with device"
                title="Share with device"
                className="mt-2.5 flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-accent/40 bg-accent-soft text-sm font-semibold text-accent transition-colors hover:bg-accent hover:text-on-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <Share2 size={18} aria-hidden="true" />
                Share with device
              </button>

              <div className="my-3.5 flex items-center gap-3" aria-hidden="true">
                <span className="h-px flex-1 bg-border" />
                <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">or share on</span>
                <span className="h-px flex-1 bg-border" />
              </div>

              <div className="grid grid-cols-4 gap-x-2 gap-y-3">
                {shareLinks.map(({ label, icon: Icon, color, href }) => (
                  <a
                    key={label}
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Share on ${label}`}
                    title={`Share on ${label}`}
                    style={{ "--brand": color }}
                    className="group flex flex-col items-center gap-1.5 rounded-xl text-muted transition-colors hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    <span className="grid size-11 place-items-center rounded-full border border-[color-mix(in_srgb,var(--brand)_28%,transparent)] bg-[color-mix(in_srgb,var(--brand)_10%,transparent)] text-(--brand) transition-all duration-200 group-hover:-translate-y-0.5 group-hover:bg-[color-mix(in_srgb,var(--brand)_20%,transparent)] group-hover:shadow-soft motion-reduce:transition-none motion-reduce:group-hover:translate-y-0">
                      <Icon size={20} aria-hidden="true" />
                    </span>
                    <span className="text-[11px] font-medium leading-none">{label}</span>
                  </a>
                ))}
              </div>
              {shareError && <p role="alert" className="mt-3 text-xs text-error">{shareError}</p>}
            </div>,
            document.body,
          )}
        </div>
      </div>
      <h1 className="w-full min-w-0 max-w-full break-words font-display text-3xl font-bold leading-tight text-text [overflow-wrap:anywhere] sm:text-4xl lg:text-5xl">
        {product.name}
      </h1>
      <span className="sr-only" aria-live="polite">
        {copied === "product-link" ? "Product link copied." : copyError ? "Could not copy the product link." : ""}
      </span>
      {copyError && <p role="alert" className="mt-1 text-xs text-error">Could not copy the link. Please copy it from the address bar.</p>}

      {/* price */}
      <div className="mt-2.5 flex flex-wrap items-baseline gap-x-3 gap-y-1" aria-live="polite">
        <span className="text-3xl font-semibold tabular-nums text-text">
          {displayPrice}
        </span>
        {hasDiscount && (
          <>
            <span className="text-lg tabular-nums text-muted line-through">
              {money(totalOriginal)}
            </span>
            <span className="rounded bg-accent px-2 py-0.5 text-sm font-semibold text-on-accent">
              {percent}% off
            </span>
            {pricing.sale?.name && (
              <span className="rounded bg-accent-soft px-2 py-0.5 text-sm font-medium text-accent">
                {pricing.sale.name}
              </span>
            )}
          </>
        )}
      </div>
      {hasDiscount && (
        <p className="mt-1 text-sm text-muted">
          You save {money(totalSavings)}
        </p>
      )}
      {qty > 1 && <p className="mt-1 text-xs text-muted">Total for {qty} items</p>}
      {/* on phones the timer lives in the fixed buy bar at the bottom */}
      {pricing.sale && (
        <SaleTimer sale={pricing.sale} onExpire={refreshPricing} className="mt-3 hidden md:flex" />
      )}

      {/* stock */}
      <p
        role="status"
        className={`mt-3 inline-flex items-center gap-2 self-start rounded-full border border-border bg-surface px-3 py-1 text-sm font-medium ${
          !inStock
            ? "text-error"
            : lowStock
              ? "text-warning"
              : "text-success"
        }`}
      >
        <span aria-hidden="true" className={`size-2 rounded-full bg-current ${lowStock ? "animate-pulse" : ""}`} />
        {!inStock
          ? "Out of stock"
          : product.isCustom === true
          ? "Made to order"
          : stockCount
            ? `${lowStock ? "Only " : ""}${stockCount} left in stock`
            : "In stock"}
      </p>

      {/* extra details: size, color, ... */}
      <ProductAttributes
        product={product}
        selectedAttributes={selectedAttributes}
        onSelectAttribute={(name, value) => setSelectedAttributes((current) => ({ ...current, [name]: value }))}
      />

      {/* buy box */}
      {product.isCustom === true ? (
        <button type="button" onClick={openCustomOrder} disabled={!inStock} className="mt-3 hidden h-12 w-full rounded-md bg-accent px-6 font-semibold text-on-accent transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent md:block">
          {inStock ? "Customize" : "Out of stock"}
        </button>
      ) : (
      <>
      <div className="mt-3 hidden flex-wrap items-stretch gap-3 md:flex">
        {!needsDesign && (
        <div
          className="flex items-center rounded-md border border-border bg-surface"
          role="group"
          aria-label="Quantity"
        >
          <button
            type="button"
            onClick={() => step(-1)}
            disabled={!inStock || qty <= 1}
            aria-label="Decrease quantity"
            className="h-12 w-11 text-xl text-text disabled:opacity-40"
          >
            −
          </button>
          <span className="w-10 text-center tabular-nums text-text" aria-live="polite">
            {qty}
          </span>
          <button
            type="button"
            onClick={() => step(1)}
            disabled={!inStock || qty >= maxQty}
            aria-label="Increase quantity"
            className="h-12 w-11 text-xl text-text disabled:opacity-40"
          >
            +
          </button>
        </div>
        )}

        <button
          type="button"
          onClick={handleWish}
          aria-pressed={wished}
          aria-label={wished ? "Remove from wishlist" : "Save to wishlist"}
          className="flex h-12 w-12 items-center justify-center rounded-md border border-border text-text transition hover:border-accent hover:text-accent"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill={wished ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z" />
          </svg>
        </button>
        <div className="flex min-w-0 flex-1 gap-2">
          <button
            type="button"
            onClick={handleAdd}
            disabled={!inStock || atLimit || updating}
            aria-label={!inStock ? "Out of stock" : atLimit ? "Maximum in your cart" : updating ? "Adding to cart" : added ? "Added to cart" : "Add to cart"}
            className="inline-flex h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-md bg-brown px-2 font-semibold text-on-brown transition hover:bg-brown-hover disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:h-12 sm:px-4"
          >
            <ShoppingCart size={18} aria-hidden="true" />
            <span className="hidden sm:inline">
              {!inStock ? "Out of stock" : atLimit ? "Maximum in your cart" : updating ? "Adding..." : added ? "Added to cart" : "Add to cart"}
            </span>
          </button>
        </div>

      </div>

      <button
        type="button"
        onClick={openCheckout}
        disabled={!inStock || qty > room}
        className="mt-3 hidden h-12 w-full rounded-md bg-accent px-6 font-semibold text-on-accent transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent md:block"
      >
        {!inStock ? "Out of stock" : `Buy now · ${money(totalPrice)}`}
      </button>
      </>
      )}

      {/* mobile buy bar: it stays hidden after reviews are reached until the user scrolls above them */}
      <div
        aria-hidden={reviewsReached}
        inert={reviewsReached}
        className={`fixed inset-x-0 bottom-0 z-[45] rounded-t-2xl border-t border-border bg-surface/95 px-3 pt-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] shadow-[0_-10px_30px_rgba(0,0,0,0.14)] backdrop-blur transition-transform duration-300 ease-out motion-reduce:transition-none md:hidden ${
          reviewsReached ? "pointer-events-none translate-y-full" : "translate-y-0"
        }`}
      >
        <div className="mx-auto flex w-full max-w-lg flex-col gap-2">
          {/* row 0: sale price + original price (struck through) on the left, live countdown on the right */}
          {pricing.sale && (
            <SaleTimer
              sale={pricing.sale}
              onExpire={refreshPricing}
              size="sm"
              discountLabel={hasDiscount && (
                <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] font-semibold leading-none text-on-accent">
                  {percent}% off
                </span>
              )}
              lead={
                <div className="flex min-w-0 flex-col items-start">
                  {hasDiscount && (
                    <div className="mb-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs">
                      <span className="tabular-nums text-muted line-through">{money(totalOriginal)}</span>
                    </div>
                  )}
                  <div className="truncate text-2xl font-bold tabular-nums text-text">{money(totalPrice)}</div>
                </div>
              }
            />
          )}
          {/* row 1: quantity + wishlist + add to cart (the last item always stretches to fill the row) */}
          <div className="flex items-stretch gap-2">
            {product.isCustom !== true && !needsDesign && (
              <div className="flex h-11 shrink-0 items-center rounded-lg border border-border bg-bg" role="group" aria-label="Quantity">
                <button
                  type="button"
                  onClick={() => step(-1)}
                  disabled={!inStock || qty <= 1}
                  aria-label="Decrease quantity"
                  className="h-full w-9 text-lg text-text transition-colors active:bg-surface-alt disabled:opacity-40"
                >
                  −
                </button>
                <span className="w-7 text-center text-sm font-semibold tabular-nums text-text" aria-live="polite">
                  {qty}
                </span>
                <button
                  type="button"
                  onClick={() => step(1)}
                  disabled={!inStock || qty >= maxQty}
                  aria-label="Increase quantity"
                  className="h-full w-9 text-lg text-text transition-colors active:bg-surface-alt disabled:opacity-40"
                >
                  +
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={handleWish}
              aria-pressed={wished}
              aria-label={wished ? "Remove from wishlist" : "Save to wishlist"}
              className={`inline-flex h-11 items-center justify-center gap-2 rounded-lg border text-sm font-semibold transition-all duration-200 active:scale-95 motion-reduce:transition-none ${
                product.isCustom === true ? "min-w-0 flex-1 px-3" : "w-11 shrink-0"
              } ${
                wished
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-border bg-bg text-text hover:border-accent hover:text-accent"
              }`}
            >
              <Heart size={19} fill={wished ? "currentColor" : "none"} aria-hidden="true" />
              {product.isCustom === true && <span className="truncate">{wished ? "Saved to wishlist" : "Save to wishlist"}</span>}
            </button>
            {product.isCustom !== true && (
              <button
                type="button"
                onClick={handleAdd}
                disabled={!inStock || atLimit || updating}
                aria-label={!inStock ? "Out of stock" : atLimit ? "Maximum in your cart" : updating ? "Adding to cart" : added ? "Added to cart" : "Add to cart"}
                className="inline-flex h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-lg bg-brown px-3 text-sm font-semibold text-on-brown transition-all duration-200 hover:bg-brown-hover active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
              >
                {added ? <Check size={18} aria-hidden="true" /> : <ShoppingCart size={18} aria-hidden="true" />}
                <span className="truncate">
                  {!inStock ? "Out of stock" : atLimit ? "Max in cart" : updating ? "Adding…" : added ? "Added" : "Add to cart"}
                </span>
              </button>
            )}
          </div>
          {/* row 2: one full-width button with the price */}
          <button
            type="button"
            onClick={product.isCustom === true ? openCustomOrder : openCheckout}
            disabled={!inStock || (product.isCustom !== true && qty > room)}
            className="h-12 w-full min-w-0 truncate rounded-lg bg-accent px-3 text-sm font-semibold tabular-nums text-on-accent transition-all duration-200 hover:bg-accent-hover active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            {product.isCustom === true
              ? (inStock ? "Customize" : "Out of stock")
              : !inStock
                ? "Out of stock"
                : `Buy now · ${money(totalPrice)}`}
          </button>
        </div>
      </div>

      <DeliveryInfo product={product} />

      {product.isCustom !== true && inCart > 0 && (
        <p className="mt-3 text-sm text-muted">
          {inCart} in your cart
        </p>
      )}
      {product.isCustom !== true && cartError && (
        <p role="alert" className="mt-3 text-sm text-error">
          {cartError}
        </p>
      )}

      {/* description */}
      {product.description && (
        <section className="mt-6 border-t border-border pt-5" aria-labelledby="product-description-heading">
          <SectionTitle id="product-description-heading" eyebrow="The story">
            About this product
          </SectionTitle>
          <ExpandableDescription text={product.description} />
        </section>
      )}

      {/* product categories */}
      {categories.length > 0 && (
        <section className="mt-6 border-t border-border pt-5" aria-labelledby="product-details-heading">
          <SectionTitle id="product-details-heading" eyebrow="At a glance">
            Product details
          </SectionTitle>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
            {categories.map(({ label, value, to }) => {
              const DetailIcon = DETAIL_ICONS[label] || Tag;
              return (
                <Link
                  key={label}
                  to={to}
                  className="group flex items-center gap-3 rounded-2xl border border-border bg-surface p-3 shadow-soft transition-all duration-200 hover:-translate-y-0.5 hover:border-accent/50 hover:bg-accent-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none motion-reduce:hover:translate-y-0"
                >
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent transition-colors group-hover:bg-accent group-hover:text-on-accent">
                    <DetailIcon size={20} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">{label}</span>
                    <span className="mt-0.5 block break-words font-medium text-text">{value}</span>
                  </span>
                  <ArrowUpRight
                    size={18}
                    className="shrink-0 text-muted opacity-60 transition-all duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-accent group-hover:opacity-100"
                    aria-hidden="true"
                  />
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* tags */}
      {product.tags?.length > 0 && (
        <section className="mt-6 border-t border-border pt-5" aria-labelledby="product-keywords-heading">
          <SectionTitle id="product-keywords-heading" eyebrow="Keep exploring">
            Explore by keyword
          </SectionTitle>
          <TagList tags={product.tags} />
        </section>
      )}
      <ProductCheckoutDrawer
        key={checkoutSession}
        mounted={checkoutMounted}
        open={checkoutOpen}
        onClose={closeCheckout}
        onPlaced={(order) => {
          closeCheckout();
          window.setTimeout(() => {
            navigate(PATHS.user.orders(order?.username || account?.username || authProfile?.username), { replace: true });
          }, 320);
        }}
        product={product}
        quantity={qty}
        designs={draftPicks}
        attributeSelections={selectedOptionDetails}
        sizePriceDifference={sizePriceDifference}
        account={account || authProfile}
      />
      {chooser.element}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* related                                                             */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* description (formatted, with See more / See less)                   */
/* ------------------------------------------------------------------ */

const DESC_COLLAPSED_PX = 168;

function ExpandableDescription({ text }) {
  const blocks = useMemo(() => formatDescription(text), [text]);
  const regionId = useId();
  const wrapRef = useRef(null);
  const innerRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [fullHeight, setFullHeight] = useState(DESC_COLLAPSED_PX);
  const [overflowing, setOverflowing] = useState(false);

  // measure the real height of the text, and again whenever it reflows (rotation, resize)
  useLayoutEffect(() => {
    const el = innerRef.current;
    if (!el) return undefined;
    const measure = () => {
      setFullHeight(el.offsetHeight);
      setOverflowing(el.offsetHeight > DESC_COLLAPSED_PX + 40);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [blocks]);

  const toggle = () => {
    if (open && wrapRef.current && wrapRef.current.getBoundingClientRect().top < 0) {
      wrapRef.current.scrollIntoView({ block: "start", behavior: "smooth" });
    }
    setOpen((value) => !value);
  };

  const collapsed = overflowing && !open;

  return (
    <div ref={wrapRef} className="mt-3 scroll-mt-4">
      <div
        id={regionId}
        className="relative overflow-hidden transition-[max-height] duration-300 ease-out motion-reduce:transition-none"
        style={{ maxHeight: overflowing ? (open ? fullHeight : DESC_COLLAPSED_PX) : undefined }}
      >
        <div ref={innerRef} className="max-w-prose space-y-3 break-words [overflow-wrap:anywhere]">
          {blocks.map((block, i) => {
            if (block.type === "h") {
              return (
                <h3 key={i} className="pt-1 text-xs font-semibold uppercase tracking-[0.14em] text-text">
                  {block.text}
                </h3>
              );
            }
            if (block.type === "list") {
              const List = block.ordered ? "ol" : "ul";
              return (
                <List key={i} className="space-y-1.5">
                  {block.items.map((item, j) => (
                    <li key={j} className="flex gap-2.5 text-[15px] leading-6 text-muted">
                      {block.ordered ? (
                        <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-accent-soft text-[11px] font-semibold text-accent">
                          {j + 1}
                        </span>
                      ) : (
                        <span aria-hidden="true" className="mt-2.5 size-1.5 shrink-0 rounded-full bg-accent" />
                      )}
                      <span className="min-w-0">{item}</span>
                    </li>
                  ))}
                </List>
              );
            }
            if (block.type === "kv") {
              return (
                <dl key={i} className="overflow-hidden rounded-xl border border-border bg-surface">
                  {block.rows.map((row, j) => (
                    <div
                      key={j}
                      className="grid grid-cols-[minmax(5.5rem,36%)_minmax(0,1fr)] gap-x-3 border-b border-border/70 px-3 py-2 text-sm last:border-b-0"
                    >
                      <dt className="font-medium text-muted">{row.label}</dt>
                      <dd className="text-text">{row.value}</dd>
                    </div>
                  ))}
                </dl>
              );
            }
            return (
              <p key={i} className="text-[15px] leading-7 text-muted sm:text-base sm:leading-7">
                {block.text}
              </p>
            );
          })}
        </div>
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-bg to-transparent transition-opacity duration-300 ${
            collapsed ? "opacity-100" : "opacity-0"
          }`}
        />
      </div>
      {overflowing && (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-controls={regionId}
          className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 py-1.5 text-sm font-medium text-accent transition-colors hover:border-accent/60 hover:bg-accent-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {open ? "See less" : "See more"}
          <ChevronDown size={16} aria-hidden="true" className={`transition-transform duration-300 motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
        </button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* delivery & payment details                                         */
/* ------------------------------------------------------------------ */

function DeliveryInfo({ product }) {
  const has = (v) => v != null && String(v).trim() !== "";
  const charges = has(product.deliveryCharges) ? Number(product.deliveryCharges) : null;
  const advance = Number(product.priceAdvance) || 0;
  const cod = Number(product.priceCOD) || 0;
  const sold = Number(product.sold) || 0;

  const rows = [
    has(product.deliveryTime) && {
      Icon: Clock,
      label: "Delivery time",
      value: /^\d+$/.test(String(product.deliveryTime))
        ? `${product.deliveryTime} ${Number(product.deliveryTime) === 1 ? "day" : "days"}`
        : String(product.deliveryTime),
    },
    has(product.deliveryFrom) && { Icon: Package, label: "Ships from", value: String(product.deliveryFrom) },
    charges != null && Number.isFinite(charges) && {
      Icon: Truck,
      label: "Delivery charges",
      value: charges > 0 ? money(charges) : "Free",
    },
    advance > 0 && { Icon: Wallet, label: "Advance payment", value: money(advance) },
    cod > 0 && { Icon: Banknote, label: "Cash on delivery price", value: money(cod) },
    product.isCustom !== true && sold > 0 && { Icon: Flame, label: "Sold so far", value: sold.toLocaleString("en-PK") },
  ].filter(Boolean);

  const instructions = product.isCustom === true && has(product.customDetails) ? String(product.customDetails) : "";
  if (!rows.length && !instructions) return null;

  return (
    <section className="mt-4" aria-labelledby="product-delivery-heading">
      <div className="flex items-center justify-between gap-3">
        <h2 id="product-delivery-heading" className="text-sm font-semibold text-text">
          {rows.length ? "Delivery & payment" : "Order instructions"}
        </h2>
        {rows.length > 0 && <DeliveryArt decorative className="h-11 w-auto shrink-0 sm:h-12" />}
      </div>
      {rows.length > 0 && (
        <ul className="mt-1.5 grid grid-cols-2 gap-2">
          {rows.map(({ Icon, label, value }) => (
            <li
              key={label}
              className="flex min-w-0 items-center gap-2.5 rounded-xl border border-border bg-surface px-2.5 py-2 [&:last-child:nth-child(odd)]:col-span-2"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
                <Icon size={18} aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">{label}</span>
                <span className="block break-words text-sm font-medium leading-snug text-text">{value}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {instructions && (
        <p className={`mt-2 whitespace-pre-line break-words rounded-lg border-l-2 border-accent bg-accent-soft/60 px-3 py-2 text-sm leading-6 text-text [overflow-wrap:anywhere]`}>
          {instructions}
        </p>
      )}
    </section>
  );
}

// One related product, with the same cart / wishlist buttons as the shop grid.
function RelatedCard({ product, index }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const wished = useSelector(useMemo(() => selectIsWished(product.$id), [product.$id]));
  const lines = useSelector(selectCartLines);
  const updating = useSelector(selectCartUpdating);
  const inCart = lines.some((l) => l.productId === product.$id);

  return (
    <ProductCard
      product={product}
      index={index}
      inCart={inCart}
      inWishlist={wished}
      cartBusy={Boolean(updating)}
      onAddToCart={(p) => dispatch(addToCart({ productId: p.$id, quantity: 1, toast: true }))}
      onToggleWishlist={(p) => dispatch(toggleWishlist({ productId: p.$id }))}
      onCustomize={(p) => navigate(PATHS.customize(p.slug))}
    />
  );
}

function Related({ items }) {
  const uniqueItems = [...new Map(items.map((item) => [item.$id, item])).values()];
  return (
    <section className="mt-10" aria-labelledby="related-heading">
      <h2
        id="related-heading"
        className="font-display text-2xl font-bold text-text sm:text-3xl"
      >
        More from this category
      </h2>
      <ul className="mt-4 grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
        {uniqueItems.map((p, i) => (
          <RelatedCard key={p.$id} product={p} index={i} />
        ))}
      </ul>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* loading + not found                                                 */
/* ------------------------------------------------------------------ */

function PageSkeleton() {
  const block = "animate-pulse rounded bg-surface-alt";
  return (
    <main
      className="mx-auto w-full max-w-6xl px-4 pb-20 pt-6 sm:px-6 lg:px-8"
      aria-busy="true"
      aria-label="Loading product"
    >
      <div className={`h-4 w-64 ${block}`} />
      <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-[1.1fr_1fr] lg:gap-14">
        <div className={`aspect-[4/5] w-full ${block}`} />
        <div className="space-y-4">
          <div className={`h-12 w-3/4 ${block}`} />
          <div className={`h-8 w-1/3 ${block}`} />
          <div className={`h-12 w-full ${block}`} />
          <div className={`h-24 w-full ${block}`} />
        </div>
      </div>
    </main>
  );
}

function NotFound({ message }) {
  return (
    <main className="mx-auto flex min-h-[50vh] w-full max-w-xl flex-col items-center justify-center px-4 py-10 text-center">
      <PageArt name="noProducts" size="md" decorative className="mb-5" />
      <h1 className="font-display text-4xl font-bold text-text">
        We couldn't find that product
      </h1>
      <p className="mt-3 text-muted">
        {message || "It may have been removed, or the link may be wrong."}
      </p>
      <Link
        to={PATHS.products}
        className="mt-6 rounded-md bg-brown px-6 py-3 font-semibold text-on-brown hover:bg-brown-hover"
      >
        Browse all products
      </Link>
    </main>
  );
}