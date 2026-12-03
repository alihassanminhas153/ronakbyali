const toTime = (value) => (value == null || value === '' ? Number.NaN : new Date(value).getTime());

// The window a sale is in right now. For a normal sale it is just startsAt / endsAt.
// For an auto-renew sale that has expired, the window moves forward by the sale's own length
// (10 Nov - 10 Dec -> 10 Dec - 9 Jan -> ...), skipping any periods that were missed.
// `cycles` is how many times it moved (0 = unchanged). Nothing is saved here, it is pure maths,
// so every visitor sees the right state without needing write access.
export function getSaleWindow(sale, now = new Date()) {
    const base = { startsAt: sale?.startsAt, endsAt: sale?.endsAt, cycles: 0 };
    if (!sale?.autoRenew) return base;

    const start = toTime(sale.startsAt);
    const end = toTime(sale.endsAt);
    const current = toTime(now);
    if (![start, end, current].every(Number.isFinite) || end <= start || current < end) return base;

    const length = end - start;
    const cycles = Math.floor((current - start) / length);
    return {
        startsAt: new Date(start + cycles * length).toISOString(),
        endsAt: new Date(start + (cycles + 1) * length).toISOString(),
        cycles,
    };
}

export function getSaleStatus(sale, now = new Date()) {
    if (!sale) return 'ended';

    const { startsAt: windowStart, endsAt: windowEnd } = getSaleWindow(sale, now);
    const currentTime = toTime(now);
    const startsAt = toTime(windowStart);
    const endsAt = toTime(windowEnd);
    if (![currentTime, startsAt, endsAt].every(Number.isFinite) || endsAt <= startsAt) {
        return 'ended';
    }
    if (currentTime < startsAt) return 'upcoming';
    if (currentTime >= endsAt) return 'ended';
    return 'active';
}

// A product can belong to several sales: `saleIds` (array) plus the older single `saleId`.
export function getProductSaleIds(product) {
    const list = Array.isArray(product?.saleIds) ? product.saleIds : [];
    return [...new Set([product?.saleId, ...list].filter((id) => typeof id === 'string' && id))];
}

// Of the product's sales that are running right now, the one with the highest discount
// (a tie goes to the one that ends later).
export function pickBestSale(product, sales, now = new Date()) {
    const ids = new Set(getProductSaleIds(product));
    return (sales || [])
        .filter((sale) => sale && ids.has(sale.$id) && getSaleStatus(sale, now) === 'active')
        .sort((a, b) =>
            (Number(b.discountPercentage) || 0) - (Number(a.discountPercentage) || 0)
            || toTime(getSaleWindow(b, now).endsAt) - toTime(getSaleWindow(a, now).endsAt))[0] || null;
}

// The fields to save on a product after its list of sales changed (used by the sale form and
// when a sale is deleted). `format` is productService.formatPrice.
export function buildProductSaleUpdate(product, saleIds, sales, format, now = new Date()) {
    const known = new Set((sales || []).map((sale) => sale.$id));
    const ids = [...new Set(saleIds)].filter((id) => known.has(id));
    const best = pickBestSale({ saleIds: ids }, sales, now);
    const original = Number(product?.originalPrice) || 0;
    const data = { saleIds: ids, saleId: best?.$id ?? ids[0] ?? null };

    if (best) {
        const percentage = Number(best.discountPercentage) || 0;
        const price = Math.round(original * (1 - percentage / 100));
        Object.assign(data, {
            discountName: best.name || null,
            discountPercentage: percentage,
            price,
            priceFormat: format(price),
        });
    } else if (getProductSaleIds(product).length) {
        // it was on a sale before and none is running now: back to the normal price
        Object.assign(data, {
            discountName: null,
            discountPercentage: 0,
            price: original,
            priceFormat: format(original),
        });
    }
    return data;
}

export function getEffectivePricing(product, sales, now = new Date()) {
    const originalPrice = Number(product?.originalPrice) || 0;
    const storedPrice = product?.price == null || product.price === '' ? Number.NaN : Number(product.price);
    const storedDiscount = Number(product?.discountPercentage) || 0;
    const sale = pickBestSale(product, sales, now);

    if (sale) {
        const discountPercentage = Number(sale.discountPercentage) || 0;
        return {
            price: Math.round(originalPrice * (1 - discountPercentage / 100)),
            originalPrice,
            discountPercentage,
            discountName: sale.name || null,
            sale,
        };
    }

    const fallbackDiscount = Number.isFinite(storedPrice) && storedDiscount === 0 && product?.price != null && product?.price !== ''
        ? 0
        : storedDiscount;
    const fallbackPrice = Number.isFinite(storedPrice)
        ? storedPrice
        : (fallbackDiscount > 0 ? Math.round(originalPrice * (1 - fallbackDiscount / 100)) : originalPrice);

    return {
        price: fallbackPrice,
        originalPrice,
        discountPercentage: fallbackDiscount,
        discountName: product?.discountName || null,
        sale: null,
    };
}