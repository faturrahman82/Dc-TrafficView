import test from 'node:test'
import assert from 'node:assert/strict'
import mysql from 'mysql2/promise'
import session from 'express-session'
import request from 'supertest'
import { createPool, migrateUnifiedSources, seedAdmin } from '../src/db.js'
import { createProviderPoller, proxmoxSamples, hmonSample } from '../src/providers.js'
import { readSources, storeSample } from '../src/samples.js'
import { createApp } from '../src/app.js'
import { pruneOldSamples } from '../src/retention.js'

// Test ini memeriksa perilaku alert dasar, jadi syarat durasi dimatikan (uji durasi ada di alerts.test.js).
process.env.ALERT_SUSTAIN_SECONDS = '0'

test('unified sources: migration, polling, nullable metrics, history, CSV and recovery', async (t) => {
  const db = { host: process.env.TEST_MYSQL_HOST || '127.0.0.1', port: Number(process.env.TEST_MYSQL_PORT || 3306), user: process.env.TEST_MYSQL_USER || 'root', password: process.env.TEST_MYSQL_PASSWORD || '', database: 'dctv_it_fleet_' + process.pid }
  let pool = await createPool(db)
  const emitted = []
  const io = { emit: (event, payload) => emitted.push({ event, payload }) }
  let poller
  t.after(async () => { await poller?.stop(); await pool.end(); const admin = await mysql.createConnection({ ...db, database: undefined }); await admin.query('DROP DATABASE IF EXISTS ' + db.database); await admin.end() })
  await pool.execute("INSERT INTO metric_samples (source_id,sampled_at,received_at,cpu_percent,disk_mount) VALUES ('debian-vm',UTC_TIMESTAMP(3),UTC_TIMESTAMP(3),12,'/')")
  await migrateUnifiedSources(pool, db.database)
  assert.equal((await pool.query("SELECT cpu_percent FROM metric_samples WHERE source_id='debian-vm'"))[0][0].cpu_percent, '12.00')
  let failure = false, calls = 0
  const node = { name: 'home', status: 'online', cpu: { percent: 10, cores: 4 }, memory: { usedBytes: 100, totalBytes: 200 }, disk: { usedBytes: 100, totalBytes: 500 }, temperature: { readings: [{ sensor: 'CPU', celsius: 70 }], sampledAt: new Date().toISOString() } }
  const guest = (vmid) => ({ id: 'lxc/' + vmid, vmid, type: 'lxc', name: 'ct-' + vmid, status: 'running', cpu: { percent: 1, cores: 1 }, memory: { usedBytes: 20, totalBytes: 100 }, disk: { usedBytes: null, totalBytes: 500 }, network: { rxMbps: null, txMbps: null } })
  const pve = () => ({ fetchedAt: new Date().toISOString(), node, guests: [guest(101), guest(102), guest(103)], storage: [] })
  const hmps = () => ({ generatedAt: new Date().toISOString(), data: { system: { os: 'Ubuntu', platform: 'linux' }, cpu: { usage: { usagePercent: 95 }, logicalCores: 1 }, memory: { usedBytes: 30, totalBytes: 100 }, disk: { volumes: [] }, network: { totalRxBytesPerSec: 125000, totalTxBytesPerSec: 0 }, diskio: { devices: [{ readBytesPerSec: 0, writeBytesPerSec: 100 }] } } })
  assert.equal(proxmoxSamples(pve()).length, 3)
  const offline = proxmoxSamples({ ...pve(), node: { ...node, status: 'offline' } })[0]
  assert.equal(offline.runtimeState, 'offline')
  assert.equal(offline.sample.cpuPercent, null)
  assert.equal(offline.sample.temperatureC, null)
  assert.equal(hmonSample(hmps()).sample.networkRxMbps, 1)
  poller = await createProviderPoller({ pool, io, intervalMs: 100000, proxmoxReader: { getOverview: async () => { calls++; if (failure) throw Error('private error'); return pve() } }, hmonReader: { getMetrics: async () => hmps() } })
  await Promise.all([poller.check(), poller.check()])
  assert.equal(calls, 1)
  const all = await readSources(pool)
  assert.equal(all.length, 8)
  assert.ok(!all.some((s) => s.id.includes('102')))
  assert.equal(all.find((s) => s.id === 'proxmox-lxc-101').parentId, 'proxmox-home')
  assert.equal(all.find((s) => s.id === 'proxmox-lxc-101').sample.diskPercent, null)
  assert.equal(all.find((s) => s.id === 'proxmox-home').sample.temperatureC, 70)
  assert.ok(emitted.some((e) => e.event === 'metrics:update' && e.payload.id === 'hmps-vps'))
  const before = all.find((s) => s.id === 'proxmox-home').lastReceivedAt
  failure = true
  await poller.check()
  assert.equal((await readSources(pool)).find((s) => s.id === 'proxmox-home').lastReceivedAt, before)
  assert.ok(poller.getStatus().proxmox.error)
  failure = false
  await poller.check()
  assert.equal(poller.getStatus().proxmox.error, null)
  const stopped = proxmoxSamples({ ...pve(), fetchedAt: new Date(Date.now() + 100).toISOString(), guests: [{ ...guest(101), status: 'stopped' }] })[1]
  await storeSample({ pool, io }, stopped.id, stopped.sample, stopped)
  const stoppedSource = (await readSources(pool)).find((s) => s.id === stopped.id)
  assert.equal(stoppedSource.status, 'berhenti')
  assert.equal(stoppedSource.sample.cpuPercent, null)
  const empty = hmonSample(hmps())
  empty.sample.sampledAt = new Date(Date.now() + 200)
  empty.sample.cpuPercent = null
  await storeSample({ pool, io }, empty.id, empty.sample, empty)
  assert.equal((await pool.query("SELECT state FROM alert_states WHERE source_id='hmps-vps' AND alert_key='metric_cpu'"))[0][0].state, 'active')
  empty.sample.sampledAt = new Date(Date.now() + 300)
  empty.sample.cpuPercent = 1
  await storeSample({ pool, io }, empty.id, empty.sample, empty)
  assert.equal((await pool.query("SELECT state FROM alert_states WHERE source_id='hmps-vps' AND alert_key='metric_cpu'"))[0][0].state, 'resolved')
  const app = createApp({ pool, io, agentTokens: {}, providerPoller: poller, sessionMiddleware: session({ secret: 'unified-test-session-secret', resave: false, saveUninitialized: false }) })
  await seedAdmin(pool, { username: 'test', password: 'test-password-123456', name: 'Tester', email: '' })
  const client = request.agent(app)
  assert.equal((await client.get('/api/sources/hmps-vps')).status, 401)
  await client.post('/api/auth/login').send({ username: 'test', password: 'test-password-123456' })
  assert.equal((await client.get('/api/overview')).body.counts.registered, 8)
  assert.ok((await client.get('/api/sources/hmps-vps')).body.source.details.cpu)
  assert.equal((await client.get('/api/racks')).body.racks.length, 8)
  const query = new URLSearchParams({ from: new Date(Date.now() - 60000).toISOString(), to: new Date(Date.now() + 1000).toISOString(), sourceIds: all.map((s) => s.id).join(',') })
  const csv = await client.get('/api/reports/metrics.csv?' + query)
  assert.equal(csv.status, 200)
  assert.match(csv.text, /hmps-vps/)
  const history = await client.get('/api/sources/proxmox-lxc-101/history?' + query)
  assert.equal(history.status, 200)
  assert.ok(history.body.rows.some((r) => r.disk === null))
  await poller.stop()
  // Reopening the same database exercises startup migration without deleting history.
  await pool.end()
  pool = await createPool(db)
  assert.equal((await readSources(pool)).length, 8)
  assert.ok((await pool.query("SELECT COUNT(*) AS n FROM metric_samples WHERE source_id='hmps-vps'"))[0][0].n > 0)
  await pool.execute("INSERT INTO metric_samples (source_id,sampled_at,received_at,disk_mount) VALUES ('hmps-vps',UTC_TIMESTAMP(3) - INTERVAL 31 DAY,UTC_TIMESTAMP(3),'/')")
  assert.equal(await pruneOldSamples(pool), 1)
})
