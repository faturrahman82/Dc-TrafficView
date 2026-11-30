import { effectiveFreshMs, getStatusThresholds } from './statusThresholds.js'

const MAX_FUTURE_MS = 2 * 60 * 1000
const MAX_SAFE_BYTES = Number.MAX_SAFE_INTEGER

export function normalizeSample(input, now = Date.now()) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Isi sampel harus berupa objek.')
  const sampledAt = Date.parse(input.capturedAt)
  if (!Number.isFinite(sampledAt)) throw new Error('capturedAt harus berupa waktu ISO yang valid.')
  if (sampledAt > now + MAX_FUTURE_MS) throw new Error('Waktu sampel terlalu jauh di masa depan.')

  const cpuPercent = Number(input.cpuPercent)
  if (!Number.isFinite(cpuPercent) || cpuPercent < 0 || cpuPercent > 100) throw new Error('cpuPercent harus berada di antara 0 dan 100.')
  const memoryUsedBytes = byteValue(input.memoryUsedBytes, 'memoryUsedBytes')
  const memoryTotalBytes = byteValue(input.memoryTotalBytes, 'memoryTotalBytes')
  const diskUsedBytes = byteValue(input.diskUsedBytes, 'diskUsedBytes')
  const diskTotalBytes = byteValue(input.diskTotalBytes, 'diskTotalBytes')
  if (memoryTotalBytes <= 0 || memoryUsedBytes > memoryTotalBytes) throw new Error('Kapasitas RAM tidak valid.')
  if (diskTotalBytes <= 0 || diskUsedBytes > diskTotalBytes) throw new Error('Kapasitas disk tidak valid.')

  const source = {
    hostname: stringValue(input.hostname, 'hostname', 255),
    platform: stringValue(input.platform, 'platform', 80),
    osName: stringValue(input.osName, 'osName', 120),
    osVersion: stringValue(input.osVersion, 'osVersion', 120),
    logicalCpuCount: Number(input.logicalCpuCount),
    diskMount: stringValue(input.diskMount, 'diskMount', 255),
  }
  if (!Number.isInteger(source.logicalCpuCount) || source.logicalCpuCount < 1 || source.logicalCpuCount > 1024) {
    throw new Error('logicalCpuCount tidak valid.')
  }
  const networkRxMbps = optionalRate(input.networkRxMbps, 'networkRxMbps')
  const networkTxMbps = optionalRate(input.networkTxMbps, 'networkTxMbps')
  if ((networkRxMbps == null) !== (networkTxMbps == null)) throw new Error('Laju trafik masuk dan keluar harus sama-sama tersedia atau kosong.')
  const networkInterfaces = input.networkInterfaces == null ? [] : input.networkInterfaces
  if (!Array.isArray(networkInterfaces) || networkInterfaces.some((name) => typeof name !== 'string' || !name.trim() || name.length > 255)) {
    throw new Error('networkInterfaces harus berupa daftar nama interface yang valid.')
  }
  const temperatureC = input.temperatureC == null ? null : Number(input.temperatureC)
  if (temperatureC != null && (!Number.isFinite(temperatureC) || temperatureC < -50 || temperatureC > 150)) {
    throw new Error('temperatureC harus berada di antara -50 dan 150 °C.')
  }
  const temperatureSensor = input.temperatureSensor == null ? null : stringValue(input.temperatureSensor, 'temperatureSensor', 255)
  if ((temperatureC == null) !== (temperatureSensor == null)) throw new Error('Suhu dan nama sensornya harus sama-sama tersedia atau kosong.')
  return {
    ...source,
    sampledAt: new Date(sampledAt),
    cpuPercent: Math.round(cpuPercent * 100) / 100,
    memoryUsedBytes,
    memoryTotalBytes,
    diskUsedBytes,
    diskTotalBytes,
    networkRxMbps,
    networkTxMbps,
    networkInterfaces,
    temperatureC: temperatureC == null ? null : Math.round(temperatureC * 100) / 100,
    temperatureSensor,
  }
}

function optionalRate(value, name) {
  if (value == null) return null
  const rate = Number(value)
  if (!Number.isFinite(rate) || rate < 0 || rate > 1_000_000) throw new Error(`${name} harus berupa laju Mbps yang valid.`)
  return Math.round(rate * 1_000_000) / 1_000_000
}

function byteValue(value, name) {
  const n = Number(value)
  if (!Number.isSafeInteger(n) || n < 0 || n > MAX_SAFE_BYTES) throw new Error(`${name} harus berupa jumlah byte bilangan bulat yang valid.`)
  return n
}

function stringValue(value, name, max) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error(`${name} wajib berupa teks maksimal ${max} karakter.`)
  return value.trim()
}

export function sourceStatus(receivedAt, now = Date.now(), thresholds = getStatusThresholds(), provider = 'collector') {
  if (!receivedAt) return 'menunggu'
  const age = Math.max(0, now - Date.parse(toIso(receivedAt)))
  if (age <= effectiveFreshMs(provider, thresholds)) return 'terbaru'
  if (age <= thresholds.staleMs) return 'kedaluwarsa'
  return 'terputus'
}

export function mapSource(row, now = Date.now()) {
  const latest = row.sampled_at == null ? null : {
    capturedAt: toIso(row.sampled_at),
    cpuPercent: row.cpu_percent == null ? null : Number(row.cpu_percent),
    memoryUsedBytes: row.memory_used_bytes == null ? null : Number(row.memory_used_bytes),
    memoryTotalBytes: row.memory_total_bytes == null ? null : Number(row.memory_total_bytes),
    memoryPercent: row.memory_used_bytes != null && row.memory_total_bytes ? Number(row.memory_used_bytes) / Number(row.memory_total_bytes) * 100 : null,
    diskMount: row.sample_disk_mount || row.disk_mount,
    diskUsedBytes: row.disk_used_bytes == null ? null : Number(row.disk_used_bytes),
    diskTotalBytes: row.disk_total_bytes == null ? null : Number(row.disk_total_bytes),
    diskPercent: row.disk_used_bytes != null && row.disk_total_bytes ? Number(row.disk_used_bytes) / Number(row.disk_total_bytes) * 100 : null,
    networkRxMbps: row.network_rx_mbps == null ? null : Number(row.network_rx_mbps),
    networkTxMbps: row.network_tx_mbps == null ? null : Number(row.network_tx_mbps),
    networkInterfaces: row.network_interfaces ? String(row.network_interfaces).split('\n').filter(Boolean) : [],
    temperatureC: row.temperature_c == null ? null : Number(row.temperature_c),
    temperatureSensor: row.temperature_sensor || null,
    diskReadBps: row.disk_read_bps == null ? null : Number(row.disk_read_bps),
    diskWriteBps: row.disk_write_bps == null ? null : Number(row.disk_write_bps),
    latencyMs: row.latency_ms == null ? null : Number(row.latency_ms),
  }
  const freshness = sourceStatus(row.last_received_at, now, getStatusThresholds(), row.provider || 'collector')
  return {
    id: row.source_id,
    provider: row.provider || 'collector',
    deviceType: row.device_type || 'host',
    parentId: row.parent_source_id || null,
    capabilities: (typeof row.capabilities === 'string' ? JSON.parse(row.capabilities) : row.capabilities) || { cpu: true, ram: true, disk: true, network: true, temperature: row.source_id === 'windows-laptop' },
    runtimeState: row.runtime_state || 'running',
    collectionStatus: freshness,
    collectionError: row.last_error || null,
    name: row.display_name,
    kind: row.source_kind,
    hostname: row.hostname,
    platform: row.platform,
    osName: row.os_name,
    osVersion: row.os_version,
    logicalCpuCount: row.logical_cpu_count == null ? null : Number(row.logical_cpu_count),
    diskMount: row.disk_mount,
    lastReceivedAt: row.last_received_at ? toIso(row.last_received_at) : null,
    status: freshness === 'terbaru' && row.runtime_state === 'stopped' ? 'berhenti' : freshness === 'terbaru' && row.runtime_state === 'offline' ? 'offline' : freshness,
    sample: latest,
  }
}

export function toIso(value) {
  if (value instanceof Date) return value.toISOString()
  const text = String(value)
  return new Date(text.includes('T') ? text : `${text.replace(' ', 'T')}Z`).toISOString()
}
