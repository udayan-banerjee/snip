// Records from the API: { id, url, shortCode, createdAt, updatedAt } (+ accessCount for stats)

export class ApiError extends Error {
  constructor(status, errors) {
    super(errors.join(', '));
    this.status = status;
    this.errors = errors;
  }
}

async function request(path, init = {}) {
  const res = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...init.headers },
  });
  if (res.status === 204) return undefined;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errors = Array.isArray(body.errors) ? body.errors : [`Request failed (${res.status})`];
    throw new ApiError(res.status, errors);
  }
  return body;
}

const path = (code) => `/shorten/${encodeURIComponent(code)}`;

export function createShortUrl(url, alias) {
  const body = alias ? { url, alias } : { url };
  return request('/shorten', { method: 'POST', body: JSON.stringify(body) });
}

export const resolveShortCode = (code) => request(path(code));
export const getStats = (code) => request(`${path(code)}/stats`);
export const updateShortUrl = (code, url) =>
  request(path(code), { method: 'PUT', body: JSON.stringify({ url }) });
export const deleteShortUrl = (code) => request(path(code), { method: 'DELETE' });
export const checkAlias = (alias, signal) =>
  request(`/aliases/${encodeURIComponent(alias)}`, { signal });
