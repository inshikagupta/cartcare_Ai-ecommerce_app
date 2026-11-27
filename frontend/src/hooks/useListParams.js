import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';

/**
 * List filters stored in the URL (?status=…&page=…) so they survive reloads
 * and can be shared. Changing any filter resets to page 1.
 */
export function useListParams(defaults = {}) {
  const [params, setParams] = useSearchParams();
  const get = (key) => params.get(key) ?? defaults[key] ?? '';

  const set = useCallback(
    (key, value) => {
      setParams((current) => {
        const next = new URLSearchParams(current);
        if (value === '' || value === null || value === undefined) next.delete(key);
        else next.set(key, String(value));
        if (key !== 'page') next.delete('page');
        return next;
      });
    },
    [setParams]
  );

  return { get, set, page: Number(params.get('page')) || 1, raw: params };
}

/** Value that only updates after `delay` ms without changes (search boxes). */
export function useDebounced(value, delay = 350) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}
