import express from 'express'
import bcrypt from 'bcryptjs'
import { timingSafeEqual } from 'node:crypto'
import { normalizeSample, toIso } from './metrics.js'
import { normalizeSecuritySnapshot } from './security.js'
import { listActiveAlerts, listAlertEvents } from './alerts.js'
import { serializeMetricsCsv } from './reports.js'
import { buildMetricsWorkbook, countReportRows, XLSX_MAX_ROWS } from './reportXlsx.js'
import { readSources, storeSample } from './samples.js'
import { createAgentSource, findDynamicAgentSource } from './registry.js'
import { getStatusThresholds, saveStatusThresholds } from './statusThresholds.js'
import { listAudit, recordAudit } from './audit.js'
import { EXPERIMENT_DATABASES, buildDatabaseExperimentWorkbook } from './databaseExperiment.js'

const MAX_HISTORY_MS = 30 * 24 * 60 * 60 * 1000
const MAX_HISTORY_POINTS = 1200
const ALLOWED_ROLES = new Set(['Administrator', 'Operator', 'Manajer'])

const publicUser = (row) => ({
  id: Number(row.id), nip: row.nip, name: row.name, username: row.username,
  email: row.email, role: row.role, status: row.status, primary: Boolean(row.is_primary),
})

function isAdmin(req) {
  return req.session?.user?.role === 'Administrator'
}

function authRequired(pool) {
  return async (req, res, next) => {
    if (!req.session?.user) return res.status(401).json({ error: 'Silakan masuk kembali.' })
    try {
      const [rows] = await pool.execute('SELECT id, nip, name, username, email, role, status, is_primary FROM users WHERE id = ? LIMIT 1', [req.session.user.id])
      if (!rows.length || rows[0].status !== 'Aktif') {
        req.session.destroy(() => {})
        return res.status(401).json({ error: 'Sesi tidak lagi aktif. Silakan masuk kembali.' })
      }
      req.session.user = publicUser(rows[0])
      next()
    } catch (error) { next(error) }
  }
}

function adminRequired(req, res, next) {
    if (!isAdmin(req)) return res.status(403).json({ error: 'Akses ini hanya tersedia untuk Administrator.' })
    next()
}

function secureTokenEquals(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

function validateUser(body, { passwordRequired = false } = {}) {
  body = body && typeof body === 'object' && !Array.isArray(body) ? body : {}
  const values = {
    nip: String(body.nip ?? '').trim(),
    name: String(body.name ?? '').trim(),
    username: String(body.username ?? '').trim(),
    email: String(body.email ?? '').trim(),
    role: String(body.role ?? 'Operator'),
    status: String(body.status ?? 'Aktif'),
    password: String(body.password ?? ''),
  }
  if (!values.name || !values.username || values.username.length > 80 || values.name.length > 160) throw new Error('Nama dan nama pengguna wajib diisi.')
  if (values.nip.length > 40 || values.email.length > 190) throw new Error('NIP atau email terlalu panjang.')
  if (values.email && !/^\S+@\S+\.\S+$/.test(values.email)) throw new Error('Format email tidak valid.')
  if (!ALLOWED_ROLES.has(values.role) || !['Aktif', 'Nonaktif'].includes(values.status)) throw new Error('Peran atau status pengguna tidak valid.')
  if (passwordRequired && values.password.length < 12) throw new Error('Kata sandi minimal 12 karakter.')
  if (!passwordRequired && values.password && values.password.length < 12) throw new Error('Kata sandi baru minimal 12 karakter.')
  return values
}

function historyRange(fromValue, toValue, now = Date.now()) {
  const fromMs = Date.parse(fromValue)
  const toMs = Date.parse(toValue)
  const span = toMs - fromMs
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || span <= 0 || span > MAX_HISTORY_MS || fromMs < now - MAX_HISTORY_MS || fromMs > now || toMs > now + 60_000) {
    throw new Error('Rentang riwayat harus valid dan maksimal 30 hari.')
  }
  const bucketMs = Math.max(5000, Math.ceil(span / MAX_HISTORY_POINTS / 5000) * 5000)
  return { fromMs, toMs, fromDate: new Date(fromMs), toDate: new Date(toMs), bucketMs }
}

async function readHistoryRows(pool, sourceId, range) {
  const { fromMs, toMs, fromDate, toDate, bucketMs } = range
  const [rows] = await pool.execute(
    `SELECT FLOOR(TIMESTAMPDIFF(MICROSECOND, '1970-01-01 00:00:00', sampled_at) / 1000 / ?) * ? AS bucket_ms,
      AVG(cpu_percent) AS cpu_percent, AVG(memory_used_bytes) AS memory_used_bytes,
      AVG(memory_total_bytes) AS memory_total_bytes, AVG(disk_used_bytes) AS disk_used_bytes,
      AVG(disk_total_bytes) AS disk_total_bytes, AVG(network_rx_mbps) AS network_rx_mbps,
      AVG(network_tx_mbps) AS network_tx_mbps, MAX(network_interfaces) AS network_interfaces,
      AVG(temperature_c) AS temperature_c, MAX(temperature_sensor) AS temperature_sensor, AVG(disk_read_bps) AS disk_read_bps, AVG(disk_write_bps) AS disk_write_bps, AVG(latency_ms) AS latency_ms
     FROM metric_samples WHERE source_id = ? AND sampled_at >= ? AND sampled_at < ?
     GROUP BY bucket_ms ORDER BY bucket_ms`,
    [bucketMs, bucketMs, sourceId, fromDate, toDate],
  )
  const grouped = new Map(rows.map((row) => [Number(row.bucket_ms), row]))
  const firstBucket = Math.floor(fromMs / bucketMs) * bucketMs
  const lastBucket = Math.floor((toMs - 1) / bucketMs) * bucketMs
  const result = []
  for (let t = firstBucket; t <= lastBucket; t += bucketMs) {
    const row = grouped.get(t)
    result.push(row ? {
      t,
      cpu: row.cpu_percent == null ? null : Number(row.cpu_percent),
      ramUsedBytes: row.memory_used_bytes == null ? null : Number(row.memory_used_bytes),
      ramTotalBytes: row.memory_total_bytes == null ? null : Number(row.memory_total_bytes),
      ram: row.memory_used_bytes != null && Number(row.memory_total_bytes) ? Number(row.memory_used_bytes) / Number(row.memory_total_bytes) * 100 : null,
      diskUsedBytes: row.disk_used_bytes == null ? null : Number(row.disk_used_bytes),
      diskTotalBytes: row.disk_total_bytes == null ? null : Number(row.disk_total_bytes),
      disk: row.disk_used_bytes != null && Number(row.disk_total_bytes) ? Number(row.disk_used_bytes) / Number(row.disk_total_bytes) * 100 : null,
      networkRxMbps: row.network_rx_mbps == null ? null : Number(row.network_rx_mbps),
      networkTxMbps: row.network_tx_mbps == null ? null : Number(row.network_tx_mbps),
      networkInterfaces: row.network_interfaces ? String(row.network_interfaces).split('\n').filter(Boolean) : [],
      temperatureC: row.temperature_c == null ? null : Number(row.temperature_c),
      temperatureSensor: row.temperature_sensor || null,
      diskReadBps: row.disk_read_bps == null ? null : Number(row.disk_read_bps),
      diskWriteBps: row.disk_write_bps == null ? null : Number(row.disk_write_bps),
      latencyMs: row.latency_ms == null ? null : Number(row.latency_ms),
    } : { t, cpu: null, ram: null, ramUsedBytes: null, ramTotalBytes: null, disk: null, diskUsedBytes: null, diskTotalBytes: null, networkRxMbps: null, networkTxMbps: null, networkInterfaces: [], temperatureC: null, temperatureSensor: null, diskReadBps: null, diskWriteBps: null, latencyMs: null })
  }
  return result
}

export function createApp({ pool, io, agentTokens, sessionMiddleware, proxmoxReader = null, hmonReader = null, providerPoller = null }) {
  const app = express()
  app.disable('x-powered-by')
  app.use(express.json({ limit: '16kb', strict: true }))
  app.use(sessionMiddleware)

  app.get('/api/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1')
      res.json({ status: 'ok', database: 'ok', time: new Date().toISOString() })
    } catch {
      res.status(503).json({ status: 'degraded', database: 'unavailable' })
    }
  })

  app.get('/api/proxmox', authRequired(pool), async (_req, res) => {
    if (!proxmoxReader) return res.status(503).json({ error: 'Integrasi Proxmox belum dikonfigurasi pada backend.' })
    try {
      res.json(await proxmoxReader.getOverview())
    } catch (error) {
      console.error('Pengambilan data Proxmox gagal:', error.message)
      res.status(error.status === 500 ? 500 : 502).json({ error: error.message || 'Data Proxmox belum dapat diambil.' })
    }
  })

  app.get('/api/vps-teman/:kind', authRequired(pool), async (req, res) => {
    if (!hmonReader) return res.status(503).json({ error: 'Kunci VPS teman belum dikonfigurasi.' })
    if (!['metrics', 'history', 'bench'].includes(req.params.kind)) return res.status(404).json({ error: 'Data tidak ditemukan.' })
    try {
      const minutes = Number(req.query.minutes ?? 15)
      if (req.params.kind === 'history' && (!Number.isInteger(minutes) || minutes < 1 || minutes > 60)) return res.status(400).json({ error: 'Riwayat harus antara 1 sampai 60 menit.' })
      const result = req.params.kind === 'metrics' ? await hmonReader.getMetrics() : req.params.kind === 'history' ? await hmonReader.getHistory(minutes) : await hmonReader.getBench()
      res.set('Cache-Control', 'no-store').json(result)
    } catch (error) { res.status(error.status || 502).json({ error: error.message || 'Data VPS belum tersedia.' }) }
  })

  async function agentSourceId(req) {
    const token = /^Bearer (.+)$/.exec(req.get('authorization') || '')?.[1]
    const fixed = Object.entries(agentTokens).find(([, value]) => secureTokenEquals(token, value))?.[0]
    if (fixed) return fixed
    return findDynamicAgentSource(pool, token).catch(() => null)
  }

  app.post('/api/metrics', async (req, res, next) => {
    const sourceId = await agentSourceId(req)
    if (!sourceId) return res.status(401).json({ error: 'Token agen tidak valid.' })
    let sample
    try {
      sample = normalizeSample(req.body)
    } catch (error) { return res.status(400).json({ error: error.message }) }

    try {
      const result = await storeSample({ pool, io }, sourceId, sample)
      if (!result.accepted) return res.status(409).json({ error: 'Sampel dengan waktu tersebut sudah diterima atau lebih lama dari sampel terbaru.' })
      res.status(201).json(result)
    } catch (error) {
      console.error('Gagal menyimpan sampel metrik:', error.message)
      res.status(500).json({ error: 'Sampel belum dapat disimpan.' })
    }
  })

  app.post('/api/security', async (req, res, next) => {
    const sourceId = await agentSourceId(req)
    if (!sourceId) return res.status(401).json({ error: 'Token agen tidak valid.' })
    let snapshot
    try { snapshot = normalizeSecuritySnapshot(req.body) } catch (error) { return res.status(400).json({ error: error.message }) }
    try {
      await pool.execute('INSERT INTO security_snapshots (source_id, checked_at, checks) VALUES (?, ?, ?)', [sourceId, snapshot.checkedAt, JSON.stringify(snapshot.checks)])
      const update = { sourceId, checkedAt: snapshot.checkedAt.toISOString(), checks: snapshot.checks }
      io.emit('security:update', update)
      return res.status(201).json({ accepted: true, sourceId, checkedAt: update.checkedAt })
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Pemeriksaan keamanan dengan waktu tersebut sudah diterima.' })
      next(error)
    }
  })

  app.post('/api/auth/login', async (req, res, next) => {
    try {
      const username = String(req.body?.username ?? '').trim()
      const password = String(req.body?.password ?? '')
      if (!username || !password) return res.status(400).json({ error: 'Isi nama pengguna dan kata sandi.' })
      const [rows] = await pool.execute('SELECT * FROM users WHERE username = ? LIMIT 1', [username])
      const account = rows[0]
      if (!account || account.status !== 'Aktif' || !(await bcrypt.compare(password, account.password_hash))) {
        return res.status(401).json({ error: 'Nama pengguna atau kata sandi salah.' })
      }
      req.session.regenerate((error) => {
        if (error) return next(error)
        req.session.user = publicUser(account)
        req.session.save((saveError) => {
          if (saveError) return next(saveError)
          return res.json({ user: req.session.user })
        })
      })
    } catch (error) { next(error) }
  })

  app.get('/api/auth/me', authRequired(pool), (req, res) => res.json({ user: req.session.user }))
  app.post('/api/auth/logout', authRequired(pool), (req, res, next) => {
    req.session.destroy((error) => {
      if (error) return next(error)
      res.clearCookie('dctv.sid', { httpOnly: true, sameSite: 'lax', secure: req.secure })
      res.status(204).end()
    })
  })

  app.get('/api/sources', authRequired(pool), async (_req, res, next) => {
    try {
      res.json({ sources: await readSources(pool) })
    } catch (error) { next(error) }
  })

  app.get('/api/overview', authRequired(pool), async (_req, res, next) => {
    try {
      const [sources, alerts] = await Promise.all([readSources(pool), listActiveAlerts(pool)])
      const counts = {
        registered: sources.length,
        active: sources.filter((source) => source.status === 'terbaru').length,
        delayed: sources.filter((source) => source.status === 'kedaluwarsa').length,
        disconnected: sources.filter((source) => source.status === 'terputus').length,
        waiting: sources.filter((source) => source.status === 'menunggu').length,
        stopped: sources.filter((source) => source.status === 'berhenti').length,
        offline: sources.filter((source) => source.status === 'offline').length,
        activeAlerts: alerts.length,
      }
      res.json({ generatedAt: new Date().toISOString(), counts, sources, alerts })
    } catch (error) { next(error) }
  })

  app.get('/api/alerts', authRequired(pool), async (_req, res, next) => {
    try { res.json({ alerts: await listActiveAlerts(pool) }) }
    catch (error) { next(error) }
  })

  app.get('/api/events', authRequired(pool), async (req, res, next) => {
    try {
      const limit = req.query.limit == null ? 100 : Number(req.query.limit)
      if (!Number.isInteger(limit) || limit < 1 || limit > 500) return res.status(400).json({ error: 'Limit event harus berupa angka 1 sampai 500.' })
      const hasFrom = req.query.from != null
      const hasTo = req.query.to != null
      if (hasFrom !== hasTo) return res.status(400).json({ error: 'Filter waktu harus menyertakan from dan to.' })
      let from = null
      let to = null
      if (hasFrom) {
        const range = historyRange(req.query.from, req.query.to)
        from = range.fromDate
        to = range.toDate
      }
      res.json({ events: await listAlertEvents(pool, { limit, from, to }) })
    } catch (error) {
      if (error instanceof Error && !error.code) return res.status(400).json({ error: error.message })
      next(error)
    }
  })

  async function loadReport(req) {
    const range = historyRange(req.query.from, req.query.to)
    const requestedIds = req.query.sourceIds == null || req.query.sourceIds === ''
      ? null
      : [...new Set(String(req.query.sourceIds).split(',').map((id) => id.trim()).filter(Boolean))]
    if (requestedIds && (!requestedIds.length || requestedIds.length > 100 || requestedIds.some((id) => !/^[a-z0-9-]{1,64}$/i.test(id)))) {
      const error = new Error('Pilih satu sampai 100 sumber yang valid.')
      throw error
    }
    const [sources] = requestedIds
      ? await pool.query(`SELECT source_id, display_name, disk_mount FROM monitored_sources WHERE visible = TRUE AND source_id IN (${requestedIds.map(() => '?').join(',')}) ORDER BY source_id`, requestedIds)
      : await pool.query('SELECT source_id, display_name, disk_mount FROM monitored_sources WHERE visible = TRUE ORDER BY source_id')
    if (!sources.length || (requestedIds && sources.length !== requestedIds.length)) throw new Error('Sumber laporan tidak ditemukan.')
    const contents = await Promise.all(sources.map(async (source) => ({
      sourceId: source.source_id,
      sourceName: source.display_name,
      diskMount: source.disk_mount,
      rows: await readHistoryRows(pool, source.source_id, range),
    })))
    return { range, contents }
  }

  app.get('/api/reports/metrics.csv', authRequired(pool), async (req, res, next) => {
    try {
      const { contents } = await loadReport(req)
      const csv = serializeMetricsCsv(contents)
      const date = new Date().toISOString().slice(0, 10)
      res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="dctrafficview-report-${date}.csv"`, 'Cache-Control': 'no-store' })
      res.send(`﻿${csv}`)
    } catch (error) {
      if (error instanceof Error && !error.code) return res.status(400).json({ error: error.message })
      next(error)
    }
  })

  app.get('/api/reports/metrics.xlsx', authRequired(pool), async (req, res, next) => {
    try {
      const { range, contents } = await loadReport(req)
      if (countReportRows(contents) > XLSX_MAX_ROWS) return res.status(400).json({ error: `Laporan Excel dibatasi ${XLSX_MAX_ROWS.toLocaleString('id-ID')} baris. Persempit rentang atau kurangi sumber, atau unduh CSV.` })
      const workbook = await buildMetricsWorkbook(contents, { from: range.fromDate, to: range.toDate })
      const date = new Date().toISOString().slice(0, 10)
      res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="dctrafficview-report-${date}.xlsx"`, 'Cache-Control': 'no-store' })
      await workbook.xlsx.write(res)
      res.end()
    } catch (error) {
      if (res.headersSent) return res.end()
      if (error instanceof Error && !error.code) return res.status(400).json({ error: error.message })
      next(error)
    }
  })

  function databaseExperimentRange(req) {
    const toMs = req.query.to == null ? Date.now() : Date.parse(String(req.query.to))
    const fromMs = req.query.from == null ? toMs - 72 * 60 * 60 * 1000 : Date.parse(String(req.query.from))
    if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs || toMs > Date.now() + 60_000 || toMs - fromMs > MAX_HISTORY_MS) {
      throw new Error('Rentang eksperimen harus valid dan maksimal 30 hari.')
    }
    return { from: new Date(fromMs), to: new Date(toMs) }
  }

  async function loadDatabaseExperiment(range, limit = 200000) {
    const [rows] = await pool.execute(
      `SELECT database_name, sampled_at, reachable, latency_ms, size_bytes, table_count, error_message
       FROM database_experiment_samples WHERE sampled_at >= ? AND sampled_at < ?
       ORDER BY sampled_at ASC, database_name ASC LIMIT ?`,
      [range.from, range.to, limit],
    )
    return rows
  }

  app.get('/api/reports/databases', authRequired(pool), async (req, res, next) => {
    try {
      const range = databaseExperimentRange(req)
      const [summaryRows] = await pool.execute(
        `SELECT database_name, COUNT(*) AS sample_count, SUM(reachable = TRUE) AS success_count,
           AVG(latency_ms) AS average_latency_ms, MAX(size_bytes) AS max_size_bytes,
           MAX(table_count) AS table_count, MAX(sampled_at) AS last_sampled_at
         FROM database_experiment_samples WHERE sampled_at >= ? AND sampled_at < ? GROUP BY database_name`,
        [range.from, range.to],
      )
      const rows = await loadDatabaseExperiment(range, 5000)
      const byName = new Map(summaryRows.map((row) => [row.database_name, row]))
      res.set('Cache-Control', 'no-store').json({
        range: { from: range.from.toISOString(), to: range.to.toISOString() },
        intervalSeconds: 60,
        targets: EXPERIMENT_DATABASES.map((name) => {
          const row = byName.get(name)
          const samples = Number(row?.sample_count || 0)
          const successes = Number(row?.success_count || 0)
          return {
            databaseName: name, samples, successes, failures: samples - successes,
            availability: samples ? successes / samples * 100 : null,
            averageLatencyMs: row?.average_latency_ms == null ? null : Number(row.average_latency_ms),
            sizeBytes: row?.max_size_bytes == null ? null : Number(row.max_size_bytes),
            tableCount: row?.table_count == null ? null : Number(row.table_count),
            lastSampledAt: row?.last_sampled_at || null,
          }
        }),
        rows: rows.map((row) => ({ ...row, sampled_at: new Date(`${String(row.sampled_at).replace(' ', 'T')}Z`).toISOString(), reachable: Boolean(row.reachable) })),
        truncated: Number(summaryRows.reduce((sum, row) => sum + Number(row.sample_count), 0)) > rows.length,
      })
    } catch (error) {
      if (!error.code) return res.status(400).json({ error: error.message })
      next(error)
    }
  })

  app.get('/api/reports/databases.xlsx', authRequired(pool), async (req, res, next) => {
    try {
      const range = databaseExperimentRange(req)
      const rows = await loadDatabaseExperiment(range)
      if (rows.length >= 200000) return res.status(400).json({ error: 'Ekspor dibatasi 200.000 sampel; persempit rentang waktunya.' })
      const workbook = await buildDatabaseExperimentWorkbook(rows, range)
      const date = new Date().toISOString().slice(0, 10)
      res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="dc-trafficview-eksperimen-database-${date}.xlsx"`, 'Cache-Control': 'no-store' })
      await workbook.xlsx.write(res)
      res.end()
    } catch (error) {
      if (res.headersSent) return res.end()
      if (!error.code) return res.status(400).json({ error: error.message })
      next(error)
    }
  })

  app.post('/api/sources', authRequired(pool), adminRequired, async (req, res, next) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {}
      const created = await createAgentSource(pool, {
        sourceId: String(body.sourceId ?? '').trim().toLowerCase(),
        displayName: String(body.displayName ?? '').trim(),
        diskMount: String(body.diskMount ?? '/').trim() || '/',
        kind: String(body.kind ?? 'linux'),
        actorUserId: req.session.user.id,
      })
      await recordAudit(pool, req.session.user, 'source.create', created.sourceId, { displayName: created.displayName, kind: created.kind })
      const { token, ...source } = created
      res.status(201).json({ source, token })
    } catch (error) {
      if (error.code === 'VALIDATION') return res.status(400).json({ error: error.message })
      if (error.code === 'DUPLICATE') return res.status(409).json({ error: error.message })
      next(error)
    }
  })

  app.get('/api/settings/status-thresholds', authRequired(pool), (_req, res) => res.json({ statusThresholds: getStatusThresholds() }))

  app.put('/api/settings/status-thresholds', authRequired(pool), adminRequired, async (req, res, next) => {
    try {
      const before = getStatusThresholds()
      const saved = await saveStatusThresholds(pool, req.body?.statusThresholds)
      await recordAudit(pool, req.session.user, 'settings.status-thresholds', 'status', { before, after: saved })
      res.json({ statusThresholds: saved })
    } catch (error) {
      if (error instanceof Error && !error.code) return res.status(400).json({ error: error.message })
      next(error)
    }
  })

  app.get('/api/audit-log', authRequired(pool), adminRequired, async (req, res, next) => {
    try {
      const limit = req.query.limit == null ? 100 : Number(req.query.limit)
      if (!Number.isInteger(limit) || limit < 1 || limit > 500) return res.status(400).json({ error: 'Limit log harus berupa angka 1 sampai 500.' })
      res.json({ entries: await listAudit(pool, limit) })
    } catch (error) { next(error) }
  })

  app.get('/api/sources/:id/history', authRequired(pool), async (req, res, next) => {
    try {
      const sourceId = req.params.id
      const range = historyRange(req.query.from, req.query.to)
      const [sources] = await pool.execute('SELECT source_id FROM monitored_sources WHERE source_id = ? AND visible = TRUE', [sourceId])
      if (!sources.length) return res.status(404).json({ error: 'Sumber tidak ditemukan.' })
      const rows = await readHistoryRows(pool, sourceId, range)
      res.json({ sourceId, from: range.fromDate.toISOString(), to: range.toDate.toISOString(), bucketMs: range.bucketMs, rows })
    } catch (error) {
      if (error instanceof Error && !error.code) return res.status(400).json({ error: error.message })
      next(error)
    }
  })

  app.get('/api/sources/:id', authRequired(pool), async (req, res, next) => {
    try {
      const [source] = await readSources(pool, req.params.id, true)
      if (!source) return res.status(404).json({ error: 'Sumber tidak ditemukan.' })
      res.json({ source })
    } catch (error) { next(error) }
  })
  app.get('/api/integrations', authRequired(pool), (_req, res) => res.json({ integrations: providerPoller?.getStatus() || {} }))
  app.post('/api/integrations/check', authRequired(pool), adminRequired, async (_req, res, next) => {
    try { await providerPoller?.check(); await recordAudit(pool, _req.session.user, 'integrations.check', 'proxmox,hmon'); res.json({ integrations: providerPoller?.getStatus() || {} }) } catch (error) { next(error) }
  })

  app.get('/api/racks', authRequired(pool), async (_req, res, next) => {
    try {
      const [rows] = await pool.query(
        `SELECT s.source_id, s.display_name, s.hostname, s.platform, s.os_name, s.os_version, s.provider, s.parent_source_id,
          r.rack_name, r.location, security.checked_at AS security_checked_at, security.checks AS security_checks
         FROM monitored_sources s
         LEFT JOIN rack_metadata r ON r.source_id = s.source_id
         LEFT JOIN security_snapshots security ON security.source_id = s.source_id AND security.id = (
           SELECT newest.id FROM security_snapshots newest WHERE newest.source_id = s.source_id ORDER BY newest.checked_at DESC LIMIT 1
         )
         WHERE s.visible = TRUE ORDER BY s.source_id`,
      )
      res.json({ racks: rows.map((row) => ({
        id: row.source_id,
        sourceId: row.source_id,
        provider: row.provider,
        parentId: row.parent_source_id,
        sourceName: row.display_name,
        rackName: row.rack_name || `Rack ${row.display_name}`,
        location: row.location || '',
        hostname: row.hostname,
        platform: row.platform,
        osName: row.os_name,
        osVersion: row.os_version,
        security: row.security_checked_at ? {
          checkedAt: toIso(row.security_checked_at),
          checks: typeof row.security_checks === 'string' ? JSON.parse(row.security_checks) : row.security_checks,
        } : null,
      })) })
    } catch (error) { next(error) }
  })

  app.put('/api/racks/:sourceId', authRequired(pool), adminRequired, async (req, res, next) => {
    try {
      const sourceId = req.params.sourceId
      const rackName = String(req.body?.rackName ?? '').trim()
      const location = String(req.body?.location ?? '').trim()
      if (!rackName || rackName.length > 120 || location.length > 160) {
        return res.status(400).json({ error: 'Nama rack wajib diisi (maksimal 120 karakter); lokasi maksimal 160 karakter.' })
      }
      const [sources] = await pool.execute('SELECT source_id FROM monitored_sources WHERE source_id = ? AND visible = TRUE', [sourceId])
      if (!sources.length) return res.status(404).json({ error: 'Sumber tidak ditemukan.' })
      await pool.execute(
        `INSERT INTO rack_metadata (source_id, rack_name, location) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE rack_name = VALUES(rack_name), location = VALUES(location)`,
        [sourceId, rackName, location || null],
      )
      await recordAudit(pool, req.session.user, 'rack.update', sourceId, { rackName, location })
      res.json({ sourceId, rackName, location })
    } catch (error) { next(error) }
  })

  app.get('/api/settings/thresholds', authRequired(pool), async (_req, res, next) => {
    try {
      const [rows] = await pool.query('SELECT metric, warn, crit FROM metric_thresholds')
      res.json({ thresholds: Object.fromEntries(rows.map((row) => [row.metric, { warn: Number(row.warn), crit: Number(row.crit) }])) })
    } catch (error) { next(error) }
  })

  app.put('/api/settings/thresholds', authRequired(pool), adminRequired, async (req, res, next) => {
    try {
      const thresholds = req.body?.thresholds
      for (const metric of ['cpu', 'ram', 'disk']) {
        const warn = Number(thresholds?.[metric]?.warn)
        const crit = Number(thresholds?.[metric]?.crit)
        if (!Number.isInteger(warn) || !Number.isInteger(crit) || warn < 1 || warn >= crit || crit > 100) {
          return res.status(400).json({ error: `Ambang ${metric.toUpperCase()} harus memenuhi 1 ≤ peringatan < kritis ≤ 100.` })
        }
      }
      const connection = await pool.getConnection()
      try {
        await connection.beginTransaction()
        for (const metric of ['cpu', 'ram', 'disk']) {
          await connection.execute('UPDATE metric_thresholds SET warn = ?, crit = ? WHERE metric = ?', [Number(thresholds[metric].warn), Number(thresholds[metric].crit), metric])
        }
        await connection.commit()
      } catch (error) { await connection.rollback(); throw error } finally { connection.release() }
      await recordAudit(pool, req.session.user, 'settings.thresholds', 'cpu,ram,disk', thresholds)
      res.json({ thresholds })
    } catch (error) { next(error) }
  })

  app.get('/api/users', authRequired(pool), async (_req, res, next) => {
    try {
      const [rows] = await pool.query('SELECT id, nip, name, username, email, role, status, is_primary FROM users ORDER BY id')
      res.json({ users: rows.map(publicUser) })
    } catch (error) { next(error) }
  })

  app.post('/api/users', authRequired(pool), adminRequired, async (req, res, next) => {
    try {
      const user = validateUser(req.body, { passwordRequired: true })
      const hash = await bcrypt.hash(user.password, 12)
      const [result] = await pool.execute(
        'INSERT INTO users (nip, name, username, email, password_hash, role, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [user.nip, user.name, user.username, user.email, hash, user.role, user.status],
      )
      await recordAudit(pool, req.session.user, 'user.create', user.username, { role: user.role, status: user.status })
      res.status(201).json({ user: publicUser({ ...user, id: result.insertId, is_primary: 0 }) })
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Nama pengguna sudah dipakai.' })
      if (error instanceof Error && !error.code) return res.status(400).json({ error: error.message })
      next(error)
    }
  })

  app.put('/api/users/:id', authRequired(pool), adminRequired, async (req, res, next) => {
    try {
      const id = Number(req.params.id)
      if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'ID pengguna tidak valid.' })
      const user = validateUser(req.body)
      const [found] = await pool.execute('SELECT id, is_primary, role, status FROM users WHERE id = ?', [id])
      if (!found.length) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' })
      const old = found[0]
      if (old.is_primary && (user.role !== 'Administrator' || user.status !== 'Aktif' || user.username !== req.session.user.username)) {
        return res.status(400).json({ error: 'Akun administrator utama tidak dapat diganti nama, dinonaktifkan, atau diturunkan perannya.' })
      }
      if (old.role === 'Administrator' && (user.role !== 'Administrator' || user.status !== 'Aktif')) {
        const [[{ count }]] = await pool.query("SELECT COUNT(*) AS count FROM users WHERE role = 'Administrator' AND status = 'Aktif'")
        if (Number(count) <= 1) return res.status(400).json({ error: 'Setidaknya satu Administrator aktif harus tetap tersedia.' })
      }
      if (user.password) {
        const hash = await bcrypt.hash(user.password, 12)
        await pool.execute('UPDATE users SET nip=?, name=?, username=?, email=?, password_hash=?, role=?, status=? WHERE id=?', [user.nip, user.name, user.username, user.email, hash, user.role, user.status, id])
      } else {
        await pool.execute('UPDATE users SET nip=?, name=?, username=?, email=?, role=?, status=? WHERE id=?', [user.nip, user.name, user.username, user.email, user.role, user.status, id])
      }
      await recordAudit(pool, req.session.user, 'user.update', user.username, { role: user.role, status: user.status, passwordChanged: Boolean(user.password) })
      if (id === req.session.user.id) req.session.user = publicUser({ ...user, id, is_primary: old.is_primary })
      res.json({ user: publicUser({ ...user, id, is_primary: old.is_primary }) })
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Nama pengguna sudah dipakai.' })
      if (error instanceof Error && !error.code) return res.status(400).json({ error: error.message })
      next(error)
    }
  })

  app.delete('/api/users/:id', authRequired(pool), adminRequired, async (req, res, next) => {
    try {
      const id = Number(req.params.id)
      if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'ID pengguna tidak valid.' })
      if (id === req.session.user.id) return res.status(400).json({ error: 'Akun yang sedang dipakai tidak dapat dihapus.' })
      const [found] = await pool.execute('SELECT id, role, status, is_primary FROM users WHERE id = ?', [id])
      if (!found.length || found[0].is_primary) return res.status(404).json({ error: 'Pengguna tidak ditemukan atau merupakan akun utama.' })
      if (found[0].role === 'Administrator' && found[0].status === 'Aktif') {
        const [[{ count }]] = await pool.query("SELECT COUNT(*) AS count FROM users WHERE role = 'Administrator' AND status = 'Aktif'")
        if (Number(count) <= 1) return res.status(400).json({ error: 'Setidaknya satu Administrator aktif harus tetap tersedia.' })
      }
      const [result] = await pool.execute('DELETE FROM users WHERE id = ? AND is_primary = FALSE', [id])
      if (!result.affectedRows) return res.status(404).json({ error: 'Pengguna tidak ditemukan atau merupakan akun utama.' })
      await recordAudit(pool, req.session.user, 'user.delete', String(id))
      res.status(204).end()
    } catch (error) { next(error) }
  })

  app.use((req, res) => res.status(404).json({ error: `Rute ${req.method} ${req.path} tidak ditemukan.` }))
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error)
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Isi JSON tidak valid.' })
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Data dengan nilai unik tersebut sudah ada.' })
    console.error('Kesalahan API:', error.message)
    res.status(500).json({ error: 'Terjadi kesalahan pada backend.' })
  })
  return app
}
