const API_PREFIX = '/api2/json/'
import { readTemperatures, mapTemperatureSensors, mapHostThermal } from './temperatures.js'

export class ProxmoxReadError extends Error {
  constructor(message, status = 502) {
    super(message)
    this.name = 'ProxmoxReadError'
    this.status = status
  }
}

function finiteNumber(value) {
  if (value == null || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function percent(usedBytes, totalBytes) {
  if (usedBytes == null || totalBytes == null || totalBytes <= 0) return null
  return Math.round((usedBytes / totalBytes) * 10_000) / 100
}

function resourceAmount(used, total, extra = {}) {
  const usedBytes = finiteNumber(used)
  const totalBytes = finiteNumber(total)
  return {
    usedBytes,
    totalBytes,
    percent: percent(usedBytes, totalBytes),
    ...extra,
  }
}

function cpuPercent(value) {
  const fraction = finiteNumber(value)
  if (fraction == null || fraction < 0 || fraction > 1) return null
  return Math.round(fraction * 10_000) / 100
}

function loadAverage(value) {
  if (!Array.isArray(value)) return []
  return value.map(finiteNumber).filter((number) => number != null)
}

function toRateMbps(deltaBytes, elapsedMs) {
  if (deltaBytes < 0 || elapsedMs <= 0) return null
  return Math.round((deltaBytes * 8 / (elapsedMs / 1000) / 1_000_000) * 1_000_000) / 1_000_000
}

function validateConfig({ baseUrl, tokenId, tokenSecret }) {
  let parsed
  try { parsed = new URL(baseUrl) } catch { throw new Error('Alamat API Proxmox tidak valid.') }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash || (parsed.pathname !== '/' && parsed.pathname !== '')) {
    throw new Error('Alamat API Proxmox harus berupa URL HTTPS tanpa kredensial atau path tambahan.')
  }
  if (typeof tokenId !== 'string' || !tokenId.trim() || /[\r\n]/.test(tokenId)) throw new Error('Token ID Proxmox belum diatur dengan benar.')
  if (typeof tokenSecret !== 'string' || !tokenSecret.trim() || /[\r\n]/.test(tokenSecret)) throw new Error('Token secret Proxmox belum diatur dengan benar.')
  return parsed.origin
}

export function createProxmoxReader({
  baseUrl,
  tokenId,
  tokenSecret,
  nodeName = '',
  fetchImpl = globalThis.fetch,
  now = Date.now,
  timeoutMs = 8_000,
  cacheMs = 3_000,
} = {}) {
  const origin = validateConfig({ baseUrl, tokenId, tokenSecret })
  if (typeof fetchImpl !== 'function') throw new Error('Fetch API tidak tersedia untuk integrasi Proxmox.')
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000) throw new Error('Batas waktu Proxmox tidak valid.')

  const authorization = `PVEAPIToken=${tokenId}=${tokenSecret}`
  const previousGuestCounters = new Map()
  let cachedAt = 0
  let cachedOverview = null
  let pendingRead = null
  let temperatureCheckAt = null
  let temperatureResult = { readings: [], reason: 'API belum melaporkan suhu host.' }

  async function getData(path) {
    if (typeof path !== 'string' || !path.startsWith(API_PREFIX) || path.includes('..')) {
      throw new ProxmoxReadError('Endpoint Proxmox di luar jalur baca yang diizinkan.', 500)
    }
    const url = new URL(path, origin)
    if (url.origin !== origin || !url.pathname.startsWith(API_PREFIX)) {
      throw new ProxmoxReadError('Endpoint Proxmox di luar jalur baca yang diizinkan.', 500)
    }

    let response
    try {
      response = await fetchImpl(url, {
        method: 'GET',
        headers: { Authorization: authorization, Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch {
      throw new ProxmoxReadError('Tidak dapat menghubungi API Proxmox. Periksa jaringan dan layanan API.')
    }
    if (!response.ok) throw Object.assign(new ProxmoxReadError(`API Proxmox menolak permintaan baca (HTTP ${response.status}).`), { upstreamStatus: response.status })

    let body
    try { body = await response.json() } catch { throw new ProxmoxReadError('Respons API Proxmox bukan JSON yang valid.') }
    if (!body || !Object.hasOwn(body, 'data')) throw new ProxmoxReadError('Respons API Proxmox tidak memuat data.')
    return body.data
  }

  function mapGuest(resource, sampledAt) {
    const id = `${resource.type}/${resource.vmid}`
    const netin = finiteNumber(resource.netin)
    const netout = finiteNumber(resource.netout)
    const previous = previousGuestCounters.get(id)
    let rxMbps = null
    let txMbps = null
    if (previous && netin != null && netout != null) {
      const elapsedMs = sampledAt - previous.sampledAt
      if (netin >= previous.netin) rxMbps = toRateMbps(netin - previous.netin, elapsedMs)
      if (netout >= previous.netout) txMbps = toRateMbps(netout - previous.netout, elapsedMs)
    }
    if (netin != null && netout != null) previousGuestCounters.set(id, { netin, netout, sampledAt })
    else previousGuestCounters.delete(id)

    return {
      id,
      vmid: Number(resource.vmid),
      name: typeof resource.name === 'string' && resource.name ? resource.name : `Guest ${resource.vmid}`,
      type: resource.type,
      status: typeof resource.status === 'string' ? resource.status : 'unknown',
      uptimeSeconds: finiteNumber(resource.uptime),
      cpu: {
        percent: cpuPercent(resource.cpu),
        cores: finiteNumber(resource.maxcpu),
      },
      memory: resourceAmount(resource.mem, resource.maxmem),
      disk: resourceAmount(resource.disk, resource.maxdisk),
      network: {
        rxMbps,
        txMbps,
        rxTotalBytes: netin,
        txTotalBytes: netout,
      },
    }
  }

  async function fetchOverview() {
    const [resources, nodeStatusResult, thermalResult] = await Promise.all([
      getData(`${API_PREFIX}cluster/resources`),
      getData(`${API_PREFIX}nodes/${encodeURIComponent(nodeName || 'home')}/status`).then((data) => ({ data })).catch(() => ({ data: null })),
      getData(`${API_PREFIX}thermal`).catch(() => null),
    ])
    if (!Array.isArray(resources)) throw new ProxmoxReadError('Daftar resource Proxmox tidak valid.')

    const nodes = resources.filter((item) => item?.type === 'node')
    const nodeResource = nodes.find((item) => item.node === nodeName) || nodes.find((item) => item.node === 'home') || nodes[0]
    if (!nodeResource) throw new ProxmoxReadError('Node Proxmox tidak ditemukan dalam daftar resource.')

    const detail = nodeStatusResult.data
    const hostTemperatures = mapHostThermal(thermalResult, nodeResource.node)
    const embeddedTemperatures = readTemperatures(detail)
    if (hostTemperatures.length) temperatureResult = { readings: hostTemperatures, reason: null, source: 'thermal', sampledAt: new Date(now()).toISOString() }
    else if (embeddedTemperatures.length) temperatureResult = { readings: embeddedTemperatures, reason: null, source: 'node status', sampledAt: new Date(now()).toISOString() }
    else if (temperatureCheckAt == null || now() - temperatureCheckAt > 60_000) {
      temperatureCheckAt = now()
      try {
        const readings = mapTemperatureSensors(await getData(`${API_PREFIX}nodes/${encodeURIComponent(nodeResource.node)}/hardware/sensors/temperature/cpu`))
        temperatureResult = { readings, reason: readings.length ? null : 'API sensor belum mengirim nilai suhu.', source: 'hardware sensors', sampledAt: new Date(now()).toISOString() }
      } catch (error) {
        temperatureResult = { readings: [], reason: error.upstreamStatus === 501 || error.upstreamStatus === 404 ? 'Endpoint sensor suhu belum tersedia pada API server ini.' : error.upstreamStatus === 403 ? 'Token belum memiliki izin membaca sensor suhu.' : 'Sensor suhu belum dapat dibaca dari API.' }
      }
    }
    const memoryUsed = finiteNumber(detail?.memory?.used) ?? finiteNumber(nodeResource.mem)
    const memoryTotal = finiteNumber(detail?.memory?.total) ?? finiteNumber(nodeResource.maxmem)
    const diskUsed = finiteNumber(detail?.rootfs?.used) ?? finiteNumber(nodeResource.disk)
    const diskTotal = finiteNumber(detail?.rootfs?.total) ?? finiteNumber(nodeResource.maxdisk)
    const swapUsed = finiteNumber(detail?.swap?.used)
    const swapTotal = finiteNumber(detail?.swap?.total)
    const sampledAt = now()
    const guests = resources
      .filter((item) => (item?.type === 'lxc' || item?.type === 'qemu') && item.node === nodeResource.node && Number.isInteger(Number(item.vmid)))
      .map((item) => mapGuest(item, sampledAt))
      .sort((a, b) => a.vmid - b.vmid)
    const guestIds = new Set(guests.map((guest) => guest.id))
    for (const id of previousGuestCounters.keys()) if (!guestIds.has(id)) previousGuestCounters.delete(id)

    const storage = resources
      .filter((item) => item?.type === 'storage' && item.node === nodeResource.node)
      .map((item) => ({
        id: typeof item.id === 'string' ? item.id : `storage/${nodeResource.node}/${item.storage}`,
        name: typeof item.storage === 'string' ? item.storage : 'Storage',
        type: typeof item.plugintype === 'string' ? item.plugintype : 'Tidak diketahui',
        status: typeof item.status === 'string' ? item.status : 'unknown',
        ...resourceAmount(item.disk, item.maxdisk),
      }))
      .sort((a, b) => a.name.localeCompare(b.name))

    const cpuInfo = detail?.cpuinfo || {}
    return {
      fetchedAt: new Date(sampledAt).toISOString(),
      node: {
        name: nodeResource.node,
        status: typeof nodeResource.status === 'string' ? nodeResource.status : 'unknown',
        cpu: {
          percent: cpuPercent(detail?.cpu) ?? cpuPercent(nodeResource.cpu),
          cores: finiteNumber(cpuInfo.cpus) ?? finiteNumber(nodeResource.maxcpu),
          model: typeof cpuInfo.model === 'string' ? cpuInfo.model : null,
          sockets: finiteNumber(cpuInfo.sockets),
        },
        memory: resourceAmount(memoryUsed, memoryTotal, { availableBytes: finiteNumber(detail?.memory?.available) }),
        disk: resourceAmount(diskUsed, diskTotal, { availableBytes: finiteNumber(detail?.rootfs?.avail) }),
        swap: resourceAmount(swapUsed, swapTotal, { freeBytes: finiteNumber(detail?.swap?.free) }),
        uptimeSeconds: finiteNumber(detail?.uptime) ?? finiteNumber(nodeResource.uptime),
        loadAverage: loadAverage(detail?.loadavg),
        pveVersion: typeof detail?.pveversion === 'string' ? detail.pveversion : null,
        kernel: typeof detail?.['current-kernel']?.release === 'string' ? detail['current-kernel'].release : null,
        detailsAvailable: Boolean(detail),
        temperature: temperatureResult,
      },
      guests,
      storage,
    }
  }

  return {
    async getOverview() {
      const currentTime = now()
      if (cachedOverview && currentTime - cachedAt < cacheMs) return cachedOverview
      if (pendingRead) return pendingRead
      pendingRead = fetchOverview()
      try {
        cachedOverview = await pendingRead
        cachedAt = now()
        return cachedOverview
      } finally {
        pendingRead = null
      }
    },
  }
}
