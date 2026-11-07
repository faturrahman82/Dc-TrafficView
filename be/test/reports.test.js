import test from 'node:test'
import assert from 'node:assert/strict'
import { csvCell, serializeMetricsCsv } from '../src/reports.js'

test('CSV cells escape delimiters, quotes, newlines, and spreadsheet formulas', () => {
  assert.equal(csvCell('server,web'), '"server,web"')
  assert.equal(csvCell('say "hi"'), '"say ""hi"""')
  assert.equal(csvCell('=1+1'), "' =1+1".replace("' ", "'"))
  assert.equal(csvCell(null), '')
})

test('metrics CSV includes only supplied bucket rows and leaves missing measurements blank', () => {
  const csv = serializeMetricsCsv([{ sourceId: 'ubuntu-web', sourceName: 'Ubuntu Web', diskMount: '/', rows: [
    { t: 1000, cpu: 12.5, ram: 25, ramUsedBytes: 250, ramTotalBytes: 1000, disk: 50, diskUsedBytes: 500, diskTotalBytes: 1000, networkRxMbps: null, networkTxMbps: null },
    { t: 2000, cpu: null, ram: null, ramUsedBytes: null, ramTotalBytes: null, disk: null, diskUsedBytes: null, diskTotalBytes: null, networkRxMbps: null, networkTxMbps: null },
  ] }])
  assert.match(csv, /source_id,source_name,timestamp_utc,cpu_percent/)
  assert.match(csv, /ubuntu-web,Ubuntu Web,1970-01-01T00:00:01\.000Z,12\.5/)
  assert.match(csv, /1970-01-01T00:00:02\.000Z,,,,,,,,,,/)
  assert.equal(csv.trim().split('\n').length, 3)
})

test('Excel report has summary, formatted headers, converted units, and shaded gap rows', async () => {
  const { buildMetricsWorkbook } = await import('../src/reportXlsx.js')
  const wb = await buildMetricsWorkbook([{ sourceId: 'ubuntu-web', sourceName: 'Ubuntu Web', diskMount: '/', rows: [
    { t: 1000, cpu: 95, ram: 25, ramUsedBytes: 2 * 1024 ** 3, ramTotalBytes: 8 * 1024 ** 3, disk: 50, diskUsedBytes: 1024 ** 3, diskTotalBytes: 2 * 1024 ** 3, networkRxMbps: 1.5, networkTxMbps: null },
    { t: 2000, cpu: null, ram: null, ramUsedBytes: null, ramTotalBytes: null, disk: null, diskUsedBytes: null, diskTotalBytes: null, networkRxMbps: null, networkTxMbps: null },
  ] }], { from: new Date(0), to: new Date(5000) })
  assert.deepEqual(wb.worksheets.map((s) => s.name), ['Ringkasan', 'Data'])
  const data = wb.getWorksheet('Data')
  assert.equal(data.getRow(1).getCell(3).value, 'CPU (%)')
  assert.equal(data.getRow(2).getCell(5).value, 2)
  assert.equal(data.getRow(2).getCell(17).value, 'Ada data')
  assert.equal(data.getRow(2).getCell(3).fill.fgColor.argb, 'FFF8C4C4')
  assert.equal(data.getRow(3).getCell(17).value, 'Tidak ada data')
  assert.equal(data.getRow(3).getCell(3).value, null)
  const summary = wb.getWorksheet('Ringkasan')
  assert.equal(summary.getRow(7).getCell(4).value, 1)
})
