export const DEFAULT_STATUS_THRESHOLDS = Object.freeze({ freshMs: 5000, staleMs: 30000 })

// Sumber yang datanya diambil berkala lewat API punya jeda alami antar sampel (Proxmox sekitar 5 detik,
// VPS HMPS sekitar 10 detik), berbeda dari collector VM yang mengirim tiap detik. Dengan satu ambang
// aktif 5 detik, sumber seperti itu bolak-balik terbaru dan kedaluwarsa di setiap siklus.
// Ambang aktif per sumber dibuat minimal dua kali jeda ditambah 1 detik, tetapi tidak melewati ambang terputus.
export const SOURCE_INTERVAL_MS = Object.freeze({ collector: 1000, proxmox: 5000, hmon: 10000 })

export function effectiveFreshMs(provider, { freshMs, staleMs }) {
  const interval = SOURCE_INTERVAL_MS[provider] ?? SOURCE_INTERVAL_MS.collector
  const needed = 2 * interval + 1000
  return Math.min(Math.max(freshMs, needed), Math.max(freshMs, staleMs - 1000))
}

let current = { ...DEFAULT_STATUS_THRESHOLDS }

export const getStatusThresholds = () => current

export function validateStatusThresholds(input) {
  const freshMs = Number(input?.freshMs)
  const staleMs = Number(input?.staleMs)
  if (!Number.isInteger(freshMs) || !Number.isInteger(staleMs) || freshMs < 1000 || freshMs >= staleMs || staleMs > 300_000) {
    throw new Error('Ambang status harus berupa milidetik bulat dengan 1000 ≤ aktif < terputus ≤ 300000.')
  }
  return { freshMs, staleMs }
}

export async function loadStatusThresholds(pool) {
  const [rows] = await pool.query('SELECT fresh_ms, stale_ms FROM status_thresholds WHERE id = 1')
  current = rows[0] ? { freshMs: Number(rows[0].fresh_ms), staleMs: Number(rows[0].stale_ms) } : { ...DEFAULT_STATUS_THRESHOLDS }
  return current
}

export async function saveStatusThresholds(pool, input) {
  const { freshMs, staleMs } = validateStatusThresholds(input)
  await pool.execute(
    'INSERT INTO status_thresholds (id, fresh_ms, stale_ms) VALUES (1, ?, ?) ON DUPLICATE KEY UPDATE fresh_ms = VALUES(fresh_ms), stale_ms = VALUES(stale_ms)',
    [freshMs, staleMs],
  )
  current = { freshMs, staleMs }
  return current
}
