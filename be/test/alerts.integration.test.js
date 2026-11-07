import test from 'node:test'
import assert from 'node:assert/strict'
import mysql from 'mysql2/promise'
import { createPool } from '../src/db.js'
import { recordMetricAlerts } from '../src/alerts.js'

const dbConfig = {
  host: process.env.TEST_MYSQL_HOST || '127.0.0.1',
  port: Number(process.env.TEST_MYSQL_PORT || 3306),
  user: process.env.TEST_MYSQL_USER || 'root',
  password: process.env.TEST_MYSQL_PASSWORD || '',
  database: 'dctv_al_' + process.pid,
}

test('MySQL integration: metric alerts open and resolve only after the sustain duration', async (t) => {
  process.env.ALERT_SUSTAIN_SECONDS = '10'
  const pool = await createPool(dbConfig)
  t.after(async () => {
    await pool.end()
    const root = await mysql.createConnection({ host: dbConfig.host, port: dbConfig.port, user: dbConfig.user, password: dbConfig.password })
    await root.query('DROP DATABASE IF EXISTS ' + dbConfig.database)
    await root.end()
  })

  const t0 = Date.parse('2026-11-07T14:00:00.000Z')
  const at = (seconds) => new Date(t0 + seconds * 1000)
  const record = (seconds, cpuPercent) => recordMetricAlerts(pool, 'debian-vm', { cpuPercent }, at(seconds))
  const state = async () => (await pool.query("SELECT state, severity, message FROM alert_states WHERE source_id='debian-vm' AND alert_key='metric_cpu'"))[0][0]
  const eventTypes = async () => (await pool.query("SELECT event_type FROM alert_events WHERE source_id='debian-vm' AND alert_key='metric_cpu' ORDER BY id"))[0].map((row) => row.event_type)

  // CPU tinggi yang baru berlangsung 5 detik belum membuka alert.
  assert.deepEqual(await record(0, 95), [])
  assert.deepEqual(await record(5, 95), [])
  assert.equal(await state(), undefined)

  // Setelah 10 detik berturut-turut alert dibuka sebagai kritis.
  const opened = await record(10, 95)
  assert.equal(opened.length, 1)
  assert.equal(opened[0].event.type, 'opened')
  assert.equal(opened[0].event.severity, 'critical')
  assert.equal((await state()).state, 'active')
  const openedMessage = (await state()).message
  assert.match(openedMessage, /kritis/)

  // Turun sesaat lalu naik lagi tidak menutup alert dan tidak membuat event baru.
  const dip = await record(11, 10)
  assert.equal(dip[0]?.event ?? null, null)
  assert.equal((await state()).state, 'active')
  assert.equal((await state()).message, openedMessage)
  const back = await record(12, 95)
  assert.equal(back[0]?.event ?? null, null)

  // Pemulihan harus bertahan 10 detik: pada detik ke-22 masih aktif, pada detik ke-23 ditutup.
  await record(13, 10)
  const stillActive = await record(22, 10)
  assert.equal(stillActive[0]?.event ?? null, null)
  assert.equal((await state()).state, 'active')
  const resolved = await record(23, 10)
  assert.equal(resolved[0].event.type, 'resolved')
  assert.equal((await state()).state, 'resolved')

  assert.deepEqual(await eventTypes(), ['opened', 'resolved'])
})
