import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import mysql from 'mysql2/promise'
import bcrypt from 'bcryptjs'
import { loadStatusThresholds } from './statusThresholds.js'

const schemaPath = new URL('./schema.sql', import.meta.url)

export async function createPool(config) {
  const connection = await mysql.createConnection({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    timezone: 'Z',
  })
  const safeName = config.database
  if (!/^[A-Za-z0-9_]+$/.test(safeName)) throw new Error('DB_NAME hanya boleh berisi huruf, angka, dan garis bawah.')
  await connection.query(`CREATE DATABASE IF NOT EXISTS \`${safeName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`)
  await connection.end()

  const pool = mysql.createPool({
    ...config,
    database: safeName,
    timezone: 'Z',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    dateStrings: true,
  })
  const schema = await readFile(fileURLToPath(schemaPath), 'utf8')
  for (const statement of schema.split(';').map((part) => part.trim()).filter(Boolean)) {
    await pool.query(statement)
  }
  const [columns] = await pool.query(`SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'metric_samples'`, [safeName])
  const existing = new Set(columns.map((column) => column.COLUMN_NAME))
  for (const [name, definition] of [['network_rx_mbps', 'DECIMAL(16,6) NULL'], ['network_tx_mbps', 'DECIMAL(16,6) NULL'], ['network_interfaces', 'TEXT NULL'], ['temperature_c', 'DECIMAL(5,2) NULL'], ['temperature_sensor', 'VARCHAR(255) NULL']]) {
    if (!existing.has(name)) await pool.query(`ALTER TABLE metric_samples ADD COLUMN ${name} ${definition}`)
  }
  await migrateUnifiedSources(pool, safeName)
  await loadStatusThresholds(pool)
  return pool
}

export async function migrateUnifiedSources(pool, database) {
  const additions = {
    monitored_sources: { provider: "VARCHAR(20) NOT NULL DEFAULT 'collector'", device_type: "VARCHAR(20) NOT NULL DEFAULT 'host'", parent_source_id: 'VARCHAR(64) NULL', visible: 'BOOLEAN NOT NULL DEFAULT TRUE', capabilities: 'JSON NULL', runtime_state: "VARCHAR(20) NOT NULL DEFAULT 'running'", details: 'JSON NULL', last_error: 'VARCHAR(255) NULL', last_error_at: 'DATETIME(3) NULL', last_sampled_at: 'DATETIME(3) NULL' },
    metric_samples: { disk_read_bps: 'DOUBLE NULL', disk_write_bps: 'DOUBLE NULL', latency_ms: 'DOUBLE NULL' },
  }
  for (const [table, fields] of Object.entries(additions)) {
    const [columns] = await pool.execute('SELECT COLUMN_NAME, IS_NULLABLE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?', [database, table])
    const names = new Set(columns.map((c) => c.COLUMN_NAME))
    for (const [name, definition] of Object.entries(fields)) if (!names.has(name)) await pool.query(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`)
    if (table === 'metric_samples') {
      for (const [name, type] of [['cpu_percent', 'DECIMAL(5,2)'], ['memory_used_bytes', 'BIGINT UNSIGNED'], ['memory_total_bytes', 'BIGINT UNSIGNED'], ['disk_used_bytes', 'BIGINT UNSIGNED'], ['disk_total_bytes', 'BIGINT UNSIGNED']]) {
        if (columns.find((c) => c.COLUMN_NAME === name)?.IS_NULLABLE === 'NO') await pool.query(`ALTER TABLE metric_samples MODIFY COLUMN ${name} ${type} NULL`)
      }
    }
  }
  await pool.query(`UPDATE monitored_sources s SET last_sampled_at = (SELECT MAX(m.sampled_at) FROM metric_samples m WHERE m.source_id = s.source_id) WHERE s.last_sampled_at IS NULL`)
}

export async function seedAdmin(pool, admin) {
  const [existing] = await pool.execute('SELECT id FROM users WHERE username = ? LIMIT 1', [admin.username])
  if (existing.length) return
  const passwordHash = await bcrypt.hash(admin.password, 12)
  await pool.execute(
    `INSERT INTO users (nip, name, username, email, password_hash, role, status, is_primary)
     VALUES ('', ?, ?, ?, ?, 'Administrator', 'Aktif', TRUE)`,
    [admin.name, admin.username, admin.email, passwordHash],
  )
}
