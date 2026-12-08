import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import session from 'express-session'
import MySQLStoreFactory from 'express-mysql-session'
import { Server } from 'socket.io'
import { config } from './config.js'
import { createPool, seedAdmin } from './db.js'
import { createApp } from './app.js'
import { mapSource, toIso } from './metrics.js'
import { pruneOldSamples } from './retention.js'
import { recordSourceStatusAlert } from './alerts.js'
import { createProxmoxReader } from './proxmox.js'
import { createHmonReader } from './hmon.js'
import { createProviderPoller } from './providers.js'
import { createDatabaseExperimentPoller } from './databaseExperiment.js'

const DAY_MS = 24 * 60 * 60 * 1000

async function listSourceStatuses(pool) {
  const [rows] = await pool.query('SELECT * FROM monitored_sources WHERE visible = TRUE ORDER BY source_id')
  return rows.map((row) => ({ id: row.source_id, status: mapSource(row).status, runtimeState: row.runtime_state, collectionStatus: mapSource(row).collectionStatus, lastReceivedAt: row.last_received_at ? toIso(row.last_received_at) : null }))
}

export async function start() {
  const pool = await createPool(config.db)
  await seedAdmin(pool, config.admin)

  const MySQLStore = MySQLStoreFactory(session)
  const sessionStore = new MySQLStore({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    database: config.db.database,
    clearExpired: true,
    checkExpirationInterval: 15 * 60 * 1000,
    expiration: 8 * 60 * 60 * 1000,
  })
  await sessionStore.onReady()

  const sessionMiddleware = session({
    name: 'dctv.sid',
    secret: config.sessionSecret,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.cookieSecure,
      maxAge: 8 * 60 * 60 * 1000,
    },
  })

  const io = new Server({
    cors: { origin: false },
    maxHttpBufferSize: 64 * 1024,
    connectTimeout: 10_000,
  })
  const proxmoxReader = config.proxmox ? createProxmoxReader(config.proxmox) : null
  const hmonReader = config.hmon ? createHmonReader(config.hmon) : null
  const providerPoller = await createProviderPoller({ pool, io, proxmoxReader, hmonReader, autoStart: false })
  const databaseExperimentPoller = createDatabaseExperimentPoller({ pool, dbConfig: config.db })
  const app = createApp({ pool, io, agentTokens: config.agentTokens, sessionMiddleware, proxmoxReader, hmonReader, providerPoller })
  const server = createServer(app)
  io.attach(server)
  io.engine.use(sessionMiddleware)
  io.use(async (socket, next) => {
    try {
      const sessionUser = socket.request.session?.user
      if (!sessionUser) return next(new Error('unauthorized'))
      const [rows] = await pool.execute('SELECT id, nip, name, username, email, role, status, is_primary FROM users WHERE id = ? LIMIT 1', [sessionUser.id])
      if (!rows.length || rows[0].status !== 'Aktif') return next(new Error('unauthorized'))
      const row = rows[0]
      socket.request.session.user = { id: Number(row.id), nip: row.nip, name: row.name, username: row.username, email: row.email, role: row.role, status: row.status, primary: Boolean(row.is_primary) }
      next()
    } catch (error) {
      next(error)
    }
  })
  io.on('connection', (socket) => {
    socket.emit('connection:ready', { connected: true, at: new Date().toISOString() })
  })

  const seenStatuses = new Map()
  const statusTimer = setInterval(async () => {
    try {
      const statuses = await listSourceStatuses(pool)
      for (const item of statuses) {
        if (seenStatuses.get(item.id) !== item.status) {
          seenStatuses.set(item.id, item.status)
          io.emit('source:status', item)
          await recordSourceStatusAlert(pool, item, io)
        }
      }
    } catch (error) {
      console.error('Gagal memperbarui status sumber:', error.message)
    }
  }, 1000)
  statusTimer.unref()

  try { await pruneOldSamples(pool) } catch (error) { console.error('Pembersihan riwayat awal gagal:', error.message) }
  const cleanupTimer = setInterval(() => {
    pruneOldSamples(pool).catch((error) => console.error('Pembersihan riwayat gagal:', error.message))
  }, DAY_MS)
  cleanupTimer.unref()

  await new Promise((resolve, reject) => {
    server.once('error', (error) => { Promise.all([providerPoller.stop(), databaseExperimentPoller.stop()]).finally(() => { sessionStore.close().catch(() => {}); pool.end().catch(() => {}); reject(error) }) })
    server.listen(config.port, config.host, resolve)
  })
  console.log(`Backend berjalan pada http://${config.host}:${config.port}`)
  providerPoller.start()
  databaseExperimentPoller.start()
  console.log(`MySQL aktif: ${config.db.host}:${config.db.port}/${config.db.database}`)
  console.log('Eksperimen 10 database aktif; sampel dicatat setiap 60 detik.')

  let closing = false
  async function shutdown() {
    if (closing) return
    closing = true
    clearInterval(statusTimer)
    clearInterval(cleanupTimer)
    await providerPoller.stop()
    await databaseExperimentPoller.stop()
    await new Promise((resolve) => io.close(resolve))
    await sessionStore.close().catch(() => {})
    await pool.end()
  }
  process.once('SIGINT', () => shutdown().finally(() => process.exit(0)))
  process.once('SIGTERM', () => shutdown().finally(() => process.exit(0)))
  return { app, server, io, pool, sessionStore, shutdown }
}

if (process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === resolve(process.argv[1]).toLowerCase()) {
  start().catch((error) => {
    console.error('Backend gagal dimulai:', error.message)
    process.exitCode = 1
  })
}
