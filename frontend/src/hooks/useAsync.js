import { useCallback, useEffect, useRef, useState } from 'react';
import { getErrorMessage } from '../api/client';

/**
 * Loads data and tracks loading / error / success.
 *
 *   const { status, data, error, reload } = useAsync(() => getOrder(ref), [ref]);
 *
 * - Ignores responses from outdated requests (e.g. fast page changes).
 * - reload({ silent: true }) refreshes without showing the loading state
 *   (used for polling).
 */
export function useAsync(asyncFn, deps = []) {
  const [state, setState] = useState({ status: 'loading', data: null, error: null });
  const latestRequest = useRef(0);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(asyncFn, deps);

  const reload = useCallback(
    async ({ silent = false } = {}) => {
      const requestId = ++latestRequest.current;
      if (!silent) setState((s) => ({ ...s, status: 'loading', error: null }));
      try {
        const data = await run();
        if (requestId === latestRequest.current) setState({ status: 'success', data, error: null });
        return data;
      } catch (err) {
        if (requestId === latestRequest.current) {
          // A failed silent refresh keeps showing the data we already have.
          setState((s) => (silent && s.data ? s : { status: 'error', data: s.data, error: getErrorMessage(err) }));
        }
        return undefined;
      }
    },
    [run]
  );

  useEffect(() => {
    reload();
  }, [reload]);

  const setData = useCallback((updater) => {
    setState((s) => ({ ...s, status: 'success', data: typeof updater === 'function' ? updater(s.data) : updater }));
  }, []);

  return { ...state, loading: state.status === 'loading', reload, setData };
}

export function useDocumentTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} · CartCare` : 'CartCare Support';
  }, [title]);
}
