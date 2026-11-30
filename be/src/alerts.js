import { toIso } from './metrics.js'
import { notifyAlerts } from './notifications.js'

export function metricSeverity(value, thresholds) {
  if (value == null || !Number.isFinite(Number(value)) || !thresholds) return null
  const numeric = Number(value)
  if (numeric >= Number(thresholds.crit)) return 'critical'
  if (numeric >= Number(thresholds.warn)) return 'warning'
  return null
}

export function alertTransition(current, desiredSeverity) {
  const active = current?.state === 'active'
  if (!desiredSeverity) return active ? { eventType: 'resolved', state: 'resolved', severity: current.severity } : null
  if (!active) return { eventType: 'opened', state: 'active', severity: desiredSeverity }
  if (current.severity !== desiredSeverity) return { eventType: 'severity_changed', state: 'active', severity: desiredSeverity }
  return null
}

// Lonjakan sesaat (misalnya CPU saat VM menyala atau dimatikan) tidak boleh membuka atau
// menutup alert berulang kali. Perubahan tingkat baru diterapkan setelah kondisi yang sama
// bertahan selama `sustainMs`. Status tunda disimpan di memori; setelah backend dimulai ulang
// hitungan tunda mulai dari awal, sedangkan alert yang sudah aktif tetap tersimpan di MySQL.
const pendingChanges = new Map()

export function sustainMs(env = process.env) {
  const raw = env.ALERT_SUSTAIN_SECONDS
  if (raw == null || String(raw).trim() === '') return 10000
  const seconds = Number(raw)
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : 10000
}

export function sustainedSeverity(id, activeSeverity, desiredSeverity, nowMs, durationMs, store = pendingChanges) {
  if (desiredSeverity === activeSeverity || !(durationMs > 0)) {
    store.delete(id)
    return desiredSeverity
  }
  const pending = store.get(id)
  if (!pending || pending.target !== desiredSeverity) {
    store.set(id, { target: desiredSeverity, since: nowMs })
    return activeSeverity
  }
  if (nowMs - pending.since >= durationMs) {
    store.delete(id)
    return desiredSeverity
  }
  return activeSeverity
}

export function alertLevel(value, thresholds) {
  const severity = metricSeverity(value, thresholds)
  return severity === 'critical' ? 'Kritis' : severity === 'warning' ? 'Peringatan' : 'Normal'
}

const metricDefinitions = [
  { key: 'cpu', label: 'CPU', value: (sample) => sample.cpuPercent },
  { key: 'ram', label: 'RAM', value: (sample) => sample.memoryUsedBytes != null && sample.memoryTotalBytes ? sample.memoryUsedBytes / sample.memoryTotalBytes * 100 : null },
  { key: 'disk', label: 'Disk', value: (sample) => sample.diskUsedBytes != null && sample.diskTotalBytes ? sample.diskUsedBytes / sample.diskTotalBytes * 100 : null },
]

function mapAlert(row, sourceName = row.source_name) {
  return {
    id: `${row.source_id}:${row.alert_key}`,
    sourceId: row.source_id,
    sourceName: sourceName || row.source_id,
    key: row.alert_key,
    metric: row.metric,
    severity: row.severity,
    state: row.state,
    currentValue: row.current_value == null ? null : Number(row.current_value),
    message: row.message,
    openedAt: toIso(row.opened_at),
    changedAt: toIso(row.changed_at),
    resolvedAt: row.resolved_at ? toIso(row.resolved_at) : null,
  }
}

function mapEvent(row) {
  return {
    id: Number(row.id),
    sourceId: row.source_id,
    sourceName: row.source_name || row.source_id,
    key: row.alert_key,
    metric: row.metric,
    type: row.event_type,
    severity: row.severity,
    currentValue: row.current_value == null ? null : Number(row.current_value),
    message: row.message,
    occurredAt: toIso(row.occurred_at),
  }
}

function percent(value) {
  return `${Number(value).toFixed(1)}%`
}

async function transitionAlert(connection, { sourceId, key, metric, severity: desiredSeverity, value, message, now, sustainForMs = 0 }) {
  const [rows] = await connection.execute(
    'SELECT state, severity, message, opened_at, changed_at, resolved_at FROM alert_states WHERE source_id = ? AND alert_key = ? FOR UPDATE',
    [sourceId, key],
  )
  const current = rows[0] || null
  const activeSeverity = current?.state === 'active' ? current.severity : null
  const severity = sustainedSeverity(`${sourceId}:${key}`, activeSeverity, desiredSeverity, now.getTime(), sustainForMs)
  const transition = alertTransition(current, severity)
  if (!transition) {
    if (current?.state === 'active') {
      // Selama perubahan tingkat masih ditunda, pesan lama tetap dipakai agar cocok dengan tingkat aktif.
      if (severity !== desiredSeverity) {
        await connection.execute('UPDATE alert_states SET current_value = ? WHERE source_id = ? AND alert_key = ?', [value, sourceId, key])
        return { alert: { id: `${sourceId}:${key}`, sourceId, key, metric, severity: current.severity, state: 'active', currentValue: value, message: current.message, openedAt: toIso(current.opened_at), changedAt: toIso(current.changed_at), resolvedAt: null }, event: null }
      }
      await connection.execute('UPDATE alert_states SET current_value = ?, message = ? WHERE source_id = ? AND alert_key = ?', [value, message, sourceId, key])
      return { alert: { id: `${sourceId}:${key}`, sourceId, key, metric, severity: current.severity, state: 'active', currentValue: value, message, openedAt: toIso(current.opened_at), changedAt: toIso(current.changed_at), resolvedAt: null }, event: null }
    }
    return null
  }

  const stamp = now.toISOString().replace('T', ' ').replace('Z', '')
  const nextState = transition.state
  const nextSeverity = transition.severity
  if (!current) {
    await connection.execute(
      `INSERT INTO alert_states (source_id, alert_key, metric, severity, state, current_value, message, opened_at, changed_at, resolved_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      [sourceId, key, metric, nextSeverity, nextState, value, message, stamp, stamp],
    )
  } else {
    await connection.execute(
      `UPDATE alert_states SET metric = ?, severity = ?, state = ?, current_value = ?, message = ?,
        opened_at = IF(? = 'opened', ?, opened_at), changed_at = ?, resolved_at = IF(? = 'resolved', ?, NULL)
       WHERE source_id = ? AND alert_key = ?`,
      [metric, nextSeverity, nextState, value, message, transition.eventType, stamp, stamp, transition.eventType, stamp, sourceId, key],
    )
  }
  const [inserted] = await connection.execute(
    `INSERT INTO alert_events (source_id, alert_key, metric, event_type, severity, current_value, message, occurred_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [sourceId, key, metric, transition.eventType, nextSeverity, value, message, stamp],
  )

  const alert = {
    id: `${sourceId}:${key}`, sourceId, key, metric, severity: nextSeverity, state: nextState,
    currentValue: value, message,
    openedAt: transition.eventType === 'opened' ? now.toISOString() : toIso(current.opened_at),
    changedAt: now.toISOString(), resolvedAt: transition.eventType === 'resolved' ? now.toISOString() : null,
  }
  const event = {
    id: Number(inserted.insertId), sourceId, key, metric, type: transition.eventType,
    severity: nextSeverity, currentValue: value, message, occurredAt: now.toISOString(),
  }
  return { alert, event }
}

export async function recordMetricAlerts(connection, sourceId, sample, now = new Date()) {
  const [rows] = await connection.query('SELECT metric, warn, crit FROM metric_thresholds')
  const thresholds = Object.fromEntries(rows.map((row) => [row.metric, { warn: Number(row.warn), crit: Number(row.crit) }]))
  const updates = []
  for (const definition of metricDefinitions) {
    const value = definition.value(sample)
    if (value == null) continue
    const severity = metricSeverity(value, thresholds[definition.key])
    const label = value == null ? 'belum tersedia' : percent(value)
    const message = severity
      ? `${definition.label} ${label}; melewati ambang ${severity === 'critical' ? 'kritis' : 'peringatan'}.`
      : `${definition.label} kembali di bawah ambang peringatan.`
    const result = await transitionAlert(connection, {
      sourceId, key: `metric_${definition.key}`, metric: definition.key, severity, value, message, now, sustainForMs: sustainMs(),
    })
    if (result) updates.push(result)
  }
  const recovered = await transitionAlert(connection, {
    sourceId, key: 'source_offline', metric: 'source', severity: null, value: null,
    message: 'Sumber kembali mengirim sampel.', now,
  })
  if (recovered) updates.push(recovered)
  return updates
}

export async function recordSourceStatusAlert(pool, source, io, now = new Date()) {
  if (!source.lastReceivedAt) return null
  if (!['terputus', 'offline', 'terbaru'].includes(source.status)) return null
  const connection = await pool.getConnection()
  let result
  try {
    await connection.beginTransaction()
    result = await transitionAlert(connection, {
      sourceId: source.id,
      key: 'source_offline',
      metric: 'source',
      severity: ['terputus', 'offline'].includes(source.status) ? 'critical' : null,
      value: null,
      message: ['terputus', 'offline'].includes(source.status) ? 'Sumber tidak mengirim sampel lebih dari 30 detik.' : 'Sumber kembali mengirim sampel.',
      now,
    })
    await connection.commit()
  } catch (error) {
    await connection.rollback().catch(() => {})
    throw error
  } finally {
    connection.release()
  }
  emitAlertUpdates(io, result ? [result] : [])
  return result
}

export async function listActiveAlerts(pool) {
  const [rows] = await pool.query(
    `SELECT a.*, s.display_name AS source_name FROM alert_states a
     JOIN monitored_sources s ON s.source_id = a.source_id
     WHERE a.state = 'active' AND s.visible = TRUE
     ORDER BY FIELD(a.severity, 'critical', 'warning'), a.opened_at ASC`,
  )
  return rows.map((row) => mapAlert(row))
}

export async function listAlertEvents(pool, { limit = 100, from = null, to = null } = {}) {
  const values = []
  const conditions = ['s.visible = TRUE']
  if (from) { conditions.push('e.occurred_at >= ?'); values.push(from) }
  if (to) { conditions.push('e.occurred_at < ?'); values.push(to) }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
  values.push(limit)
  const [rows] = await pool.execute(
    `SELECT e.*, s.display_name AS source_name FROM alert_events e
     JOIN monitored_sources s ON s.source_id = e.source_id
     ${where} ORDER BY e.occurred_at DESC, e.id DESC LIMIT ?`,
    values,
  )
  return rows.map(mapEvent)
}

export function emitAlertUpdates(io, updates) {
  for (const update of updates) {
    if (update.alert) io.emit('alert:update', update.alert)
    if (update.event) io.emit('event:new', update.event)
  }
  notifyAlerts(updates)
}
