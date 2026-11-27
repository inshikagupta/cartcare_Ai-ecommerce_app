import { useEffect, useState } from 'react';
import { Package, Pencil, Plus, Search } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useAsync, useDocumentTitle } from '../../hooks/useAsync';
import { useDebounced, useListParams } from '../../hooks/useListParams';
import { createProduct, listAdminProducts, updateProduct } from '../../api/admin.api';
import { getErrorMessage, getFieldErrors } from '../../api/client';
import { Alert, Badge, Button, Card, EmptyState, ErrorState, Input, Modal, PageHeader, PageLoader, Pagination, Select, Textarea } from '../../components/ui';
import { formatINR, paiseToRupees, rupeesToPaise } from '../../utils/format';
import { ProductImage } from '../../components/ProductImage';

const CATEGORIES = [
  ['electronics', 'Electronics'], ['apparel', 'Apparel & Footwear'], ['home', 'Home & Kitchen'],
  ['books', 'Books'], ['beauty', 'Beauty & Personal Care'], ['groceries', 'Groceries'],
].map(([value, label]) => ({ value, label }));

const EMPTY = { sku: '', name: '', description: '', category: '', price: '', stock: '', isActive: true, imageUrl: '' };

function ProductForm({ product, onClose, onSaved }) {
  const editing = Boolean(product);
  const [form, setForm] = useState(
    editing
      ? { sku: product.sku, name: product.name, description: product.description || '', category: product.category, price: String(paiseToRupees(product.pricePaise)), stock: String(product.stock), isActive: product.isActive, imageUrl: product.imageUrl || '' }
      : EMPTY
  );
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const update = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    const next = {};
    if (!editing && !/^[A-Za-z0-9-]{3,40}$/.test(form.sku.trim())) next.sku = '3–40 letters, digits or dashes';
    if (form.name.trim().length < 2) next.name = 'Enter a product name';
    if (!form.category) next.category = 'Choose a category';
    const pricePaise = rupeesToPaise(form.price);
    if (!pricePaise || pricePaise <= 0) next.price = 'Enter a price above ₹0';
    const stock = Number(form.stock);
    if (!Number.isInteger(stock) || stock < 0) next.stock = 'Enter a whole number (0 or more)';
    if (form.imageUrl.trim() && !/^https:\/\/\S+$/.test(form.imageUrl.trim())) next.imageUrl = 'Use an https:// image link (or leave empty)';
    setErrors(next);
    if (Object.keys(next).length) return;

    // An empty image URL means "no image" (the backend stores NULL).
    const body = { name: form.name.trim(), description: form.description.trim(), category: form.category, pricePaise, stock, isActive: form.isActive, imageUrl: form.imageUrl.trim() };
    setSaving(true);
    setError('');
    try {
      const saved = editing ? await updateProduct(product.id, body) : await createProduct({ ...body, sku: form.sku.trim() });
      onSaved(saved, editing);
      onClose();
    } catch (err) {
      const fields = getFieldErrors(err);
      setErrors({ ...fields, price: fields.pricePaise });
      setError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={saving ? () => {} : onClose}
      title={editing ? `Edit ${product.sku}` : 'Add product'}
      size="lg"
      footer={<><Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button><Button type="submit" form="product-form" loading={saving}>{editing ? 'Save changes' : 'Add product'}</Button></>}
    >
      <form id="product-form" onSubmit={submit} noValidate className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {error && <div className="sm:col-span-2"><Alert tone="error">{error}</Alert></div>}
        <Input label="SKU" value={form.sku} onChange={update('sku')} error={errors.sku} disabled={editing} hint={editing ? 'SKU cannot change (it identifies past orders)' : 'e.g. ELE-PHN-205'} required />
        <Select label="Category" value={form.category} onChange={update('category')} options={CATEGORIES} placeholder="Choose…" error={errors.category} hint="Sets the return policy" required />
        <div className="sm:col-span-2"><Input label="Name" value={form.name} onChange={update('name')} error={errors.name} maxLength={200} required /></div>
        <div className="sm:col-span-2"><Textarea label="Description" rows={2} value={form.description} onChange={update('description')} maxLength={2000} /></div>
        <Input label="Price (₹)" type="number" min="1" step="0.01" value={form.price} onChange={update('price')} error={errors.price} hint={editing ? 'Changes apply to new orders only' : undefined} required />
        <Input label="Stock" type="number" min="0" step="1" value={form.stock} onChange={update('stock')} error={errors.stock} required />
        <div className="flex items-end gap-3 sm:col-span-2">
          <div className="flex-1">
            <Input label="Image URL (optional)" type="url" value={form.imageUrl} onChange={update('imageUrl')} error={errors.imageUrl} maxLength={500}
              placeholder="https://…/product.jpg" hint="An https:// link to a product photo. Leave empty to show the category icon." />
          </div>
          <ProductImage src={/^https:\/\/\S+$/.test(form.imageUrl.trim()) ? form.imageUrl.trim() : null} alt="Preview" category={form.category} size="md" />
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
          <input type="checkbox" checked={form.isActive} onChange={update('isActive')} className="h-4 w-4 rounded border-slate-300 text-brand-600" />
          Active (visible in the shop)
        </label>
      </form>
    </Modal>
  );
}

export default function AdminProducts() {
  useDocumentTitle('Products');
  const { user } = useAuth();
  const isAdmin = user.role === 'admin';
  const { get, set, page } = useListParams();
  const [search, setSearch] = useState(get('q'));
  const q = useDebounced(search);
  const [editing, setEditing] = useState(null); // product | 'new' | null
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (q !== get('q')) set('q', q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const query = Object.fromEntries(Object.entries({ category: get('category'), q: get('q'), page, limit: 20 }).filter(([, v]) => v !== ''));
  const { status, data, error, reload } = useAsync(() => listAdminProducts(query), [JSON.stringify(query)]);

  return (
    <>
      <PageHeader
        title="Products"
        description={isAdmin ? 'The catalog customers order from. Prices are always taken from here at checkout.' : 'Catalog (view only — admins manage products).'}
        actions={isAdmin && <Button onClick={() => setEditing('new')}><Plus className="h-4 w-4" /> Add product</Button>}
      />
      {notice && <Alert tone="success" className="mb-4">{notice}</Alert>}
      <Card bodyClassName="">
        <div className="grid grid-cols-1 gap-3 border-b border-slate-100 p-4 sm:grid-cols-3">
          <div className="relative sm:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input aria-label="Search products" placeholder="Name or SKU…" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
          </div>
          <Select aria-label="Category" value={get('category')} onChange={(e) => set('category', e.target.value)} options={CATEGORIES} placeholder="All categories" />
        </div>
        {status === 'loading' && <PageLoader />}
        {status === 'error' && <div className="p-5"><ErrorState message={error} onRetry={reload} /></div>}
        {status === 'success' && data.items.length === 0 && (
          <div className="p-5">
            <EmptyState icon={Package} title={get('q') || get('category') ? 'No products match' : 'No products yet'}
              description={isAdmin ? 'Add your first product so customers can start ordering.' : 'An admin needs to add products.'}
              action={isAdmin && !get('q') && <Button onClick={() => setEditing('new')}><Plus className="h-4 w-4" /> Add product</Button>} />
          </div>
        )}
        {status === 'success' && data.items.length > 0 && (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr><th className="px-4 py-3 font-medium">Product</th><th className="px-4 py-3 font-medium">Category</th><th className="px-4 py-3 font-medium">Price</th><th className="px-4 py-3 font-medium">Stock</th><th className="px-4 py-3 font-medium">Status</th>{isAdmin && <th className="px-4 py-3" />}</tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.items.map((p) => (
                    <tr key={p.id} className={p.isActive ? '' : 'bg-slate-50/60 text-slate-500'}>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <ProductImage src={p.imageUrl} alt={p.name} category={p.category} size="xs" />
                          <div><span className="block font-medium text-slate-900">{p.name}</span><span className="font-mono text-xs text-slate-500">{p.sku}</span></div>
                        </div>
                      </td>
                      <td className="px-4 py-3"><span className="block">{p.categoryName}</span><span className="text-xs text-slate-500">{p.isReturnable ? `${p.returnWindowDays}-day returns` : 'Non-returnable'}</span></td>
                      <td className="px-4 py-3 font-medium">{formatINR(p.pricePaise)}</td>
                      <td className="px-4 py-3">{p.stock === 0 ? <Badge tone="red">Out of stock</Badge> : p.stock}</td>
                      <td className="px-4 py-3">{p.isActive ? <Badge tone="green">Active</Badge> : <Badge tone="gray">Hidden</Badge>}</td>
                      {isAdmin && (
                        <td className="px-4 py-3 text-right">
                          <Button size="sm" variant="secondary" onClick={() => setEditing(p)} aria-label={`Edit ${p.name}`}><Pencil className="h-3.5 w-3.5" /> Edit</Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="px-4 pb-4"><Pagination pagination={data.pagination} onPageChange={(p) => set('page', p)} /></div>
          </>
        )}
      </Card>

      {editing && (
        <ProductForm
          product={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(saved, wasEdit) => {
            setNotice(`${saved.name} ${wasEdit ? 'updated' : 'added'}.`);
            reload({ silent: true });
          }}
        />
      )}
    </>
  );
}
