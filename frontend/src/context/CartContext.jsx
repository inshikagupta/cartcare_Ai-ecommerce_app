import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from './AuthContext';

const CartContext = createContext(null);
const MAX_PER_PRODUCT = 10;

/**
 * Shopping cart kept in localStorage, per signed-in user. Prices here are for
 * DISPLAY only — at checkout the server reads current prices from the
 * database, so a tampered cart can never change what is charged.
 */
export function CartProvider({ children }) {
  const { user } = useAuth();
  const storageKey = user ? `cart:${user.id}` : null;
  const [items, setItems] = useState([]);

  useEffect(() => {
    if (!storageKey) return setItems([]);
    try {
      setItems(JSON.parse(localStorage.getItem(storageKey)) || []);
    } catch {
      setItems([]);
    }
    return undefined;
  }, [storageKey]);

  useEffect(() => {
    if (storageKey) localStorage.setItem(storageKey, JSON.stringify(items));
  }, [items, storageKey]);

  const add = useCallback((product, quantity = 1) => {
    setItems((current) => {
      const existing = current.find((i) => i.productId === product.id);
      const limit = Math.min(MAX_PER_PRODUCT, product.stock);
      if (existing) {
        return current.map((i) => (i.productId === product.id ? { ...i, quantity: Math.min(limit, i.quantity + quantity), stock: product.stock } : i));
      }
      return [...current, {
        productId: product.id, name: product.name, category: product.category, categoryName: product.categoryName,
        imageUrl: product.imageUrl || null, pricePaise: product.pricePaise, stock: product.stock, quantity: Math.min(limit, quantity),
      }];
    });
  }, []);

  const setQuantity = useCallback((productId, quantity) => {
    setItems((current) => current.map((i) => (i.productId === productId ? { ...i, quantity: Math.max(1, Math.min(quantity, MAX_PER_PRODUCT, i.stock)) } : i)));
  }, []);

  const remove = useCallback((productId) => setItems((current) => current.filter((i) => i.productId !== productId)), []);
  const clear = useCallback(() => setItems([]), []);

  const value = useMemo(
    () => ({
      items,
      count: items.reduce((n, i) => n + i.quantity, 0),
      estimatedTotalPaise: items.reduce((sum, i) => sum + i.pricePaise * i.quantity, 0),
      add,
      setQuantity,
      remove,
      clear,
      maxPerProduct: MAX_PER_PRODUCT,
    }),
    [items, add, setQuantity, remove, clear]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) throw new Error('useCart must be used inside <CartProvider>');
  return context;
}
