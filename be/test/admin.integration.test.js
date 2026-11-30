import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import session from 'express-session'
import MySQLStoreFactory from 'express-mysql-session'
import { Server } from 'socket.io'
import request from 'supertest'
import mysql from 'mysql2/promise'
import { createPool, seedAdmin } from '../src/db.js'
import { createApp } from '../src/app.js'
import { loadStatusThresholds } from '../src/statusThresholds.js'

// Test ini memeriksa perilaku alert dasar, jadi syarat durasi dimatikan (uji durasi ada di alerts.test.js).
process.env.ALERT_SUSTAIN_SECONDS = '0'
const dbConfig = {
  host: process.env.TEST_MYSQL_HOST || '127.0.0.1',
  port: Number(process.env.TEST_MYSQL_PORT || 3306),
  user: process.env.TEST_MYSQL_USER || 'root',
  password: process.env.TEST_MYSQL_PASSWORD || '',
  database: 'dctv_ia_' + process.pid,
}
const tokens = { 'windows-laptop': 'test-token-windows-0123456789abcdef' }

test('MySQL integration: status thresholds, dynamic sources, audit log, and admin guard', async (t) => {
  const pool = await createPool(dbConfig)
  const sessionStore = new (MySQLStoreFactory(session))({ clearExpired: false }, pool)
  await sessionStore.onReady()
  const io = new Server({ cors: { origin: false } })
  const sessions = session({ secret: 'test-session-secret-long-enough-for-testing-only', resave: false, saveUninitialized: false, store: sessionStore })
  const server = createServer(createApp({ pool, io, agentTokens: tokens, sessionMiddleware: sessions }))
  io.attach(server)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const baseUrl = 'http://127.0.0.1:' + server.address().port
  t.after(async () => {
    await new Promise((resolve) => io.close(resolve))
    await pool.end()
    const root = await mysql.createConnection({ host: dbConfig.host, port: dbConfig.port, user: dbConfig.user, password: dbConfig.password })
    await root.query('DROP DATABASE IF EXISTS ' + dbConfig.database)
    await root.end()
  })

  const password = 'Testing-password-2026!'
  await seedAdmin(pool, { username: 'admin-it', password, name: 'Admin', email: '' })
  const admin = request.agent(baseUrl)
  assert.equal((await admin.post('/api/auth/login').send({ username: 'admin-it', password })).status, 200)

  const defaults = await admin.get('/api/settings/status-thresholds')
  assert.deepEqual(defaults.body.statusThresholds, { freshMs: 5000, staleMs: 30000 })
  assert.equal((await admin.put('/api/settings/status-thresholds').send({ statusThresholds: { freshMs: 500, staleMs: 30000 } })).status, 400)
  assert.equal((await admin.put('/api/settings/status-thresholds').send({ statusThresholds: { freshMs: 10000, staleMs: 40000 } })).status, 200)
  await loadStatusThresholds(pool)
  assert.deepEqual((await admin.get('/api/settings/status-thresholds')).body.statusThresholds, { freshMs: 10000, staleMs: 40000 })
  await admin.put('/api/settings/status-thresholds').send({ statusThresholds: { freshMs: 5000, staleMs: 30000 } })

  assert.equal((await admin.post('/api/sources').send({ sourceId: 'AB', displayName: 'x' })).status, 400)
  const created = await admin.post('/api/sources').send({ sourceId: 'rasp-edge-1', displayName: 'Raspberry Edge', diskMount: '/' })
  assert.equal(created.status, 201)
  assert.ok(created.body.token.startsWith('rasp-edge-1.'))
  assert.equal(created.body.source.token, undefined)
  assert.equal((await admin.post('/api/sources').send({ sourceId: 'rasp-edge-1', displayName: 'Dup' })).status, 409)
  const [[stored]] = await pool.query("SELECT token_hash FROM agent_sources WHERE source_id = 'rasp-edge-1'")
  assert.ok(!created.body.token.includes(stored.token_hash) && stored.token_hash.startsWith('$2'))

  const sample = { capturedAt: new Date().toISOString(), hostname: 'rasp', platform: 'linux', osName: 'Raspbian', osVersion: '12', logicalCpuCount: 4, diskMount: '/', cpuPercent: 10, memoryUsedBytes: 100, memoryTotalBytes: 1000, diskUsedBytes: 100, diskTotalBytes: 1000 }
  assert.equal((await request(baseUrl).post('/api/metrics').set('Authorization', 'Bearer ' + created.body.token).send(sample)).status, 201)
  assert.equal((await request(baseUrl).post('/api/metrics').set('Authorization', 'Bearer rasp-edge-1.salah').send({ ...sample, capturedAt: new Date(Date.now() + 1000).toISOString() })).status, 401)
  assert.equal((await request(baseUrl).post('/api/metrics').set('Authorization', 'Bearer tidak-dikenal').send(sample)).status, 401)
  assert.equal((await admin.get('/api/sources/rasp-edge-1')).body.source.status, 'terbaru')

  const audit = await admin.get('/api/audit-log')
  assert.equal(audit.status, 200)
  const actions = audit.body.entries.map((entry) => entry.action)
  assert.ok(actions.includes('source.create') && actions.includes('settings.status-thresholds'))
  assert.equal(audit.body.entries[0].actor, 'admin-it')
  assert.equal((await admin.get('/api/audit-log?limit=0')).status, 400)

  assert.equal((await admin.post('/api/users').send({ username: 'operator-it', name: 'Operator', password, role: 'Operator' })).status, 201)
  const operator = request.agent(baseUrl)
  assert.equal((await operator.post('/api/auth/login').send({ username: 'operator-it', password })).status, 200)
  assert.equal((await operator.get('/api/audit-log')).status, 403)
  assert.equal((await operator.post('/api/sources').send({ sourceId: 'op-source', displayName: 'x' })).status, 403)
  assert.equal((await operator.put('/api/settings/status-thresholds').send({ statusThresholds: { freshMs: 5000, staleMs: 30000 } })).status, 403)
  assert.equal((await operator.get('/api/settings/status-thresholds')).status, 200)
})
