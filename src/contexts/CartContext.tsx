import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';

import { sanitizeCart, clampCartQuantity, removeCartItem, updateCartQuantity, MAX_CART_ITEMS, type CartItem } from '@/lib/cart';

const STORAGE_KEY = 'bellyfull_cart_v1';
/** Saved carts expire instead of living in localStorage forever. */
const CART_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export type { CartItem };

interface CartContextType {
  items: CartItem[];
  /** False when the cart is full and the item was not added. */
  addItem: (item: Omit<CartItem, 'quantity'>, quantity?: number) => boolean;
  removeItem: (id: string) => void;
  updateQuantity: (id: string, quantity: number) => void;
  clearCart: () => void;
  /** Replace items with server-verified name/price (checkout price refresh). */
  syncItems: (items: CartItem[]) => void;
  totalItems: number;
  totalAmount: number;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

export const CartProvider = ({ children }: { children: ReactNode }) => {
  const [items, setItems] = useState<CartItem[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      // Current shape: { savedAt, items }. Legacy bare arrays are
      // migrated on the next write (effect below) with a fresh stamp.
      if (parsed && !Array.isArray(parsed) && typeof parsed === 'object') {
        const savedAt = Number((parsed as { savedAt?: unknown }).savedAt);
        if (!Number.isFinite(savedAt) || Date.now() - savedAt > CART_MAX_AGE_MS) {
          window.localStorage.removeItem(STORAGE_KEY);
          return [];
        }
        return sanitizeCart((parsed as { items?: unknown }).items);
      }
      return sanitizeCart(parsed);
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ savedAt: Date.now(), items }));
    } catch {
      /* storage unavailable (private mode) - cart stays in memory */
    }
  }, [items]);

  const addItem = (item: Omit<CartItem, 'quantity'>, quantity = 1): boolean => {
    const qty = clampCartQuantity(quantity);
    const existing = items.find(i => i.id === item.id);
    if (!existing && items.length >= MAX_CART_ITEMS) return false;
    setItems(prev => {
      const found = prev.find(i => i.id === item.id);
      if (found) {
        return prev.map(i =>
          i.id === item.id ? { ...i, ...item, quantity: clampCartQuantity(i.quantity + qty) } : i
        );
      }
      if (prev.length >= MAX_CART_ITEMS) return prev;
      return [...prev, { ...item, quantity: qty }];
    });
    return true;
  };

  const removeItem = (id: string) => {
    setItems(prev => removeCartItem(prev, id));
  };

  const updateQuantity = (id: string, quantity: number) => {
    setItems(prev => updateCartQuantity(prev, id, quantity));
  };

  const clearCart = () => setItems([]);
  const syncItems = (next: CartItem[]) => setItems(sanitizeCart(next));

  const totalItems = items.reduce((sum, item) => sum + item.quantity, 0);
  const totalAmount = items.reduce((sum, item) => sum + (item.price * item.quantity), 0);

  return (
    <CartContext.Provider value={{
      items,
      addItem,
      removeItem,
      updateQuantity,
      clearCart,
      syncItems,
      totalItems,
      totalAmount
    }}>
      {children}
    </CartContext.Provider>
  );
};

export const useCart = () => {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return context;
};
