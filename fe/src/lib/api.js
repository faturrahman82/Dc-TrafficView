export class ApiError extends Error {
  constructor(message, status) { super(message); this.name = 'ApiError'; this.status = status }
}

export async function api(path, options = {}) {
  const headers = new Headers(options.headers || {})
  if (options.body != null && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  const response = await fetch(path, { ...options, headers, credentials: 'include' })
  if (response.status === 204) return null
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiError(body.error || `Permintaan gagal (${response.status}).`, response.status)
  return body
}

export const jsonBody = (value) => JSON.stringify(value)
