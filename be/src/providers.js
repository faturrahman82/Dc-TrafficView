import { registerExternalSources, registerSource } from './registry.js'
import { storeSample } from './samples.js'

const number = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null
const amount = (v) => number(v) == null ? null : Math.round(v)
const rate = (v) => number(v) == null ? null : v * 8 / 1e6
const percent = (v) => number(v) != null && v <= 100 ? v : null

export function proxmoxSamples(overview) {
  const node = overview.node
  const sensors = node.temperature?.readings || []
  const cpuSensor = sensors.find((s) => s.sensor === 'CPU' || /package/i.test(s.sensor))
  const freshSensor = cpuSensor && Date.now() - Date.parse(node.temperature.sampledAt) < 15000
  const host = { id: 'proxmox-home', name: 'Proxmox home', provider: 'proxmox', deviceType: 'host', parentId: null, runtimeState: node.status === 'online' ? 'running' : 'offline', details: { node, storage: overview.storage }, sample: {
    sampledAt: new Date(overview.fetchedAt), hostname: node.name, platform: 'linux', osName: 'Proxmox VE', osVersion: node.kernel, logicalCpuCount: node.cpu.cores, diskMount: '/', cpuPercent: percent(node.cpu.percent), memoryUsedBytes: amount(node.memory.usedBytes), memoryTotalBytes: amount(node.memory.totalBytes), diskUsedBytes: amount(node.disk.usedBytes), diskTotalBytes: amount(node.disk.totalBytes), temperatureC: freshSensor ? cpuSensor.celsius : null, temperatureSensor: freshSensor ? cpuSensor.sensor : null,
  }, capabilities: { cpu: true, ram: true, disk: true, network: false, temperature: true } }
  if (host.runtimeState === 'offline') {
    for (const key of ['cpuPercent', 'memoryUsedBytes', 'diskUsedBytes', 'temperatureC', 'temperatureSensor']) host.sample[key] = null
  }
  const guests = overview.guests.filter((g) => g.id !== 'lxc/102').map((g) => ({
    id: `proxmox-${g.type}-${g.vmid}`, name: g.name, provider: 'proxmox', deviceType: g.type === 'lxc' ? 'container' : 'vm', parentId: 'proxmox-home', runtimeState: g.status === 'running' ? 'running' : g.status === 'stopped' ? 'stopped' : 'unknown', details: { guest: g }, capabilities: { cpu: true, ram: true, disk: true, network: true, temperature: false }, sample: {
      sampledAt: new Date(overview.fetchedAt), hostname: g.name, platform: 'linux', osName: null, logicalCpuCount: g.cpu.cores, diskMount: '/', cpuPercent: g.status === 'running' ? percent(g.cpu.percent) : null, memoryUsedBytes: g.status === 'running' ? amount(g.memory.usedBytes) : null, memoryTotalBytes: amount(g.memory.totalBytes), diskUsedBytes: g.status === 'running' ? amount(g.disk.usedBytes) : null, diskTotalBytes: amount(g.disk.totalBytes), networkRxMbps: g.status === 'running' ? number(g.network.rxMbps) : null, networkTxMbps: g.status === 'running' ? number(g.network.txMbps) : null,
    },
  }))
  return [host, ...guests]
}

export function hmonSample(result) {
  const d = result.data, volume = d.disk?.volumes?.find((v) => v.mount === '/') || d.disk?.volumes?.[0]
  const devices = d.diskio?.devices || []
  const sum = (key) => devices.length && devices.every((v) => number(v[key]) != null) ? devices.reduce((n, v) => n + v[key], 0) : null
  const stamp = Date.parse(result.generatedAt)
  if (!Number.isFinite(stamp) || stamp > Date.now() + 120000 || stamp < Date.now() - 30000) throw new Error('Waktu sampel HMPS tidak valid atau sudah kedaluwarsa.')
  return { id: 'hmps-vps', name: 'VPS HMPS', provider: 'hmon', deviceType: 'vps', parentId: null, runtimeState: 'running', details: d,
    capabilities: { cpu: true, ram: true, disk: true, network: true, temperature: false, diskio: true, latency: true }, sample: {
      sampledAt: new Date(stamp), hostname: d.system?.hostname || 'VPS HMPS', platform: d.system?.platform || 'linux', osName: d.system?.os, osVersion: d.system?.kernel, logicalCpuCount: d.cpu?.logicalCores, diskMount: volume?.mount || '/', cpuPercent: percent(d.cpu?.usage?.usagePercent), memoryUsedBytes: amount(d.memory?.usedBytes), memoryTotalBytes: amount(d.memory?.totalBytes), diskUsedBytes: amount(volume?.usedBytes), diskTotalBytes: amount(volume?.totalBytes), networkRxMbps: rate(d.network?.totalRxBytesPerSec), networkTxMbps: rate(d.network?.totalTxBytesPerSec), networkInterfaces: d.network?.interfaces?.map((i) => i.name) || [], diskReadBps: sum('readBytesPerSec'), diskWriteBps: sum('writeBytesPerSec'), latencyMs: number(d.latency?.dnsLookupMs),
    },
  }
}

export async function createProviderPoller({ pool, io, proxmoxReader, hmonReader, intervalMs = 5000, autoStart = true }) {
  await registerExternalSources(pool)
  const state = { proxmox: { configured: Boolean(proxmoxReader), intervalSeconds: 5 }, hmon: { configured: Boolean(hmonReader), intervalSeconds: 5 } }
  const jobs = new Map(), timers = []
  let closed = false
  async function poll(provider) {
    const reader = provider === 'proxmox' ? proxmoxReader : hmonReader
    if (!reader || closed) return
    if (jobs.has(provider)) return jobs.get(provider)
    const job = (async () => {
      state[provider].lastAttemptAt = new Date().toISOString()
      try {
        const items = provider === 'proxmox' ? proxmoxSamples(await reader.getOverview()) : [hmonSample(await reader.getMetrics())]
        for (const item of items) {
          await registerSource(pool, item)
          await storeSample({ pool, io }, item.id, item.sample, item)
        }
        state[provider].lastSuccessAt = new Date().toISOString()
        state[provider].error = null
      } catch {
        const message = 'Pembacaan API gagal. Periksa koneksi dan konfigurasi penyedia.'
        state[provider].error = message
        await pool.execute('UPDATE monitored_sources SET last_error = ?, last_error_at = UTC_TIMESTAMP(3) WHERE provider = ?', [message, provider]).catch(() => {})
      }
    })().finally(() => jobs.delete(provider))
    jobs.set(provider, job)
    return job
  }
  function start() {
    if (timers.length || closed) return
    for (const provider of ['proxmox', 'hmon']) { const timer = setInterval(() => poll(provider), intervalMs); timer.unref(); timers.push(timer); void poll(provider) }
  }
  if (autoStart) start()
  return { start, getStatus: () => state, check: () => Promise.all(['proxmox', 'hmon'].map(poll)), async stop() { closed = true; timers.forEach(clearInterval); await Promise.allSettled([...jobs.values()]) } }
}
