import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmonReader } from '../src/hmon.js'
import { createApp } from '../src/app.js'
import request from 'supertest'

test('reads permitted metrics over authenticated GET and shares cached requests', async () => {
  const calls = []
  const reader = createHmonReader({ baseUrl: 'https://example.com/api/monitor/v1', apiKey: 'secret-test', fetchImpl: async (url, options) => {
    calls.push({ url: String(url), options })
    return { ok: true, json: async () => ({ success: true, data: { cpu: { usage: { usagePercent: 12 } } }, meta: { generatedAt: '2026-11-05T00:00:00Z' } }) }
  } })
  const [a, b] = await Promise.all([reader.getMetrics(), reader.getMetrics()])
  assert.equal(a.data.cpu.usage.usagePercent, 12)
  assert.deepEqual(a, b)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].options.method, 'GET')
  assert.equal(calls[0].options.headers.Authorization, 'Bearer secret-test')
  assert.ok(!JSON.stringify(a).includes('secret-test'))
})

test('dashboard endpoints require a session and reject invalid history ranges', async () => {
  const pool = { execute: async () => [[{ id: 1, name: 'Tester', username: 'tester', role: 'Operator', status: 'Aktif' }]] }
  const reader = { getMetrics: async () => ({ data: { cpu: { usage: { usagePercent: 7 } } } }) }
  const makeApp = (loggedIn) => createApp({ pool, io: { emit() {} }, agentTokens: {}, hmonReader: reader, sessionMiddleware: (req, _res, next) => { req.session = loggedIn ? { user: { id: 1 } } : {}; next() } })
  assert.equal((await request(makeApp(false)).get('/api/vps-teman/metrics')).status, 401)
  assert.equal((await request(makeApp(true)).get('/api/vps-teman/history?minutes=61')).status, 400)
  const response = await request(makeApp(true)).get('/api/vps-teman/metrics')
  assert.equal(response.body.data.cpu.usage.usagePercent, 7)
})

test('validates history bounds and hides upstream errors', async () => {
  const reader = createHmonReader({ baseUrl: 'https://example.com/api/monitor/v1', apiKey: 'secret-test', fetchImpl: async () => ({ ok: false, status: 401 }) })
  assert.throws(() => reader.getHistory(61), /1.*60/)
  await assert.rejects(reader.getMetrics(), (error) => error.status === 502 && !error.message.includes('secret-test'))
})
