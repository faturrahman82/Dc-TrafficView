const SECTIONS = ['system', 'cpu', 'memory', 'disk', 'diskio', 'network', 'connections', 'gpu', 'latency', 'app', 'health']

export function createHmonReader({ baseUrl, apiKey, fetchImpl = fetch, now = Date.now }) {
  const base = new URL(baseUrl)
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) throw new Error('Alamat server monitor harus HTTPS tanpa kredensial.')
  if (!apiKey || /[\r\n]/.test(apiKey)) throw new Error('Kunci server monitor tidak valid.')
  let cached, pending, retryAfter = 0
  async function read(path) {
    if (now() < retryAfter) throw Object.assign(new Error('Server monitor menolak permintaan. Periksa kunci atau tunggu sebelum mencoba lagi.'), { status: 502 })
    let response
    try {
      response = await fetchImpl(`${base.href.replace(/\/$/, '')}${path}`, { method: 'GET', headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(10000), redirect: 'error' })
    } catch { throw Object.assign(new Error('Server monitor belum dapat dihubungi.'), { status: 502 }) }
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) retryAfter = now() + 10 * 60_000
      if (response.status === 429) retryAfter = now() + Math.min(600_000, Math.max(60_000, (Number(response.headers?.get('retry-after')) || 60) * 1000))
      throw Object.assign(new Error(`Server monitor menolak permintaan (HTTP ${response.status}).`), { status: 502 })
    }
    let body
    try { body = await response.json() } catch { throw Object.assign(new Error('Respons server monitor tidak valid.'), { status: 502 }) }
    if (!body || body.success !== true || !body.data || typeof body.data !== 'object') throw Object.assign(new Error('Data server monitor belum tersedia.'), { status: 502 })
    return { data: body.data, generatedAt: body.meta?.generatedAt || null }
  }
  return {
    async getMetrics() {
      if (cached && now() - cached.time < 5000) return cached.value
      if (!pending) pending = read(`/metrics?sections=${SECTIONS.join(',')}`).then((value) => { cached = { time: now(), value }; return value }).finally(() => { pending = null })
      return pending
    },
    getHistory(minutes) {
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 60) throw new Error('Riwayat harus antara 1 sampai 60 menit.')
      return read(`/history?minutes=${minutes}`)
    },
    getBench() { return read('/bench') },
  }
}
