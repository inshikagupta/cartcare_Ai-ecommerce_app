import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Check, Search, ShoppingBag, ShoppingCart } from 'lucide-react';
import { ProductImage } from '../../components/ProductImage';
import { useAsync, useDocumentTitle } from '../../hooks/useAsync';
import { useDebounced, useListParams } from '../../hooks/useListParams';
import { listProducts } from '../../api/products.api';
import { useCart } from '../../context/CartContext';
import { Badge, Button, EmptyState, ErrorState, Input, LinkButton, PageHeader, PageLoader, Pagination, Select } from '../../components/ui';
import { formatINR } from '../../utils/format';

const CATEGORIES = [
  ['electronics', 'Electronics'], ['apparel', 'Apparel & Footwear'], ['home', 'Home & Kitchen'],
  ['books', 'Books'], ['beauty', 'Beauty & Personal Care'], ['groceries', 'Groceries'],
].map(([value, label]) => ({ value, label }));

function ReturnInfo({ product }) {
  return product.isReturnable ? (
    <span className="text-xs text-emerald-700">{product.returnWindowDays}-day returns</span>
  ) : (
    <span className="text-xs text-slate-500">Non-returnable</span>
  );
}

function ProductCard({ product }) {
  const { add, items } = useCart();
  const [added, setAdded] = useState(false);
  const inCart = items.find((i) => i.productId === product.id)?.quantity || 0;
  const soldOut = product.stock === 0;
  const atLimit = inCart >= Math.min(10, product.stock);

  const onAdd = () => {
    add(product, 1);
    setAdded(true);
    setTimeout(() => setAdded(false), 1200);
  };

  return (
    <article className="group flex flex-col rounded-xl border border-slate-200 bg-white p-3 shadow-sm transition hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-md">
      <div className="relative mb-3">
        <ProductImage src={product.imageUrl} alt={product.name} category={product.category} size="card" />
        {soldOut && <span className="absolute left-2 top-2 rounded-full bg-slate-900/80 px-2 py-0.5 text-[11px] font-semibold text-white">Sold out</span>}
      </div>
      <p className="text-xs text-slate-500">{product.categoryName}</p>
      <h3 className="mt-0.5 line-clamp-2 font-medium text-slate-900">{product.name}</h3>
      {product.description && <p className="mt-1 line-clamp-2 text-xs text-slate-500">{product.description}</p>}
      <div className="mt-auto pt-3">
        <div className="flex items-baseline justify-between">
          <span className="text-lg font-semibold text-slate-900">{formatINR(product.pricePaise)}</span>
          <ReturnInfo product={product} />
        </div>
        <div className="mt-1 text-xs">
          {soldOut ? <Badge tone="red">Out of stock</Badge> : product.stock <= 5 ? <span className="text-amber-700">Only {product.stock} left</span> : <span className="text-slate-400">In stock</span>}
        </div>
        <Button className="mt-3 w-full" size="sm" variant={added ? 'success' : 'primary'} disabled={soldOut || atLimit} onClick={onAdd}>
          {added ? <><Check className="h-4 w-4" /> Added</> : <><ShoppingCart className="h-4 w-4" /> {atLimit && !soldOut ? 'Max in cart' : 'Add to cart'}</>}
        </Button>
        {inCart > 0 && <p className="mt-1 text-center text-xs text-slate-500">{inCart} in cart</p>}
      </div>
    </article>
  );
}

export default function Shop() {
  useDocumentTitle('Shop');
  const { count } = useCart();
  const { get, set, page } = useListParams();
  const [search, setSearch] = useState(get('q'));
  const q = useDebounced(search);
  useEffect(() => {
    if (q !== get('q')) set('q', q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const query = Object.fromEntries(Object.entries({ category: get('category'), q: get('q'), page, limit: 12 }).filter(([, v]) => v !== ''));
  const { status, data, error, reload } = useAsync(() => listProducts(query), [JSON.stringify(query)]);

  return (
    <>
      <PageHeader
        title="Shop"
        description="Place an order — you can then track it, get help and request returns."
        actions={<LinkButton to="/cart" variant={count ? 'primary' : 'secondary'}><ShoppingCart className="h-4 w-4" /> Cart{count ? ` (${count})` : ''}</LinkButton>}
      />
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="relative sm:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <Input aria-label="Search products" placeholder="Search products…" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
        <Select aria-label="Category" value={get('category')} onChange={(e) => set('category', e.target.value)} options={CATEGORIES} placeholder="All categories" />
      </div>

      {status === 'loading' && <PageLoader />}
      {status === 'error' && <ErrorState message={error} onRetry={reload} />}
      {status === 'success' && data.items.length === 0 && (
        <EmptyState
          icon={ShoppingBag}
          title={get('q') || get('category') ? 'No products match' : 'The shop is empty'}
          description={get('q') || get('category') ? 'Try another search or category.' : 'No products have been added yet. Please check back soon.'}
        />
      )}
      {status === 'success' && data.items.length > 0 && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {data.items.map((p) => <ProductCard key={p.id} product={p} />)}
          </div>
          <Pagination pagination={data.pagination} onPageChange={(p) => set('page', p)} />
        </>
      )}
      {count > 0 && (
        <Link to="/cart" className="fixed bottom-5 right-5 z-20 flex items-center gap-2 rounded-full bg-brand-600 px-5 py-3 text-sm font-semibold text-white shadow-lg hover:bg-brand-700 sm:hidden">
          <ShoppingCart className="h-4 w-4" /> View cart ({count})
        </Link>
      )}
    </>
  );
}
