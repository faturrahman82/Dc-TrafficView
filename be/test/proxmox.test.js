import test from 'node:test'
import assert from 'node:assert/strict'
import request from 'supertest'
import { createProxmoxReader } from '../src/proxmox.js'
import { createApp } from '../src/app.js'
import { readTemperatures, mapTemperatureSensors, mapHostThermal } from '../src/temperatures.js'

test('thermal endpoint maps measured CPU and sensors for the matching node only', async () => {
  const thermal = { node: 'home', cpu_temp: 70, sensors: { acpitz: 74, x86_pkg_temp: 70, pch_skylake: 68.5, missing: null }, unit: 'celsius' }
  assert.deepEqual(mapHostThermal(thermal, 'other'), [])
  assert.deepEqual(mapHostThermal({ ...thermal, unit: 'fahrenheit' }, 'home'), [])
  const { fetchImpl } = fakeFetch()
  const reader = createProxmoxReader({ baseUrl: 'https://pve.example.test', tokenId: token.id, tokenSecret: token.secret, fetchImpl: (url, options) => String(url).endsWith('/thermal') ? Promise.resolve(new Response(JSON.stringify({ data: thermal }))) : fetchImpl(url, options) })
  const result = await reader.getOverview()
  assert.equal(result.node.temperature.source, 'thermal')
  assert.deepEqual(result.node.temperature.readings, [{ sensor: 'CPU', celsius: 70 }, { sensor: 'acpitz', celsius: 74 }, { sensor: 'x86_pkg_temp', celsius: 70 }, { sensor: 'pch_skylake', celsius: 68.5 }])
})

test('temperature parsing reads actual inputs and rejects missing or malformed readings', () => {
  assert.deepEqual(readTemperatures({ sensorsOutput: JSON.stringify({ coretemp: { 'Package id 0': { temp1_input: 62, temp1_max: 100 } } }) }), [{ sensor: 'coretemp / Package id 0', celsius: 62 }])
  assert.deepEqual(readTemperatures({ sensorsOutput: 'not json' }), [])
  assert.deepEqual(mapTemperatureSensors([{ sensor: 'CPU', temperature: null }, { sensor: 'Core 0', temperature: 55, unit: 'celsius' }]), [{ sensor: 'Core 0', celsius: 55 }])
})

test('unavailable sensor endpoint leaves existing metrics intact and limits sensor retries', async () => {
  const { fetchImpl } = fakeFetch()
  let checks = 0
  const reader = createProxmoxReader({ baseUrl: 'https://pve.example.test', tokenId: token.id, tokenSecret: token.secret, cacheMs: 0, fetchImpl: (url, options) => {
    if (String(url).includes('/hardware/sensors/')) { checks++; return Promise.resolve(new Response('{}', { status: 501 })) }
    return fetchImpl(url, options)
  } })
  assert.equal((await reader.getOverview()).node.cpu.percent, 10)
  assert.deepEqual((await reader.getOverview()).node.temperature.readings, [])
  assert.equal(checks, 1)
})

const token = { id: 'student-monitor@pve!monitor', secret: 'local-test-token-secret' }

function fixtureResources({ netin = 100_000, netout = 20_000 } = {}) {
  return [
    { type: 'node', node: 'home', status: 'online', cpu: 0.125, maxcpu: 4, mem: 5_664_620_544, maxmem: 8_205_877_248, disk: 32_087_056_384, maxdisk: 54_144_356_352, uptime: 121_158 },
    { type: 'lxc', node: 'home', vmid: 101, name: 'ubuntu-server', status: 'running', cpu: 0.072, maxcpu: 1, mem: 1_178_333_184, maxmem: 3_221_225_472, disk: 24_772_292_608, maxdisk: 44_205_015_040, uptime: 121_094, netin, netout },
    { type: 'lxc', node: 'home', vmid: 102, name: 'cloud-drive', status: 'stopped', cpu: 0, maxcpu: 1, mem: 0, maxmem: 1_073_741_824, disk: 0, maxdisk: 17_179_869_184, uptime: 0, netin: 0, netout: 0 },
    { type: 'storage', node: 'home', storage: 'local-lvm', status: 'available', plugintype: 'lvmthin', disk: 43_029_616_394, maxdisk: 53_267_660_800 },
  ]
}

function fakeFetch(resources = fixtureResources()) {
  const calls = []
  const fetchImpl = async (url, options) => {
    calls.push({ url: new URL(url), options })
    const data = String(url).endsWith('/cluster/resources') ? resources : {
      cpu: 0.1,
      uptime: 121_164,
      pveversion: 'pve-manager/9.2.5',
      'current-kernel': { release: '7.0.14-6-pve' },
      cpuinfo: { model: 'Intel Core i5', cpus: 4, sockets: 1 },
      memory: { used: 5_659_746_304, total: 8_205_877_248, free: 448_974_848, available: 2_546_130_944 },
      rootfs: { used: 32_087_007_232, total: 54_144_356_352, avail: 19_429_179_392 },
      swap: { used: 3_227_299_840, total: 8_204_054_528, free: 4_976_754_688 },
      loadavg: ['0.53', '0.76', '0.80'],
    }
    return new Response(JSON.stringify({ data }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  return { fetchImpl, calls }
}

test('Proxmox reader maps actual node, LXC, storage metrics and sends GET only', async () => {
  const { fetchImpl, calls } = fakeFetch()
  const reader = createProxmoxReader({ baseUrl: 'https://pve.example.test', tokenId: token.id, tokenSecret: token.secret, fetchImpl, cacheMs: 0 })

  const overview = await reader.getOverview()

  assert.equal(overview.node.name, 'home')
  assert.equal(overview.node.cpu.percent, 10)
  assert.equal(overview.node.memory.usedBytes, 5_659_746_304)
  assert.equal(overview.node.disk.totalBytes, 54_144_356_352)
  assert.equal(overview.node.cpu.model, 'Intel Core i5')
  assert.equal(overview.guests.length, 2)
  assert.equal(overview.guests[0].name, 'ubuntu-server')
  assert.equal(overview.guests[0].type, 'lxc')
  assert.equal(overview.guests[0].memory.percent, 36.58)
  assert.equal(overview.guests[1].status, 'stopped')
  assert.equal(overview.storage[0].name, 'local-lvm')
  assert.equal(overview.storage[0].usedBytes, 43_029_616_394)
  assert.ok(calls.length >= 2)
  assert.ok(calls.every(({ options, url }) => options.method === 'GET' && url.pathname.startsWith('/api2/json/')))
  assert.ok(calls.every(({ options }) => options.headers.Authorization === `PVEAPIToken=${token.id}=${token.secret}`))
  assert.equal(JSON.stringify(overview).includes(token.secret), false)
})

test('Proxmox guest traffic rates appear only after counter delta is observed', async () => {
  let now = 1_000
  let receiveBytes = 100_000
  const { fetchImpl } = fakeFetch()
  const reader = createProxmoxReader({
    baseUrl: 'https://pve.example.test', tokenId: token.id, tokenSecret: token.secret, fetchImpl: async (url, options) => {
      if (String(url).endsWith('/cluster/resources')) return new Response(JSON.stringify({ data: fixtureResources({ netin: receiveBytes, netout: 20_000 }) }), { status: 200 })
      return fetchImpl(url, options)
    },
    cacheMs: 0,
    now: () => now,
  })

  const first = await reader.getOverview()
  assert.equal(first.guests[0].network.rxMbps, null)
  now += 5_000
  receiveBytes += 625_000
  const second = await reader.getOverview()
  assert.equal(second.guests[0].network.rxMbps, 1)
})

test('Proxmox reader rejects non-HTTPS base URLs and treats upstream errors safely', async () => {
  assert.throws(() => createProxmoxReader({ baseUrl: 'http://pve.example.test', tokenId: token.id, tokenSecret: token.secret }), /HTTPS/)
  const reader = createProxmoxReader({
    baseUrl: 'https://pve.example.test', tokenId: token.id, tokenSecret: token.secret,
    fetchImpl: async () => new Response(JSON.stringify({ errors: 'private upstream detail' }), { status: 403 }),
  })
  await assert.rejects(reader.getOverview(), (error) => error.status === 502 && !error.message.includes('private upstream detail'))
})

test('GET /api/proxmox requires a dashboard session and returns the live reader payload', async () => {
  const payload = { node: { name: 'home', status: 'online' }, guests: [], storage: [], fetchedAt: '2026-11-05T00:00:00.000Z' }
  let reads = 0
  const pool = { execute: async () => [[{ id: 1, nip: '', name: 'Tester', username: 'tester', email: '', role: 'Administrator', status: 'Aktif', is_primary: 1 }]] }
  const app = createApp({
    pool,
    io: { emit() {} },
    agentTokens: {},
    sessionMiddleware: (req, _res, next) => { req.session = { user: { id: 1 } }; next() },
    proxmoxReader: { getOverview: async () => { reads++; return payload } },
  })
  const unauthenticatedApp = createApp({
    pool,
    io: { emit() {} },
    agentTokens: {},
    sessionMiddleware: (req, _res, next) => { req.session = {}; next() },
    proxmoxReader: { getOverview: async () => { reads++; return payload } },
  })

  assert.equal((await request(unauthenticatedApp).get('/api/proxmox')).status, 401)
  const response = await request(app).get('/api/proxmox')
  assert.equal(response.status, 200)
  assert.deepEqual(response.body, payload)
  assert.equal(reads, 1)
})
