import test from 'node:test'
import assert from 'node:assert/strict'
import { alertText, notifyAlerts, shouldNotify, webhookUrl } from '../src/notifications.js'

const opened = { event: { type: 'opened', severity: 'warning', sourceId: 'ubuntu-web', sourceName: 'Ubuntu Server Web', message: 'CPU 85.0%; melewati ambang peringatan.' } }
const critical = { event: { type: 'severity_changed', severity: 'critical', sourceId: 'ubuntu-db', message: 'RAM 95.0%; melewati ambang kritis.' } }
const quiet = { event: { type: 'severity_changed', severity: 'warning', sourceId: 'ubuntu-db', message: 'x' } }

test('webhookUrl only accepts http(s) URLs and is disabled when empty', () => {
  assert.equal(webhookUrl({}), null)
  assert.equal(webhookUrl({ ALERT_WEBHOOK_URL: '  ' }), null)
  assert.equal(webhookUrl({ ALERT_WEBHOOK_URL: 'ftp://example.com/x' }), null)
  assert.equal(webhookUrl({ ALERT_WEBHOOK_URL: 'not a url' }), null)
  assert.equal(webhookUrl({ ALERT_WEBHOOK_URL: 'https://example.com/hook' }), 'https://example.com/hook')
})

test('notifies only for opened alerts and critical events', () => {
  assert.equal(shouldNotify(opened.event), true)
  assert.equal(shouldNotify(critical.event), true)
  assert.equal(shouldNotify(quiet.event), false)
  assert.equal(shouldNotify(null), false)
  assert.match(alertText(opened.event), /ALERT BARU \(PERINGATAN\) - Ubuntu Server Web: CPU 85\.0%/)
  assert.match(alertText(critical.event), /\(KRITIS\) - ubuntu-db/)
})

test('posts one JSON webhook per notifiable event and sends nothing without a URL', async () => {
  const calls = []
  const fetchImpl = async (url, init) => { calls.push({ url, body: JSON.parse(init.body), method: init.method }) }
  await Promise.all(notifyAlerts([opened, quiet, critical, {}], { url: 'https://example.com/hook', fetchImpl }))
  assert.equal(calls.length, 2)
  assert.equal(calls[0].method, 'POST')
  assert.equal(calls[0].body.text, calls[0].body.content)
  assert.deepEqual(notifyAlerts([opened], { url: null, fetchImpl }), [])
})

test('a failing webhook never throws into the caller', async () => {
  const original = console.error
  console.error = () => {}
  try {
    const pending = notifyAlerts([opened], { url: 'https://example.com/hook', fetchImpl: async () => { throw new Error('down') } })
    await assert.doesNotReject(Promise.all(pending))
  } finally { console.error = original }
})
