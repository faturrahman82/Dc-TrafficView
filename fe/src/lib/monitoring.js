import { rate as byteRate } from './format'
export const METRICS = [
  { key: 'cpu', label: 'CPU', short: 'CPU' },
  { key: 'ram', label: 'Memori', short: 'RAM' },
  { key: 'disk', label: 'Penyimpanan', short: 'Disk' },
  { key: 'temperatureC', label: 'Suhu CPU', short: '°C' },
  { key: 'networkRxMbps', label: 'Trafik masuk', short: 'RX' },
  { key: 'networkTxMbps', label: 'Trafik keluar', short: 'TX' },
  { key: 'diskReadBps', label: 'Disk baca', short: 'B/s' },
  { key: 'diskWriteBps', label: 'Disk tulis', short: 'B/s' },
  { key: 'latencyMs', label: 'Latensi DNS', short: 'ms' },
]

export const RANGES = [
  { value: '5m', label: '5m', ms: 5 * 60 * 1000 },
  { value: '1h', label: '1j', ms: 60 * 60 * 1000 },
  { value: '24h', label: '24j', ms: 24 * 60 * 60 * 1000 },
  { value: '7d', label: '7h', ms: 7 * 24 * 60 * 60 * 1000 },
  { value: '30d', label: '30h', ms: 30 * 24 * 60 * 60 * 1000 },
]

export const DEFAULT_STATUS_THRESHOLDS = { freshMs: 5000, staleMs: 30000 }

// Sama dengan be/src/statusThresholds.js: sumber yang diambil berkala lewat API punya jeda alami
// antar sampel, jadi ambang "aktif"-nya minimal dua kali jeda ditambah 1 detik (tetap di bawah ambang terputus).
export const SOURCE_INTERVAL_MS = { collector: 1000, proxmox: 5000, hmon: 10000 }

export const effectiveFreshMs = (provider, { freshMs, staleMs }) => {
  const interval = SOURCE_INTERVAL_MS[provider] ?? SOURCE_INTERVAL_MS.collector
  const needed = 2 * interval + 1000
  return Math.min(Math.max(freshMs, needed), Math.max(freshMs, staleMs - 1000))
}

export const sourceStatus = (lastReceivedAt, now = Date.now(), thresholds = DEFAULT_STATUS_THRESHOLDS, provider = 'collector') => {
  if (!lastReceivedAt) return 'menunggu'
  const age = Math.max(0, now - Date.parse(lastReceivedAt))
  if (age <= effectiveFreshMs(provider, thresholds)) return 'terbaru'
  if (age <= thresholds.staleMs) return 'kedaluwarsa'
  return 'terputus'
}

export const freshnessAge = (lastReceivedAt, now = Date.now()) =>
  lastReceivedAt ? Math.max(0, Math.floor((now - Date.parse(lastReceivedAt)) / 1000)) : null

export function mergeHistory(historyBySource, sources, metric) {
  const points = new Map()
  for (const source of sources) {
    const rows = historyBySource[source.id] || []
    for (const row of rows) {
      if (!points.has(row.t)) points.set(row.t, { t: row.t })
      points.get(row.t)[metric + '_' + source.id] = row[metric]
    }
  }
  return [...points.values()].sort((a, b) => a.t - b.t)
}

export function historyStats(rows, metric) {
  const values = rows.map((row) => row[metric]).filter(Number.isFinite)
  if (!values.length) return { average: null, peak: null, count: 0 }
  return {
    average: values.reduce((sum, value) => sum + value, 0) / values.length,
    peak: Math.max(...values),
    count: values.length,
  }
}

export const rate = (value) => Number.isFinite(value) ? `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 3 }).format(value)} Mbps` : '—'

export function metricText(metric, value) {
  if (!Number.isFinite(value)) return '—'
  const formatted = new Intl.NumberFormat('id-ID', { maximumFractionDigits: metric === 'temperatureC' ? 1 : 3 }).format(value)
  if (metric === 'networkRxMbps' || metric === 'networkTxMbps') return `${formatted} Mbps`
  if (metric === 'diskReadBps' || metric === 'diskWriteBps') return byteRate(value)
  if (metric === 'latencyMs') return formatted + ' ms'
  if (metric === 'temperatureC') return `${formatted} °C`
  return `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(value)}%`
}
