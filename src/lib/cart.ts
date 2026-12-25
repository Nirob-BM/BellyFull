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
