export function isProductOutOfStock(product) {
  if (product?.isCustom === true) return false;
  if (product?.status === 'outOfStock') return true;
  if (product?.remaining == null) return false;

  const remaining = Number(product.remaining);
  return !Number.isFinite(remaining) || remaining <= 0;
}
