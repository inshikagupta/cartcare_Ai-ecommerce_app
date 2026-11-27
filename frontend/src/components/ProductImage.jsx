import { useEffect, useState } from 'react';
import { BookOpen, Home, Package, Shirt, Smartphone, Sparkles, Wheat } from 'lucide-react';

export const CATEGORY_ICONS = { electronics: Smartphone, apparel: Shirt, home: Home, books: BookOpen, beauty: Sparkles, groceries: Wheat };

const SIZES = {
  xs: 'h-10 w-10 rounded-md',
  sm: 'h-14 w-14 rounded-lg',
  md: 'h-20 w-20 rounded-lg',
  card: 'aspect-[4/3] w-full rounded-lg',
};
const ICON_SIZES = { xs: 'h-4 w-4', sm: 'h-6 w-6', md: 'h-8 w-8', card: 'h-12 w-12' };

/**
 * Product photo with a safe fallback:
 *  - only https URLs are stored (validated by the backend);
 *  - referrerPolicy="no-referrer" so image hosts don't learn which page asked;
 *  - lazy loading; if the image is missing or fails, the category icon shows.
 */
export function ProductImage({ src, alt, category, size = 'sm', className = '' }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const Icon = CATEGORY_ICONS[category] || Package;
  const box = `${SIZES[size]} shrink-0 overflow-hidden ${className}`;

  if (!src || failed) {
    return (
      <div className={`${box} flex items-center justify-center bg-gradient-to-br from-brand-50 to-emerald-50 text-brand-500`} role="img" aria-label={alt}>
        <Icon className={ICON_SIZES[size]} aria-hidden="true" />
      </div>
    );
  }
  return (
    <div className={`${box} bg-slate-100`}>
      <img src={src} alt={alt} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="h-full w-full object-cover" />
    </div>
  );
}
