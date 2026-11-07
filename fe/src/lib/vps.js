import { bytes, dateTime, num, rate } from './format'
export const measured = (v) => typeof v === 'number' && Number.isFinite(v) ? v : null
export const mbps = (v) => measured(v) == null ? null : v * 8 / 1e6
export const formatMbps = (v) => v == null ? '—' : `${num(v, 2)} Mbps`
export const rootVolume = (data) => data?.disk?.volumes?.find((v) => v.mount === '/') || data?.disk?.volumes?.[0]
export function uptime(v) {
  if (measured(v) == null) return '—'
  return `${Math.floor(v / 86400)} hari ${Math.floor(v % 86400 / 3600)} jam ${Math.floor(v % 3600 / 60)} menit`
}
export function sampledTime(v) { const t = Date.parse(v); return Number.isFinite(t) ? dateTime(t) : 'Belum dilaporkan' }
export const healthLabel = (v) => ({ ok: 'Normal', warning: 'Peringatan', critical: 'Kritis' }[v] || 'Belum diketahui')
export function prepareVpsHistory(points = [], intervalSeconds = 5) {
  const entries = new Map()
  for (const p of Array.isArray(points) ? points : []) {
    const t = measured(p.t) ?? Date.parse(p.time)
    if (!Number.isFinite(t)) continue
    entries.set(t, { t, cpu: measured(p.cpu), ram: measured(p.memPct), rx: mbps(p.rxBps), tx: mbps(p.txBps), read: measured(p.diskReadBps) == null ? null : p.diskReadBps / 1048576, write: measured(p.diskWriteBps) == null ? null : p.diskWriteBps / 1048576 })
  }
  const sorted = [...entries.values()].sort((a, b) => a.t - b.t), result = []
  const interval = Math.max(1, Number(intervalSeconds) || 5) * 1000
  sorted.forEach((p, i) => {
    if (i && p.t - sorted[i - 1].t > interval * 1.5) result.push({ t: sorted[i - 1].t + interval, cpu: null, ram: null, rx: null, tx: null, read: null, write: null })
    result.push(p)
  })
  return result
}
export function detailValue(key, value) {
  if (value == null) return 'Belum tersedia'
  if (typeof value === 'boolean') return value ? 'Ya' : 'Tidak'
  if (/time$|^at$/i.test(key) && typeof value === 'string') return sampledTime(value)
  if (typeof value !== 'number') return String(value)
  if (/bytespersec|bps$/i.test(key)) return rate(value)
  if (/bytes$/i.test(key)) return bytes(value)
  if (/percent|pct$/i.test(key)) return `${num(value, 1)}%`
  if (/ms$/i.test(key)) return `${num(value, 1)} ms`
  if (/seconds$/i.test(key)) return uptime(value)
  return num(value, Number.isInteger(value) ? 0 : 2)
}
