import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { CartView, OrderPreview } from '../types';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';

interface CartContextValue {
  cart: CartView | null;
  loading: boolean;
  preview: OrderPreview | null;
  setPreview: (p: OrderPreview | null) => void;
  setCart: (c: CartView) => void;
  refreshCart: () => Promise<void>;
  updateQty: (dishId: string, quantity: number) => Promise<void>;
  removeItem: (dishId: string) => Promise<void>;
  clearCart: () => Promise<void>;
  requestPreview: () => Promise<OrderPreview | null>;
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [cart, setCart] = useState<CartView | null>(null);
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [loading, setLoading] = useState(false);

  const refreshCart = useCallback(async () => {
    if (!user) {
      setCart(null);
      return;
    }
    setLoading(true);
    try {
      const data = await api.getCart();
      setCart(data);
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void refreshCart();
  }, [refreshCart]);

  const updateQty = useCallback(
    async (dishId: string, quantity: number) => {
      try {
        const updated = await api.updateCartQuantity(dishId, quantity);
        setCart(updated);
        setPreview(null);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to update quantity', 'error');
      }
    },
    [showToast],
  );

  const removeItem = useCallback(
    async (dishId: string) => {
      try {
        const updated = await api.removeFromCart(dishId);
        setCart(updated);
        setPreview(null);
        showToast('Item removed from cart', 'info');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to remove item', 'error');
      }
    },
    [showToast],
  );

  const clearCart = useCallback(async () => {
    try {
      const updated = await api.clearCart();
      setCart(updated);
      setPreview(null);
      showToast('Cart cleared', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to clear cart', 'error');
    }
  }, [showToast]);

  const requestPreview = useCallback(async () => {
    try {
      const prev = await api.previewOrder();
      setPreview(prev);
      setCart(prev.cart);
      return prev;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not preview order', 'error');
      return null;
    }
  }, [showToast]);

  return (
    <CartContext.Provider
      value={{
        cart,
        loading,
        preview,
        setPreview,
        setCart,
        refreshCart,
        updateQty,
        removeItem,
        clearCart,
        requestPreview,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used within CartProvider');
  return ctx;
}
