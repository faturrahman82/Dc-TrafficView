import mysql from 'mysql2/promise'
import ExcelJS from 'exceljs'

export const EXPERIMENT_DATABASES = Array.from({ length: 10 }, (_, index) => `dc_eksperimen_${String(index + 1).padStart(2, '0')}`)
export const DEFAULT_EXPERIMENT_INTERVAL_MS = 60_000
const asUtcDate = (value) => value instanceof Date ? value : new Date(`${String(value).replace(' ', 'T')}Z`)
const toWibDate = (value) => new Date(asUtcDate(value).getTime() + 7 * 60 * 60 * 1000)

export function createDatabaseExperimentPoller({ pool, dbConfig, intervalMs = DEFAULT_EXPERIMENT_INTERVAL_MS, onSample = () => {} }) {
  let timer = null
  let polling = false
  let stopped = false

  async function poll() {
    if (polling || stopped) return
    polling = true
    try {
      for (const databaseName of EXPERIMENT_DATABASES) {
        const sampledAt = new Date()
        let connection
        let result = { reachable: false, latencyMs: null, sizeBytes: null, tableCount: null, error: null }
        try {
          const start = process.hrtime.bigint()
          connection = await mysql.createConnection({
            host: dbConfig.host, port: dbConfig.port, user: dbConfig.user, password: dbConfig.password,
            database: databaseName, connectTimeout: 5000, timezone: 'Z',
          })
          await connection.query('SELECT 1')
          const [[metadata]] = await connection.query(
            `SELECT COUNT(*) AS table_count, COALESCE(SUM(data_length + index_length), 0) AS size_bytes
             FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()`,
          )
          result = {
            reachable: true,
            latencyMs: Number((Number(process.hrtime.bigint() - start) / 1e6).toFixed(2)),
            sizeBytes: Number(metadata.size_bytes),
            tableCount: Number(metadata.table_count),
            error: null,
          }
        } catch (error) {
          result.error = String(error.code || error.message || 'Koneksi gagal').slice(0, 240)
        } finally {
          if (connection) await connection.end().catch(() => {})
        }
        await pool.execute(
          `INSERT INTO database_experiment_samples
           (database_name, sampled_at, reachable, latency_ms, size_bytes, table_count, error_message)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [databaseName, sampledAt, result.reachable, result.latencyMs, result.sizeBytes, result.tableCount, result.error],
        )
        onSample({ databaseName, sampledAt: sampledAt.toISOString(), ...result })
      }
    } finally {
      polling = false
    }
  }

  return {
    start() {
      if (timer || stopped) return
      void poll().catch((error) => console.error('Pencatatan eksperimen database gagal:', error.message))
      timer = setInterval(() => {
        void poll().catch((error) => console.error('Pencatatan eksperimen database gagal:', error.message))
      }, intervalMs)
      timer.unref()
    },
    async stop() {
      stopped = true
      if (timer) clearInterval(timer)
      timer = null
      while (polling) await new Promise((resolve) => setTimeout(resolve, 25))
    },
  }
}

export async function buildDatabaseExperimentWorkbook(rows, { from, to, generatedAt = new Date() } = {}) {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'DC-TrafficView'
  workbook.created = generatedAt
  const summary = workbook.addWorksheet('Ringkasan')
  summary.columns = [{ width: 28 }, { width: 18 }, { width: 18 }, { width: 20 }, { width: 22 }]
  summary.addRow(['Eksperimen koneksi 10 database'])
  summary.addRow(['Rentang mulai', from ? toWibDate(from) : null])
  summary.addRow(['Rentang akhir', to ? toWibDate(to) : null])
  summary.addRow(['Dibuat', toWibDate(generatedAt)])
  summary.addRow([])
  summary.addRow(['Database', 'Jumlah sampel', 'Berhasil', 'Gagal', 'Ketersediaan'])
  for (const name of EXPERIMENT_DATABASES) {
    const group = rows.filter((row) => row.database_name === name)
    const success = group.filter((row) => Boolean(row.reachable)).length
    summary.addRow([name, group.length, success, group.length - success, group.length ? success / group.length : null])
  }
  summary.getRow(6).font = { bold: true, color: { argb: 'FFFFFFFF' } }
  summary.getRow(6).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A5F' } }
  for (const cell of ['B2', 'B3', 'B4']) summary.getCell(cell).numFmt = 'dd/mm/yyyy hh:mm:ss'
  for (let row = 7; row <= 16; row++) summary.getCell(`E${row}`).numFmt = '0.0%'
  const data = workbook.addWorksheet('Sampel', { views: [{ state: 'frozen', ySplit: 1 }] })
  data.columns = [
    { header: 'Database', key: 'database_name', width: 24 },
    { header: 'Waktu sampel', key: 'sampled_at', width: 24 },
    { header: 'Koneksi', key: 'reachable', width: 14 },
    { header: 'Latensi (ms)', key: 'latency_ms', width: 16 },
    { header: 'Ukuran (byte)', key: 'size_bytes', width: 18 },
    { header: 'Jumlah tabel', key: 'table_count', width: 16 },
    { header: 'Kesalahan', key: 'error_message', width: 36 },
  ]
  data.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
  data.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A5F' } }
  for (const row of rows) data.addRow({ ...row, sampled_at: row.sampled_at ? toWibDate(row.sampled_at) : null, reachable: row.reachable ? 'Berhasil' : 'Gagal' })
  data.getColumn('sampled_at').numFmt = 'dd/mm/yyyy hh:mm:ss'
  data.autoFilter = { from: 'A1', to: { row: Math.max(1, rows.length + 1), column: 7 } }
  return workbook
}
