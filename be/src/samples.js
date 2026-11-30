import { mapSource, toIso } from './metrics.js'
import { emitAlertUpdates, recordMetricAlerts } from './alerts.js'

export const SOURCE_SELECT = `SELECT s.*, m.sampled_at, m.cpu_percent, m.memory_used_bytes, m.memory_total_bytes,
  m.disk_mount AS sample_disk_mount, m.disk_used_bytes, m.disk_total_bytes, m.network_rx_mbps, m.network_tx_mbps,
  m.network_interfaces, m.temperature_c, m.temperature_sensor, m.disk_read_bps, m.disk_write_bps, m.latency_ms
  FROM monitored_sources s LEFT JOIN metric_samples m ON m.source_id = s.source_id AND m.id = (
    SELECT newest.id FROM metric_samples newest WHERE newest.source_id = s.source_id ORDER BY newest.sampled_at DESC LIMIT 1)`

export async function readSources(pool, id = null, includeDetails = false) {
  const [rows] = await pool.query(SOURCE_SELECT + (id ? ' WHERE s.visible = TRUE AND s.source_id = ?' : ' WHERE s.visible = TRUE') + ' ORDER BY s.source_id', id ? [id] : [])
  return rows.map((row) => ({ ...mapSource(row), ...(includeDetails ? { details: typeof row.details === 'string' ? JSON.parse(row.details) : row.details || null } : {}) }))
}

export async function storeSample({ pool, io }, sourceId, sample, metadata = {}) {
  if (!(sample.sampledAt instanceof Date) || !Number.isFinite(sample.sampledAt.getTime()) || sample.sampledAt.getTime() > Date.now() + 120000) throw new Error('Waktu sampel tidak valid.')
  if (sample.cpuPercent != null && (!Number.isFinite(sample.cpuPercent) || sample.cpuPercent < 0 || sample.cpuPercent > 100)) throw new Error('Nilai CPU tidak valid.')
  for (const prefix of ['memory', 'disk']) {
    const used = sample[prefix + 'UsedBytes'], total = sample[prefix + 'TotalBytes']
    if ([used, total].some((v) => v != null && (!Number.isSafeInteger(v) || v < 0)) || (used != null && total != null && used > total)) throw new Error('Kapasitas sampel tidak valid.')
  }
  for (const key of ['networkRxMbps', 'networkTxMbps', 'diskReadBps', 'diskWriteBps', 'latencyMs']) if (sample[key] != null && (!Number.isFinite(sample[key]) || sample[key] < 0)) throw new Error('Laju sampel tidak valid.')
  const connection = await pool.getConnection()
  let result, updates
  try {
    await connection.beginTransaction()
    // Ignore late provider samples so they cannot replace current identity or recover stale status.
    const [current] = await connection.execute('SELECT last_sampled_at FROM monitored_sources WHERE source_id = ? FOR UPDATE', [sourceId])
    if (current[0]?.last_sampled_at && sample.sampledAt <= new Date(toIso(current[0].last_sampled_at))) {
      await connection.rollback()
      return { accepted: false, duplicate: true }
    }
    ;[result] = await connection.execute(`INSERT INTO metric_samples
      (source_id, sampled_at, received_at, cpu_percent, memory_used_bytes, memory_total_bytes, disk_mount, disk_used_bytes, disk_total_bytes, network_rx_mbps, network_tx_mbps, network_interfaces, temperature_c, temperature_sensor, disk_read_bps, disk_write_bps, latency_ms)
      VALUES (?, ?, UTC_TIMESTAMP(3), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [sourceId, sample.sampledAt, sample.cpuPercent ?? null, sample.memoryUsedBytes ?? null, sample.memoryTotalBytes ?? null, sample.diskMount || '/', sample.diskUsedBytes ?? null, sample.diskTotalBytes ?? null, sample.networkRxMbps ?? null, sample.networkTxMbps ?? null, sample.networkInterfaces?.join('\n') || null, sample.temperatureC ?? null, sample.temperatureSensor ?? null, sample.diskReadBps ?? null, sample.diskWriteBps ?? null, sample.latencyMs ?? null])
    const capabilities = metadata.capabilities || { cpu: true, ram: true, disk: true, network: true, temperature: sample.temperatureC != null || sourceId === 'windows-laptop' }
    await connection.execute(`UPDATE monitored_sources SET hostname = ?, platform = ?, os_name = ?, os_version = ?, logical_cpu_count = ?, disk_mount = ?, last_received_at = UTC_TIMESTAMP(3), last_sampled_at = ?, runtime_state = ?, capabilities = ?, last_error = NULL WHERE source_id = ?`,
      [sample.hostname || sourceId, sample.platform || 'linux', sample.osName || null, sample.osVersion || null, sample.logicalCpuCount ?? null, sample.diskMount || '/', sample.sampledAt, metadata.runtimeState || 'running', JSON.stringify(capabilities), sourceId])
    if (metadata.details !== undefined) await connection.execute('UPDATE monitored_sources SET details = ? WHERE source_id = ?', [JSON.stringify(metadata.details), sourceId])
    updates = await recordMetricAlerts(connection, sourceId, sample)
    await connection.commit()
  } catch (error) {
    await connection.rollback().catch(() => {})
    if (error.code === 'ER_DUP_ENTRY') return { accepted: false, duplicate: true }
    throw error
  } finally { connection.release() }
  const [source] = await readSources(pool, sourceId)
  io.emit('metrics:update', source)
  io.emit('source:status', { id: source.id, status: source.status, collectionStatus: source.collectionStatus, runtimeState: source.runtimeState, lastReceivedAt: source.lastReceivedAt })
  for (const update of updates) {
    if (update.alert) update.alert.sourceName = source.name
    if (update.event) update.event.sourceName = source.name
  }
  emitAlertUpdates(io, updates)
  return { accepted: true, sampleId: Number(result.insertId), sourceId }
}
