import axios from 'axios';

/**
 * Single Axios instance for the whole app.
 * - baseURL '/api' → same origin (Vite proxy in dev, nginx in Docker)
 * - withCredentials → browser sends the HttpOnly auth cookie
 * The frontend never reads or stores the JWT itself.
 */
const api = axios.create({
  baseURL: '/api',
  withCredentials: true,
  // AI replies can take a while (model + tools), so allow up to 60 s.
  timeout: 60000,
  headers: { 'Content-Type': 'application/json' },
});

// Called when a protected request returns 401 (session expired / logged out
// elsewhere). AuthContext registers the handler. /auth/* calls are excluded:
// a 401 from /auth/me or /auth/login is a normal "not logged in" answer.
let unauthorizedHandler = null;
export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}
/** For non-Axios requests (the streaming chat uses fetch). */
export function notifyUnauthorized() {
  if (unauthorizedHandler) unauthorizedHandler();
}

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const url = error.config?.url || '';
    if (error.response?.status === 401 && !url.startsWith('/auth/') && unauthorizedHandler) {
      unauthorizedHandler();
    }
    return Promise.reject(error);
  }
);

/**
 * Turns any Axios error into a message that is safe to show users.
 * Backend errors have the shape { error: { code, message, details, requestId } }.
 */
export function getErrorMessage(error, fallback = 'Something went wrong. Please try again.') {
  if (error?.response?.data?.error?.message) return error.response.data.error.message;
  if (error?.response?.status === 502 || error?.response?.status === 503) return 'The service is temporarily unavailable. Please try again shortly.';
  if (error?.code === 'ECONNABORTED') return 'The request timed out. Please try again.';
  if (error?.request && !error.response) return 'Cannot reach the server. Check your connection.';
  return fallback;
}

/** Backend error code, e.g. 'RETURN_WINDOW_EXPIRED' (or undefined). */
export function getErrorCode(error) {
  return error?.response?.data?.error?.code;
}

/** Field-level validation errors from the backend: { fieldName: message } */
export function getFieldErrors(error) {
  const details = error?.response?.data?.error?.details;
  if (!Array.isArray(details)) return {};
  return Object.fromEntries(details.filter((d) => d.field).map((d) => [d.field, d.message]));
}

export default api;
