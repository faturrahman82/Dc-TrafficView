import test from 'node:test'
import assert from 'node:assert/strict'
import { mapSource, normalizeSample, sourceStatus, toIso } from '../src/metrics.js'
import { validateStatusThresholds } from '../src/statusThresholds.js'

const now = Date.parse('2026-11-01T15:00:00.000Z')
const sample = {
  capturedAt: new Date(now).toISOString(), hostname: 'desktop-test', platform: 'windows',
  osName: 'Windows', osVersion: '11', logicalCpuCount: 8, diskMount: 'C:\\',
  cpuPercent: 12.34, memoryUsedBytes: 1024, memoryTotalBytes: 4096,
  diskUsedBytes: 1000, diskTotalBytes: 2000,
}

test('accepts a valid measured sample and normalizes its timestamp and CPU precision', () => {
  const result = normalizeSample(sample, now)
  assert.equal(result.sampledAt.toISOString(), sample.capturedAt)
  assert.equal(result.cpuPercent, 12.34)
  assert.equal(result.memoryTotalBytes, 4096)
})

test('accepts optional measured network rates and keeps legacy samples empty', () => {
  assert.equal(normalizeSample({ ...sample, networkRxMbps: 12.5, networkTxMbps: 2.25, networkInterfaces: ['Wi-Fi'] }, now).networkRxMbps, 12.5)
  assert.equal(normalizeSample(sample, now).networkRxMbps, null)
  assert.throws(() => normalizeSample({ ...sample, networkRxMbps: -1, networkTxMbps: 2 }, now))
})

test('rejects invalid usage percentages, capacities, timestamps, and source metadata', () => {
  for (const changed of [
    { cpuPercent: 101 }, { cpuPercent: -1 }, { memoryUsedBytes: 5000 },
    { diskTotalBytes: 0 }, { logicalCpuCount: 0 }, { capturedAt: 'not-a-time' },
    { capturedAt: new Date(now + 121_000).toISOString() }, { hostname: '' },
  ]) {
    assert.throws(() => normalizeSample({ ...sample, ...changed }, now))
  }
})

test('reports no data, fresh, delayed, and disconnected sources at the K4 default thresholds', () => {
  assert.equal(sourceStatus(null, now), 'menunggu')
  assert.equal(sourceStatus(new Date(now - 5_000), now), 'terbaru')
  assert.equal(sourceStatus(new Date(now - 5_001), now), 'kedaluwarsa')
  assert.equal(sourceStatus(new Date(now - 20_000), now), 'kedaluwarsa')
  assert.equal(sourceStatus(new Date(now - 30_001), now), 'terputus')
})

test('applies configured status thresholds and rejects invalid ones', () => {
  const custom = { freshMs: 15_000, staleMs: 60_000 }
  assert.equal(sourceStatus(new Date(now - 15_000), now, custom), 'terbaru')
  assert.equal(sourceStatus(new Date(now - 45_000), now, custom), 'kedaluwarsa')
  assert.equal(sourceStatus(new Date(now - 61_000), now, custom), 'terputus')
  assert.deepEqual(validateStatusThresholds({ freshMs: 5000, staleMs: 30000 }), { freshMs: 5000, staleMs: 30000 })
  for (const bad of [{ freshMs: 500, staleMs: 30000 }, { freshMs: 30000, staleMs: 5000 }, { freshMs: 5000, staleMs: 400000 }, { freshMs: 'a', staleMs: 3 }, null]) {
    assert.throws(() => validateStatusThresholds(bad))
  }
})

test('maps stored byte counts to percentages without inventing absent samples', () => {
  const result = mapSource({
    source_id: 'debian-vm', display_name: 'VM Debian', source_kind: 'linux',
    last_received_at: '2026-11-01 15:00:00.000', disk_mount: '/', sampled_at: '2026-11-01 15:00:00.000',
    cpu_percent: '20.00', memory_used_bytes: '512', memory_total_bytes: '1024',
    sample_disk_mount: '/', disk_used_bytes: '750', disk_total_bytes: '1000',
    network_rx_mbps: '4.125000', network_tx_mbps: '1.500000', network_interfaces: 'Wi-Fi\nEthernet',
  }, now)
  assert.equal(result.status, 'terbaru')
  assert.equal(result.sample.memoryPercent, 50)
  assert.equal(result.sample.diskPercent, 75)
  assert.equal(result.sample.networkRxMbps, 4.125)
  assert.deepEqual(result.sample.networkInterfaces, ['Wi-Fi', 'Ethernet'])
  assert.equal(mapSource({ source_id: 'windows-laptop', display_name: 'Laptop', source_kind: 'windows' }, now).sample, null)
})

test('serializes MySQL UTC datetime values as explicit ISO timestamps', () => {
  assert.equal(toIso('2026-11-01 15:00:00.000'), '2026-11-01T15:00:00.000Z')
})

test('sources polled over an API stay fresh between polls instead of flipping to stale every cycle', async () => {
  const { effectiveFreshMs } = await import('../src/statusThresholds.js')
  const now = Date.parse('2026-11-07T15:00:00.000Z')
  const defaults = { freshMs: 5000, staleMs: 30000 }
  // Collector VM mengirim tiap detik: ambang tetap 5 detik.
  assert.equal(effectiveFreshMs('collector', defaults), 5000)
  assert.equal(sourceStatus(new Date(now - 5_001), now, defaults, 'collector'), 'kedaluwarsa')
  // Proxmox datang tiap 5 detik: 5,6 detik setelah sampel terakhir masih aktif.
  assert.equal(effectiveFreshMs('proxmox', defaults), 11000)
  assert.equal(sourceStatus(new Date(now - 5_600), now, defaults, 'proxmox'), 'terbaru')
  assert.equal(sourceStatus(new Date(now - 11_001), now, defaults, 'proxmox'), 'kedaluwarsa')
  // VPS HMPS datang tiap 10 detik: 10 detik setelah sampel terakhir masih aktif.
  assert.equal(effectiveFreshMs('hmon', defaults), 21000)
  assert.equal(sourceStatus(new Date(now - 10_000), now, defaults, 'hmon'), 'terbaru')
  assert.equal(sourceStatus(new Date(now - 21_001), now, defaults, 'hmon'), 'kedaluwarsa')
  // Terputus tetap mengikuti ambang terputus untuk semua jenis sumber.
  assert.equal(sourceStatus(new Date(now - 30_001), now, defaults, 'hmon'), 'terputus')
  assert.equal(sourceStatus(new Date(now - 30_001), now, defaults, 'proxmox'), 'terputus')
})

test('the fresh threshold of polled sources never reaches the disconnected threshold', async () => {
  const { effectiveFreshMs } = await import('../src/statusThresholds.js')
  assert.equal(effectiveFreshMs('hmon', { freshMs: 5000, staleMs: 15000 }), 14000)
  assert.equal(effectiveFreshMs('hmon', { freshMs: 12000, staleMs: 13000 }), 12000)
  assert.equal(effectiveFreshMs('hmon', { freshMs: 30000, staleMs: 60000 }), 30000)
  assert.equal(effectiveFreshMs('unknown-provider', { freshMs: 5000, staleMs: 30000 }), 5000)
})

test('mapSource uses the provider specific fresh threshold', () => {
  const now = Date.parse('2026-11-07T15:00:00.000Z')
  const base = { source_id: 'hmps-vps', display_name: 'VPS', source_kind: 'vps', last_received_at: new Date(now - 10_000), runtime_state: 'running' }
  assert.equal(mapSource({ ...base, provider: 'hmon' }, now).status, 'terbaru')
  assert.equal(mapSource({ ...base, provider: 'collector' }, now).status, 'kedaluwarsa')
  assert.equal(mapSource({ ...base, provider: 'hmon', runtime_state: 'stopped' }, now).status, 'berhenti')
})
