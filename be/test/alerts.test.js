import test from 'node:test'
import assert from 'node:assert/strict'
import { metricSeverity, alertTransition, sustainedSeverity, sustainMs } from '../src/alerts.js'

// Menjalankan urutan nilai CPU dengan interval tertentu dan mengembalikan perubahan tingkat alert yang terjadi.
function replay(values, { intervalMs = 1000, durationMs = 10000, warn = 70, crit = 90 } = {}) {
  const store = new Map()
  let active = null
  const events = []
  values.forEach((value, index) => {
    const desired = metricSeverity(value, { warn, crit })
    const next = sustainedSeverity('src:cpu', active, desired, index * intervalMs, durationMs, store)
    if (next !== active) { events.push({ at: index * intervalMs, from: active, to: next }); active = next }
  })
  return events
}

test('classifies warning and critical threshold crossings from actual values', () => {
  const thresholds = { warn: 70, crit: 90 }
  assert.equal(metricSeverity(69.99, thresholds), null)
  assert.equal(metricSeverity(70, thresholds), 'warning')
  assert.equal(metricSeverity(90, thresholds), 'critical')
})

test('missing values never create metric alerts', () => {
  assert.equal(metricSeverity(null, { warn: 70, crit: 90 }), null)
  assert.equal(metricSeverity(Number.NaN, { warn: 70, crit: 90 }), null)
})

test('alert state opens, escalates, resolves, and can open again', () => {
  assert.equal(alertTransition(null, 'warning').eventType, 'opened')
  assert.equal(alertTransition({ state: 'active', severity: 'warning' }, 'critical').eventType, 'severity_changed')
  assert.equal(alertTransition({ state: 'active', severity: 'critical' }, null).eventType, 'resolved')
  assert.equal(alertTransition({ state: 'resolved', severity: 'critical' }, 'warning').eventType, 'opened')
  assert.equal(alertTransition({ state: 'active', severity: 'warning' }, 'warning'), null)
})

test('sustain duration defaults to 10 seconds and can be changed or disabled from the environment', () => {
  assert.equal(sustainMs({}), 10000)
  assert.equal(sustainMs({ ALERT_SUSTAIN_SECONDS: '' }), 10000)
  assert.equal(sustainMs({ ALERT_SUSTAIN_SECONDS: 'abc' }), 10000)
  assert.equal(sustainMs({ ALERT_SUSTAIN_SECONDS: '-5' }), 10000)
  assert.equal(sustainMs({ ALERT_SUSTAIN_SECONDS: '0' }), 0)
  assert.equal(sustainMs({ ALERT_SUSTAIN_SECONDS: '30' }), 30000)
})

test('a short CPU spike never opens an alert', () => {
  assert.deepEqual(replay([5, 5, 100, 100, 5, 5, 5]), [])
})

test('the CPU sequence seen while Ubuntu Web booted does not open or close any alert', () => {
  // Nilai nyata dari log 7 November 2026: 100, 87.9, 100, 55.2, 100, 19.2 pada interval 1 detik.
  assert.deepEqual(replay([100, 87.9, 100, 55.2, 100, 19.2, 20, 18]), [])
})

test('a CPU level held for the full duration opens the alert, and only a sustained recovery resolves it', () => {
  const high = Array(12).fill(95)
  const low = Array(12).fill(10)
  const events = replay([...high, ...low])
  assert.equal(events.length, 2)
  assert.deepEqual(events[0], { at: 10000, from: null, to: 'critical' })
  assert.equal(events[1].to, null)
  assert.ok(events[1].at >= 12000 + 10000)
})

test('a brief dip while an alert is active does not resolve it', () => {
  const events = replay([...Array(12).fill(95), 10, 10, 95, 95, 95])
  assert.deepEqual(events.map((event) => event.to), ['critical'])
})

test('escalation and de-escalation are also held for the full duration', () => {
  const events = replay([...Array(11).fill(75), ...Array(11).fill(95), ...Array(11).fill(75)])
  assert.deepEqual(events.map((event) => event.to), ['warning', 'critical', 'warning'])
})

test('zero duration keeps the previous immediate behavior', () => {
  const events = replay([10, 95, 10], { durationMs: 0 })
  assert.deepEqual(events.map((event) => event.to), ['critical', null])
})
