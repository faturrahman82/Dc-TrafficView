const TYPE_LABEL = { opened: 'ALERT BARU', severity_changed: 'TINGKAT BERUBAH', resolved: 'PULIH' }

export function webhookUrl(env = process.env) {
  const value = env.ALERT_WEBHOOK_URL?.trim()
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null
  } catch { return null }
}

export function shouldNotify(event) {
  if (!event) return false
  return event.type === 'opened' || event.severity === 'critical'
}

export function alertText(event) {
  const severity = event.severity === 'critical' ? 'KRITIS' : 'PERINGATAN'
  return `[DC-TrafficView] ${TYPE_LABEL[event.type] || event.type} (${severity}) - ${event.sourceName || event.sourceId}: ${event.message}`
}

export function notifyAlerts(updates, { url = webhookUrl(), fetchImpl = globalThis.fetch } = {}) {
  if (!url || typeof fetchImpl !== 'function') return []
  const pending = []
  for (const update of updates) {
    if (!shouldNotify(update.event)) continue
    const text = alertText(update.event)
    pending.push(
      Promise.resolve()
        .then(() => fetchImpl(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, content: text }),
          signal: AbortSignal.timeout(5000),
        }))
        .catch((error) => { console.error('Notifikasi alert gagal dikirim:', error.message) }),
    )
  }
  return pending
}
