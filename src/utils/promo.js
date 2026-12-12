// Works out what a coupon is worth for the current cart.
// Note: item.price already includes any custom tailoring fee.
export const evaluateCartPromo = (promo, items) => {
  if (!promo) return { valid: false, discount: 0, error: 'Invalid promotion code' };

  const lineTotal = (list) =>
    list.reduce((acc, item) => acc + Number(item.price || 0) * Number(item.quantity || 1), 0);

  let eligibleItems = items;
  if (promo.applicableType === 'category' && promo.applicableCategories?.length > 0) {
    const targetCats = promo.applicableCategories.map(c => c.trim().toLowerCase());
    eligibleItems = items.filter(item =>
      targetCats.includes((item.category || item.product?.category || '').trim().toLowerCase())
    );
    if (eligibleItems.length === 0) {
      return { valid: false, discount: 0, error: `Coupon "${promo.code}" is valid only on: ${promo.applicableCategories.join(', ')}` };
    }
  } else if (promo.applicableType === 'product' && promo.applicableProducts?.length > 0) {
    const targetIds = promo.applicableProducts.map(String);
    eligibleItems = items.filter(item =>
      targetIds.includes(String(item.productId || item.id || item.product?.id || ''))
    );
    if (eligibleItems.length === 0) {
      return { valid: false, discount: 0, error: `Coupon "${promo.code}" is valid only on selected outfits` };
    }
  }

  if (promo.minPurchase > 0 && lineTotal(items) < promo.minPurchase) {
    return {
      valid: false,
      discount: 0,
      error: `${promo.code} requires minimum purchase of ₹${promo.minPurchase.toLocaleString('en-IN')}`
    };
  }

  const eligibleSubtotal = lineTotal(eligibleItems);
  const discount = promo.type === 'percent'
    ? Math.round(eligibleSubtotal * (Number(promo.value) / 100))
    : Math.min(eligibleSubtotal, Number(promo.value));

  return { valid: true, discount, error: '' };
};

export const findPromo = (promosList, code) => {
  const wanted = (code || '').trim().toUpperCase();
  return wanted ? promosList.find(p => (p.code || '').toUpperCase() === wanted) : undefined;
};
