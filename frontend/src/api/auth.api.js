import api from './client';

export async function fetchMe() {
  const { data } = await api.get('/auth/me');
  return data.user;
}

/** portal: 'customer' | 'staff' — the backend rejects the wrong portal. */
export async function login({ email, password, portal = 'customer' }) {
  const { data } = await api.post('/auth/login', { email, password, portal });
  return data.user;
}

export async function register({ name, email, password }) {
  const { data } = await api.post('/auth/register', { name, email, password });
  return data.user;
}

export async function logout() {
  await api.post('/auth/logout');
}
