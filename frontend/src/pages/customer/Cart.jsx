import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Minus, Plus, ShieldCheck, ShoppingCart, Trash2 } from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { placeOrder } from '../../api/orders.api';
import { getErrorCode, getErrorMessage } from '../../api/client';
import { useDocumentTitle } from '../../hooks/useAsync';
import { Alert, Button, Card, EmptyState, Input, LinkButton, PageHeader } from '../../components/ui';
import { formatINR, newIdempotencyKey } from '../../utils/format';
import { ProductImage } from '../../components/ProductImage';

export default function Cart() {
  useDocumentTitle('Cart');
  const navigate = useNavigate();
  const { items, count, estimatedTotalPaise, setQuantity, remove, clear, maxPerProduct } = useCart();
  const [city, setCity] = useState('');
  const [cityError, setCityError] = useState('');
  const [error, setError] = useState('');
  const [placing, setPlacing] = useState(false);
  // One key per checkout attempt: a double click or a retry after a network
  // error re-sends the same key, so at most ONE order is created.
  const keyRef = useRef(newIdempotencyKey());

  const checkout = async (e) => {
    e.preventDefault();
    if (city.trim().length < 2) {
      setCityError('Enter the city to deliver to.');
      return;
    }
    setCityError('');
    setPlacing(true);
    setError('');
    try {
      const { order } = await placeOrder(
        { items: items.map((i) => ({ productId: i.productId, quantity: i.quantity })), shippingCity: city.trim() },
        keyRef.current
      );
      clear();
      keyRef.current = newIdempotencyKey();
      navigate(`/orders/${order.orderNumber}`, { state: { justPlaced: true } });
    } catch (err) {
      // Business errors (stock, unavailable product) created nothing → a fresh
      // key is safe after the customer adjusts the cart.
      if (['OUT_OF_STOCK', 'PRODUCT_UNAVAILABLE', 'QUANTITY_LIMIT'].includes(getErrorCode(err))) keyRef.current = newIdempotencyKey();
      setError(getErrorMessage(err, 'Could not place your order.'));
    } finally {
      setPlacing(false);
    }
  };

  if (items.length === 0) {
    return (
      <>
        <PageHeader title="Your cart" backTo="/shop" backLabel="Continue shopping" />
        <EmptyState icon={ShoppingCart} title="Your cart is empty" description="Browse the shop and add something you like." action={<LinkButton to="/shop">Go to shop</LinkButton>} />
      </>
    );
  }

  return (
    <>
      <PageHeader title="Your cart" description={`${count} item${count === 1 ? '' : 's'}`} backTo="/shop" backLabel="Continue shopping" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card bodyClassName="" className="lg:col-span-2">
          <ul className="divide-y divide-slate-100">
            {items.map((i) => (
              <li key={i.productId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div className="flex min-w-0 items-center gap-3">
                  <ProductImage src={i.imageUrl} alt={i.name} category={i.category} size="sm" />
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900">{i.name}</p>
                    <p className="text-xs text-slate-500">{i.categoryName} · {formatINR(i.pricePaise)} each</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="flex items-center rounded-lg border border-slate-300">
                    <button type="button" className="p-2 text-slate-600 hover:bg-slate-50 disabled:opacity-40" onClick={() => setQuantity(i.productId, i.quantity - 1)} disabled={i.quantity <= 1} aria-label={`Decrease ${i.name}`}><Minus className="h-3.5 w-3.5" /></button>
                    <span className="w-8 text-center text-sm" aria-label="Quantity">{i.quantity}</span>
                    <button type="button" className="p-2 text-slate-600 hover:bg-slate-50 disabled:opacity-40" onClick={() => setQuantity(i.productId, i.quantity + 1)} disabled={i.quantity >= Math.min(maxPerProduct, i.stock)} aria-label={`Increase ${i.name}`}><Plus className="h-3.5 w-3.5" /></button>
                  </div>
                  <span className="w-24 text-right font-medium text-slate-900">{formatINR(i.pricePaise * i.quantity)}</span>
                  <button type="button" onClick={() => remove(i.productId)} className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label={`Remove ${i.name}`}><Trash2 className="h-4 w-4" /></button>
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Checkout">
          <form onSubmit={checkout} noValidate className="space-y-4">
            {error && <Alert tone="error">{error}</Alert>}
            <div className="flex justify-between text-sm"><span className="text-slate-500">Estimated total</span><span className="text-lg font-semibold text-slate-900">{formatINR(estimatedTotalPaise)}</span></div>
            <p className="text-xs text-slate-500">The final price is confirmed by our system when you place the order.</p>
            <Input label="Deliver to (city)" value={city} onChange={(e) => setCity(e.target.value)} error={cityError} maxLength={80} placeholder="e.g. Bengaluru" required />
            <Button type="submit" className="w-full" loading={placing}>Place order</Button>
            <p className="flex items-start gap-1.5 text-xs text-slate-400"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Demo store: payment is simulated, no money is charged.</p>
          </form>
        </Card>
      </div>
    </>
  );
}
