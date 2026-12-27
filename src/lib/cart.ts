export interface CartItem {
  id: string;
  name: string;
  price: number;
  quantity: number;
  image_url?: string;
}

export const MAX_CART_ITEMS = 50;
export const MAX_ITEM_QUANTITY = 20;

const clampQuantity = (value: unknown): number | null => {
  const qty = Math.floor(Number(value));
  if (!Number.isFinite(qty) || qty < 1) return null;
  return Math.min(qty, MAX_ITEM_QUANTITY);
};

/**
 * Validate/sanitize cart data coming from localStorage (or anywhere
 * untrusted). Invalid rows are dropped, duplicates merged, quantity
 * capped — corrupt/old cart data can never break the UI or totals.
 */
export const sanitizeCart = (raw: unknown): CartItem[] => {
  if (!Array.isArray(raw)) return [];
  const merged = new Map<string, CartItem>();
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const id = typeof item.id === "string" ? item.id.trim() : "";
    const name = typeof item.name === "string" ? item.name.trim() : "";
    const price = Number(item.price);
    const quantity = clampQuantity(item.quantity);
    if (!id || !name || !Number.isFinite(price) || price < 0 || quantity === null) continue;
    const existing = merged.get(id);
    if (existing) {
      existing.quantity = Math.min(existing.quantity + quantity, MAX_ITEM_QUANTITY);
    } else if (merged.size < MAX_CART_ITEMS) {
      merged.set(id, {
        id,
        name,
        price,
        quantity,
        image_url: typeof item.image_url === "string" ? item.image_url : undefined,
      });
    }
  }
  return [...merged.values()];
};

export const clampCartQuantity = (quantity: number): number =>
  Math.min(Math.max(1, Math.floor(quantity) || 1), MAX_ITEM_QUANTITY);

/** Remove one line entirely (drawer/checkout remove button). */
export const removeCartItem = (items: CartItem[], id: string): CartItem[] =>
  items.filter((i) => i.id !== id);

/**
 * Set a line's quantity. <= 0 removes the line; values above the cap
 * clamp. The drawer disables its minus button at 1 so removal is
 * always the explicit remove action there.
 */
export const updateCartQuantity = (
  items: CartItem[],
  id: string,
  quantity: number,
): CartItem[] => {
  if (!Number.isFinite(quantity) || quantity <= 0) return removeCartItem(items, id);
  return items.map((i) =>
    i.id === id ? { ...i, quantity: clampCartQuantity(quantity) } : i,
  );
};
