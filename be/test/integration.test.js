import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import session from 'express-session'
import MySQLStoreFactory from 'express-mysql-session'
import { Server } from 'socket.io'
import { io as connectSocket } from 'socket.io-client'
import request from 'supertest'
import mysql from 'mysql2/promise'
import { createPool, seedAdmin } from '../src/db.js'
import { createApp } from '../src/app.js'
import { pruneOldSamples } from '../src/retention.js'
import { recordSourceStatusAlert } from '../src/alerts.js'

// Test ini memeriksa perilaku alert dasar, jadi syarat durasi dimatikan (uji durasi ada di alerts.test.js).
process.env.ALERT_SUSTAIN_SECONDS = '0'
const dbConfig = {
  host: process.env.TEST_MYSQL_HOST || '127.0.0.1',
  port: Number(process.env.TEST_MYSQL_PORT || 3306),
  user: process.env.TEST_MYSQL_USER || 'root',
  password: process.env.TEST_MYSQL_PASSWORD || '',
  database: 'dctv_it_' + process.pid,
}
const tokens = {
  'windows-laptop': 'test-token-windows-0123456789abcdef',
  'debian-vm': 'test-token-debian-0123456789abcdef',
  'ubuntu-web': 'test-token-ubuntu-web-0123456789abcdef',
  'ubuntu-db': 'test-token-ubuntu-db-0123456789abcdef',
}

test('MySQL integration: login, protected metrics, history, Socket.IO, and retention', async (t) => {
  const pool = await createPool(dbConfig)
  const MySQLStore = MySQLStoreFactory(session)
  const sessionStore = new MySQLStore({ clearExpired: false }, pool)
  await sessionStore.onReady()
  const io = new Server({ cors: { origin: false } })
  let socket
  const sessions = session({
    secret: 'test-session-secret-long-enough-for-testing-only',
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax' }, store: sessionStore,
  })
  io.use((socket, next) => socket.request.session?.user ? next() : next(new Error('unauthorized')))
  const app = createApp({ pool, io, agentTokens: tokens, sessionMiddleware: sessions })
  const server = createServer(app)
  io.attach(server)
  io.engine.use(sessions)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const baseUrl = 'http://127.0.0.1:' + address.port
  const client = request.agent(baseUrl)
  const password = 'Testing-password-2026!'
  const admin = { username: 'integration-admin', password, name: 'Integration Admin', email: 'admin@example.test' }

  t.after(async () => {
    socket?.close()
    await new Promise((resolve) => io.close(resolve))
    await pool.end()
    const root = await mysql.createConnection({ host: dbConfig.host, port: dbConfig.port, user: dbConfig.user, password: dbConfig.password })
    await root.query('DROP DATABASE IF EXISTS ' + dbConfig.database)
    await root.end()
  })

  await seedAdmin(pool, admin)
  assert.equal((await client.get('/api/sources')).status, 401)
  assert.equal((await client.get('/api/overview')).status, 401)
  assert.equal((await client.get('/api/alerts')).status, 401)
  assert.equal((await client.get('/api/events')).status, 401)
  assert.equal((await client.post('/api/auth/login').send({ username: admin.username, password: 'wrong-password' })).status, 401)
  const login = await client.post('/api/auth/login').send({ username: admin.username, password })
  assert.equal(login.status, 200)
  assert.equal(login.body.user.role, 'Administrator')
  assert.equal((await client.get('/api/sources')).body.sources.length, 4)
  const initialOverview = await client.get('/api/overview')
  assert.equal(initialOverview.status, 200)
  assert.equal(initialOverview.body.counts.registered, 4)
  assert.equal(initialOverview.body.counts.waiting, 4)
  assert.deepEqual((await client.get('/api/alerts')).body.alerts, [])
  assert.deepEqual((await client.get('/api/events')).body.events, [])
  assert.equal((await client.get('/api/events?limit=501')).status, 400)

  const configuredThresholds = await client.put('/api/settings/thresholds').send({ thresholds: { cpu: { warn: 20, crit: 90 }, ram: { warn: 70, crit: 90 }, disk: { warn: 70, crit: 90 } } })
  assert.equal(configuredThresholds.status, 200)

  const cookie = login.headers['set-cookie'][0].split(';')[0]
  socket = connectSocket(baseUrl, { extraHeaders: { Cookie: cookie }, reconnection: false })
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve)
    socket.once('connect_error', reject)
    setTimeout(() => reject(new Error('Socket.IO tidak terhubung dalam batas waktu.')), 3000).unref()
  })

  const now = Date.now()
  const capturedAt = new Date(now).toISOString()
  const sample = {
    capturedAt, hostname: 'debian-test', platform: 'linux', osName: 'Debian GNU/Linux',
    osVersion: '13', logicalCpuCount: 1, diskMount: '/',
    cpuPercent: 19.25, memoryUsedBytes: 150000000, memoryTotalBytes: 2000000000,
    diskUsedBytes: 4000000000, diskTotalBytes: 20000000000,
  }
  const liveUpdate = new Promise((resolve, reject) => {
    socket.once('metrics:update', resolve)
    setTimeout(() => reject(new Error('Pembaruan metrik tidak disiarkan.')), 3000).unref()
  })
  const liveStatus = new Promise((resolve, reject) => {
    const onStatus = (status) => {
      if (status.id !== 'debian-vm' || status.status !== 'terbaru') return
      socket.off('source:status', onStatus)
      resolve(status)
    }
    socket.on('source:status', onStatus)
    setTimeout(() => reject(new Error('Perubahan status sumber tidak disiarkan.')), 3000).unref()
  })
  const accepted = await request(baseUrl).post('/api/metrics').set('Authorization', 'Bearer ' + tokens['debian-vm']).send(sample)
  assert.equal(accepted.status, 201)
  const update = await liveUpdate
  const statusUpdate = await liveStatus
  assert.equal(update.id, 'debian-vm')
  assert.equal(update.sample.cpuPercent, 19.25)
  assert.ok(statusUpdate.lastReceivedAt)

  const openedAlert = new Promise((resolve, reject) => {
    const onAlert = (alert) => {
      if (alert.sourceId !== 'debian-vm' || alert.key !== 'metric_cpu' || alert.state !== 'active') return
      socket.off('alert:update', onAlert)
      resolve(alert)
    }
    socket.on('alert:update', onAlert)
    setTimeout(() => reject(new Error('Alert CPU baru tidak disiarkan.')), 3000).unref()
  })
  const openedEvent = new Promise((resolve, reject) => {
    const onEvent = (event) => {
      if (event.sourceId !== 'debian-vm' || event.key !== 'metric_cpu' || event.type !== 'opened') return
      socket.off('event:new', onEvent)
      resolve(event)
    }
    socket.on('event:new', onEvent)
    setTimeout(() => reject(new Error('Event pembukaan alert tidak disiarkan.')), 3000).unref()
  })
  const alertSample = { ...sample, capturedAt: new Date(now + 500).toISOString(), cpuPercent: 95 }
  assert.equal((await request(baseUrl).post('/api/metrics').set('Authorization', 'Bearer ' + tokens['debian-vm']).send(alertSample)).status, 201)
  assert.equal((await openedAlert).severity, 'critical')
  assert.equal((await openedEvent).type, 'opened')
  const currentAlerts = await client.get('/api/alerts')
  assert.equal(currentAlerts.body.alerts.length, 1)
  assert.equal(currentAlerts.body.alerts[0].currentValue, 95)

  const resolvedEvent = new Promise((resolve, reject) => {
    const onEvent = (event) => {
      if (event.sourceId !== 'debian-vm' || event.key !== 'metric_cpu' || event.type !== 'resolved') return
      socket.off('event:new', onEvent)
      resolve(event)
    }
    socket.on('event:new', onEvent)
    setTimeout(() => reject(new Error('Event pemulihan alert tidak disiarkan.')), 3000).unref()
  })
  const recoverySample = { ...sample, capturedAt: new Date(now + 750).toISOString(), cpuPercent: 1 }
  assert.equal((await request(baseUrl).post('/api/metrics').set('Authorization', 'Bearer ' + tokens['debian-vm']).send(recoverySample)).status, 201)
  assert.equal((await resolvedEvent).type, 'resolved')
  assert.deepEqual((await client.get('/api/alerts')).body.alerts, [])

  const ubuntuSample = { ...sample, capturedAt: new Date(Date.now() + 1000).toISOString(), hostname: 'server-web', osName: 'Ubuntu 22.04.5 LTS' }
  const ubuntuLiveUpdate = new Promise((resolve, reject) => {
    socket.once('metrics:update', resolve)
    setTimeout(() => reject(new Error('Pembaruan metrik Ubuntu tidak disiarkan.')), 3000).unref()
  })
  const ubuntuAccepted = await request(baseUrl).post('/api/metrics')
    .set('Authorization', 'Bearer ' + tokens['ubuntu-web']).send(ubuntuSample)
  assert.equal(ubuntuAccepted.status, 201)
  assert.equal(ubuntuAccepted.body.sourceId, 'ubuntu-web')
  const ubuntuUpdate = await ubuntuLiveUpdate
  assert.equal(ubuntuUpdate.id, 'ubuntu-web')
  assert.equal(ubuntuUpdate.osName, 'Ubuntu 22.04.5 LTS')
  const ubuntuSource = (await client.get('/api/sources')).body.sources.find((source) => source.id === 'ubuntu-web')
  assert.equal(ubuntuSource.name, 'Ubuntu Server Web')
  assert.equal(ubuntuSource.osName, 'Ubuntu 22.04.5 LTS')

  await pool.execute("UPDATE monitored_sources SET last_received_at = UTC_TIMESTAMP(3) - INTERVAL 31 SECOND WHERE source_id = 'ubuntu-web'")
  const disconnected = (await client.get('/api/sources')).body.sources.find((source) => source.id === 'ubuntu-web')
  assert.equal(disconnected.status, 'terputus')
  const offlineEvent = new Promise((resolve, reject) => {
    const onEvent = (event) => {
      if (event.sourceId !== 'ubuntu-web' || event.key !== 'source_offline' || event.type !== 'opened') return
      socket.off('event:new', onEvent)
      resolve(event)
    }
    socket.on('event:new', onEvent)
    setTimeout(() => reject(new Error('Event sumber terputus tidak disiarkan.')), 3000).unref()
  })
  await recordSourceStatusAlert(pool, disconnected, io)
  assert.equal((await offlineEvent).severity, 'critical')
  assert.ok((await client.get('/api/alerts')).body.alerts.some((alert) => alert.key === 'source_offline'))
  const sourceRecoveryEvent = new Promise((resolve, reject) => {
    const onEvent = (event) => {
      if (event.sourceId !== 'ubuntu-web' || event.key !== 'source_offline' || event.type !== 'resolved') return
      socket.off('event:new', onEvent)
      resolve(event)
    }
    socket.on('event:new', onEvent)
    setTimeout(() => reject(new Error('Pemulihan status sumber tidak disiarkan.')), 3000).unref()
  })
  const ubuntuRecovery = { ...ubuntuSample, capturedAt: new Date(now + 4000).toISOString(), cpuPercent: 1 }
  assert.equal((await request(baseUrl).post('/api/metrics').set('Authorization', 'Bearer ' + tokens['ubuntu-web']).send(ubuntuRecovery)).status, 201)
  assert.equal((await sourceRecoveryEvent).type, 'resolved')

  const reportFrom = new Date(now - 10_000).toISOString()
  const reportTo = new Date(now + 10_000).toISOString()
  const report = await client.get('/api/reports/metrics.csv?from=' + encodeURIComponent(reportFrom) + '&to=' + encodeURIComponent(reportTo) + '&sourceIds=debian-vm')
  assert.equal(report.status, 200)
  assert.match(report.headers['content-type'], /text\/csv/)
  assert.match(report.text, /source_id,source_name,timestamp_utc,cpu_percent/)
  assert.match(report.text, /debian-vm,VM Debian/)
  assert.equal((await client.get('/api/reports/metrics.csv?from=' + encodeURIComponent(reportFrom) + '&to=' + encodeURIComponent(reportTo) + '&sourceIds=unknown')).status, 400)

  const securityAt = new Date(Date.now() + 2000).toISOString()
  const securityEvent = new Promise((resolve, reject) => {
    socket.once('security:update', resolve)
    setTimeout(() => reject(new Error('Snapshot keamanan tidak disiarkan.')), 3000).unref()
  })
  const securityAccepted = await request(baseUrl).post('/api/security')
    .set('Authorization', 'Bearer ' + tokens['ubuntu-web'])
    .send({ checkedAt: securityAt, checks: [{ key: 'firewall', state: 'active', detail: 'UFW aktif' }] })
  assert.equal(securityAccepted.status, 201)
  assert.equal((await securityEvent).sourceId, 'ubuntu-web')

  const rackResponse = await client.get('/api/racks')
  assert.equal(rackResponse.status, 200)
  assert.equal(rackResponse.body.racks.length, 4)
  const ubuntuRack = rackResponse.body.racks.find((rack) => rack.sourceId === 'ubuntu-web')
  assert.equal(ubuntuRack.security.checks[0].state, 'active')
  assert.equal(ubuntuRack.rackName, 'Rack Ubuntu Server Web')
  const renamedRack = await client.put('/api/racks/ubuntu-web').send({ rackName: 'Rack Web A', location: 'Virtual Lab' })
  assert.equal(renamedRack.status, 200)
  assert.equal((await client.get('/api/racks')).body.racks.find((rack) => rack.sourceId === 'ubuntu-web').rackName, 'Rack Web A')
  assert.equal((await client.put('/api/racks/ubuntu-web').send({ rackName: '', location: '' })).status, 400)
  assert.equal((await request(baseUrl).get('/api/racks')).status, 401)

  assert.equal((await request(baseUrl).post('/api/metrics').set('Authorization', 'Bearer wrong')).status, 401)
  assert.equal((await request(baseUrl).post('/api/security').set('Authorization', 'Bearer wrong').send({ checkedAt: securityAt, checks: [] })).status, 401)
  assert.equal((await request(baseUrl).post('/api/security').set('Authorization', 'Bearer ' + tokens['ubuntu-db']).send({ checkedAt: new Date(Date.now() + 3000).toISOString(), checks: [{ key: 'firewall', state: 'fabricated' }] })).status, 400)
  assert.equal((await request(baseUrl).post('/api/metrics').set('Authorization', 'Bearer ' + tokens['debian-vm']).send({ ...sample, cpuPercent: 101 })).status, 400)
  assert.equal((await request(baseUrl).post('/api/metrics').set('Authorization', 'Bearer ' + tokens['debian-vm']).send(sample)).status, 409)

  const sources = (await client.get('/api/sources')).body.sources
  const debian = sources.find((source) => source.id === 'debian-vm')
  assert.equal(debian.status, 'terbaru')
  assert.equal(debian.sample.memoryPercent, 7.5)
  const from = new Date(Date.now() - 10000).toISOString()
  const to = new Date(Date.now() + 500).toISOString()
  const history = await client.get('/api/sources/debian-vm/history?from=' + encodeURIComponent(from) + '&to=' + encodeURIComponent(to))
  assert.equal(history.status, 200)
  assert.ok(history.body.rows.some((row) => row.cpu != null))
  assert.ok(history.body.rows.some((row) => row.cpu === null))

  const oldSample = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000)
  await pool.execute(
    ['INSERT INTO metric_samples',
      '(source_id, sampled_at, received_at, cpu_percent, memory_used_bytes, memory_total_bytes, disk_mount, disk_used_bytes, disk_total_bytes)',
      "VALUES ('debian-vm', ?, UTC_TIMESTAMP(3), 1, 1, 2, '/', 1, 2)"].join(' '),
    [oldSample],
  )
  await pool.execute(
    "INSERT INTO security_snapshots (source_id, checked_at, checks) VALUES ('ubuntu-web', ?, JSON_ARRAY())",
    [oldSample],
  )
  await pool.execute(
    "INSERT INTO alert_events (source_id, alert_key, metric, event_type, severity, current_value, message, occurred_at) VALUES ('ubuntu-web', 'metric_cpu', 'cpu', 'opened', 'warning', 91, 'Old alert event', ?)",
    [oldSample],
  )
  assert.equal(await pruneOldSamples(pool), 3)

  const thresholds = await client.put('/api/settings/thresholds').send({ thresholds: { cpu: { warn: 70, crit: 90 }, ram: { warn: 80, crit: 95 }, disk: { warn: 75, crit: 90 } } })
  assert.equal(thresholds.status, 200)
  assert.equal((await client.post('/api/auth/logout')).status, 204)
  assert.equal((await client.get('/api/sources')).status, 401)
})
