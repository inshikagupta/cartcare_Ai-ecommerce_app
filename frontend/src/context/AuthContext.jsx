import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import * as authApi from '../api/auth.api';
import { getErrorMessage, setUnauthorizedHandler } from '../api/client';

const AuthContext = createContext(null);

// A boolean "this tab had a session" flag (never the token or user data), so
// a 401 after a page reload can be shown as "session expired" rather than
// treated like a first visit.
const SIGNED_IN_FLAG = 'cartcare:signedIn';
const wasSignedIn = () => {
  try {
    return sessionStorage.getItem(SIGNED_IN_FLAG) === '1';
  } catch {
    return false;
  }
};
const markSignedIn = (on) => {
  try {
    if (on) sessionStorage.setItem(SIGNED_IN_FLAG, '1');
    else sessionStorage.removeItem(SIGNED_IN_FLAG);
  } catch {
    /* storage unavailable (private mode) — the message is just less specific */
  }
};

/**
 * Holds the signed-in user for the UI. The source of truth is the HttpOnly
 * cookie + GET /api/auth/me — the role here is used ONLY to choose which
 * screens to show. Every API call is authorized again by the backend.
 */
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [initializing, setInitializing] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);
  // Set when the session could not be CHECKED (server/DB/network down) —
  // different from "not logged in". We must not log the user out for that.
  const [sessionCheckError, setSessionCheckError] = useState(null);

  const checkSession = useCallback(async () => {
    setInitializing(true);
    setSessionCheckError(null);
    try {
      setUser(await authApi.fetchMe());
      markSignedIn(true);
    } catch (err) {
      if (err.response?.status === 401) {
        // Signed in before (this tab) but rejected now → expired/revoked.
        if (wasSignedIn()) setSessionExpired(true);
        markSignedIn(false);
        setUser(null);
      } else {
        setSessionCheckError(getErrorMessage(err, 'We could not reach the service.'));
      }
    } finally {
      setInitializing(false);
    }
  }, []);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      markSignedIn(false);
      setUser(null);
      setSessionExpired(true);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const login = useCallback(async (credentials) => {
    const loggedIn = await authApi.login(credentials);
    markSignedIn(true);
    setUser(loggedIn);
    setSessionExpired(false);
    return loggedIn;
  }, []);

  const register = useCallback(async (details) => {
    const created = await authApi.register(details);
    markSignedIn(true);
    setUser(created);
    setSessionExpired(false);
    return created;
  }, []);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      markSignedIn(false); // an intentional logout is not an "expired session"
      setUser(null);
    }
  }, []);

  const value = useMemo(
    () => ({
      user,
      initializing,
      sessionExpired,
      sessionCheckError,
      retrySessionCheck: checkSession,
      isStaff: user?.role === 'agent' || user?.role === 'admin',
      login,
      register,
      logout,
    }),
    [user, initializing, sessionExpired, sessionCheckError, checkSession, login, register, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>');
  return context;
}

/** Where a user lands after login / when visiting "/". */
export const homePathFor = (user) => (!user ? '/login' : user.role === 'customer' ? '/dashboard' : '/admin');
