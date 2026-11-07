import ExcelJS from 'exceljs'

const GB = 1024 ** 3
const MB = 1024 ** 2
const NAVY = 'FF1F3A5F'
const GAP_FILL = 'FFEDEDED'
const WARN_FILL = 'FFFFE9B3'
const CRIT_FILL = 'FFF8C4C4'
const BAND_FILL = 'FFF4F7FB'

export const XLSX_MAX_ROWS = 200000

const COLUMNS = [
  { header: 'Sumber', key: 'source', width: 20 },
  { header: 'Waktu (WIB)', key: 'time', width: 20, style: { numFmt: 'dd/mm/yyyy hh:mm:ss' } },
  { header: 'CPU (%)', key: 'cpu', width: 10, usage: true },
  { header: 'RAM (%)', key: 'ram', width: 10, usage: true },
  { header: 'RAM terpakai (GB)', key: 'ramUsed', width: 18 },
  { header: 'RAM total (GB)', key: 'ramTotal', width: 16 },
  { header: 'Disk', key: 'mount', width: 10 },
  { header: 'Disk (%)', key: 'disk', width: 10, usage: true },
  { header: 'Disk terpakai (GB)', key: 'diskUsed', width: 18 },
  { header: 'Disk total (GB)', key: 'diskTotal', width: 16 },
  { header: 'RX (Mbps)', key: 'rx', width: 12 },
  { header: 'TX (Mbps)', key: 'tx', width: 12 },
  { header: 'Suhu (°C)', key: 'temp', width: 11 },
  { header: 'Baca disk (MB/s)', key: 'read', width: 17 },
  { header: 'Tulis disk (MB/s)', key: 'write', width: 17 },
  { header: 'Latensi (ms)', key: 'latency', width: 13 },
  { header: 'Status data', key: 'status', width: 16 },
]

const num = (value, divisor = 1, digits = 2) => (value == null ? null : Number((value / divisor).toFixed(digits)))
const isGap = (p) => [p.cpu, p.ram, p.disk, p.networkRxMbps, p.networkTxMbps, p.temperatureC, p.diskReadBps, p.diskWriteBps, p.latencyMs].every((v) => v == null)
const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } })
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000
// Excel menyimpan waktu tanpa zona; geser ke WIB agar sel menampilkan jam lokal.
const toWibDate = (ms) => new Date(ms + WIB_OFFSET_MS)

function stats(values) {
  const present = values.filter((v) => v != null)
  if (!present.length) return { avg: null, max: null }
  return { avg: Number((present.reduce((a, b) => a + b, 0) / present.length).toFixed(1)), max: Number(Math.max(...present).toFixed(1)) }
}

function styleHeader(row) {
  row.height = 30
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 }
    cell.fill = fill(NAVY)
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
    cell.border = { bottom: { style: 'medium', color: { argb: 'FF0F2038' } } }
  })
}

export function countReportRows(sources) {
  return sources.reduce((total, source) => total + source.rows.length, 0)
}

export async function buildMetricsWorkbook(sources, { from, to, generatedAt = new Date() } = {}) {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'DC-TrafficView'
  workbook.created = generatedAt

  const summary = workbook.addWorksheet('Ringkasan', { views: [{ showGridLines: false }] })
  summary.columns = [{ width: 24 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 12 }, { width: 12 }, { width: 12 }, { width: 12 }, { width: 14 }]
  summary.mergeCells('A1:I1')
  summary.getCell('A1').value = 'Laporan Metrik DC-TrafficView'
  summary.getCell('A1').font = { bold: true, size: 18, color: { argb: NAVY } }
  summary.getRow(1).height = 30
  const fmt = (d) => (d ? toWibDate(new Date(d).getTime()).toISOString().replace('T', ' ').slice(0, 19) + ' WIB' : '-')
  summary.getCell('A2').value = 'Rentang'
  summary.getCell('B2').value = `${fmt(from)}  s/d  ${fmt(to)}`
  summary.getCell('A3').value = 'Dibuat'
  summary.getCell('B3').value = fmt(generatedAt)
  summary.getCell('A4').value = 'Catatan'
  summary.getCell('B4').value = 'Baris abu-abu di lembar Data = celah (tidak ada sampel); tidak diisi nilai perkiraan.'
  for (const r of [2, 3, 4]) summary.getCell(`A${r}`).font = { bold: true }

  const head = summary.getRow(6)
  head.values = ['Sumber', 'Total titik', 'Titik berisi', 'Celah', 'CPU rata-rata (%)', 'CPU maks (%)', 'RAM rata-rata (%)', 'RAM maks (%)', 'Kelengkapan']
  styleHeader(head)

  const data = workbook.addWorksheet('Data', { views: [{ state: 'frozen', xSplit: 2, ySplit: 1 }] })
  data.columns = COLUMNS.map(({ header, key, width, style }) => ({ header, key, width, style }))
  styleHeader(data.getRow(1))

  let summaryRow = 7
  for (const source of sources) {
    let filled = 0
    for (const point of source.rows) {
      const gap = isGap(point)
      if (!gap) filled += 1
      const row = data.addRow({
        source: source.sourceName,
        time: toWibDate(point.t),
        cpu: num(point.cpu, 1, 1), ram: num(point.ram, 1, 1),
        ramUsed: num(point.ramUsedBytes, GB), ramTotal: num(point.ramTotalBytes, GB),
        mount: gap ? null : source.diskMount, disk: num(point.disk, 1, 1),
        diskUsed: num(point.diskUsedBytes, GB), diskTotal: num(point.diskTotalBytes, GB),
        rx: num(point.networkRxMbps, 1, 3), tx: num(point.networkTxMbps, 1, 3),
        temp: num(point.temperatureC, 1, 1),
        read: num(point.diskReadBps, MB), write: num(point.diskWriteBps, MB),
        latency: num(point.latencyMs, 1, 1),
        status: gap ? 'Tidak ada data' : 'Ada data',
      })
      if (gap) {
        row.eachCell({ includeEmpty: true }, (cell) => { cell.fill = fill(GAP_FILL); cell.font = { color: { argb: 'FF8A8A8A' }, italic: true } })
      } else {
        if (row.number % 2 === 0) row.eachCell({ includeEmpty: true }, (cell) => { cell.fill = fill(BAND_FILL) })
        COLUMNS.forEach((col, i) => {
          if (!col.usage) return
          const value = row.getCell(i + 1).value
          if (value != null && value >= 90) row.getCell(i + 1).fill = fill(CRIT_FILL)
          else if (value != null && value >= 75) row.getCell(i + 1).fill = fill(WARN_FILL)
        })
      }
    }
    const cpu = stats(source.rows.map((p) => p.cpu))
    const ram = stats(source.rows.map((p) => p.ram))
    const total = source.rows.length
    const r = summary.getRow(summaryRow++)
    r.values = [source.sourceName, total, filled, total - filled, cpu.avg, cpu.max, ram.avg, ram.max, total ? filled / total : null]
    r.getCell(9).numFmt = '0.0%'
    r.eachCell((cell, col) => {
      cell.border = { bottom: { style: 'thin', color: { argb: 'FFD5DCE6' } } }
      if (col > 1) cell.alignment = { horizontal: 'center' }
    })
  }

  data.autoFilter = { from: 'A1', to: { row: 1, column: COLUMNS.length } }
  data.getColumn('time').alignment = { horizontal: 'left' }
  return workbook
}
