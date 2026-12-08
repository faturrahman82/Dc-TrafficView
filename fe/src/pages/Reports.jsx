import { useEffect, useMemo, useState } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { Database, Download, FileBarChart, RefreshCw } from 'lucide-react'
import { api } from '../lib/api'
import { queryKeys } from '../lib/queryClient'
import { supportsMetric } from '../lib/sources'
import { useMonitor } from '../context/MonitorContext'
import { Card, PageHead } from '../components/ui'
import { ComparisonChart } from '../components/monitoring'
import { bytes, dateTime, fromLocalInput, toLocalInput } from '../lib/format'
import { historyStats, mergeHistory, METRICS, metricText as formatMetricText } from '../lib/monitoring'

const HOUR = 60 * 60 * 1000
const MAX_RANGE = 30 * 24 * HOUR

function reportMetric(sourceRows, key) {
  return historyStats(sourceRows, key)
}

function requestRange(from, to) {
  const fromMs = fromLocalInput(from)
  const toMs = fromLocalInput(to)
  if (fromMs == null || toMs == null || toMs <= fromMs) return { error: 'Waktu akhir harus lebih besar dari waktu awal.' }
  if (toMs > Date.now() + 60_000) return { error: 'Waktu akhir tidak boleh di masa depan.' }
  if (toMs - fromMs > MAX_RANGE) return { error: 'Rentang laporan maksimal 30 hari.' }
  return { from: new Date(fromMs).toISOString(), to: new Date(toMs).toISOString() }
}

export default function Reports() {
  const { sources, loading: sourcesLoading } = useMonitor()
  const [selectedIds, setSelectedIds] = useState([])
  const [selectionInitialized, setSelectionInitialized] = useState(false)
  const [metric, setMetric] = useState('cpu')
  const [from, setFrom] = useState(() => toLocalInput(Date.now() - HOUR))
  const [to, setTo] = useState(() => toLocalInput(Date.now()))
  const [exporting, setExporting] = useState(false)
  const [databaseExporting, setDatabaseExporting] = useState(false)
  const [exportError, setExportError] = useState('')
  const databaseExperiment = useQuery({
    queryKey: ['report', 'database-experiment', 'last-72h'],
    queryFn: () => api('/api/reports/databases'),
    refetchInterval: 60_000,
  })
  const selectedKey = selectedIds.join(',')
  const selectedSources = useMemo(() => sources.filter((source) => selectedIds.includes(source.id)), [sources, selectedKey])
  const availableMetrics = METRICS.filter((item) => selectedSources.some((source) => supportsMetric(source, item.key)))
  const currentMetric = availableMetrics.find((item) => item.key === metric) || METRICS[0]
  const range = requestRange(from, to)
  const historyQueries = useQueries({ queries: selectedSources.map((source) => ({
    queryKey: queryKeys.reportHistory(source.id, range.from, range.to),
    queryFn: async ({ signal }) => {
      const query = new URLSearchParams({ from: range.from, to: range.to })
      const result = await api(`/api/sources/${encodeURIComponent(source.id)}/history?${query}`, { signal })
      return result.rows
    },
    enabled: Boolean(range.from && range.to),
  })) })
  const history = useMemo(() => Object.fromEntries(selectedSources.map((source, index) => [
    source.id,
    historyQueries[index]?.data || [],
  ])), [selectedSources, historyQueries])
  const reportRows = useMemo(() => mergeHistory(history, selectedSources, metric), [history, selectedSources, metric])
  const loading = historyQueries.some((query) => query.isFetching)
  const historyError = historyQueries.find((query) => query.error)?.error?.message || ''
  const error = exportError || historyError

  useEffect(() => {
    if (sources.length && !selectionInitialized) { setSelectedIds(sources.map((source) => source.id)); setSelectionInitialized(true) }
  }, [sources, selectedKey, selectionInitialized])

  useEffect(() => {
    if (metric === 'temperatureC' && !selectedSources.some((source) => supportsMetric(source, 'temperatureC'))) setMetric('cpu')
  }, [metric, selectedSources])

  function toggleSource(sourceId) {
    setSelectedIds((ids) => ids.includes(sourceId) ? ids.filter((id) => id !== sourceId) : sources.filter((source) => ids.includes(source.id) || source.id === sourceId).map((source) => source.id))
  }

  async function downloadReport(format = 'csv') {
    if (!range.from || !range.to || !selectedIds.length) {
      setExportError(range.error || 'Pilih setidaknya satu sumber untuk laporan.')
      return
    }
    setExporting(true)
    setExportError('')
    try {
      const query = new URLSearchParams({ from: range.from, to: range.to, sourceIds: selectedIds.join(',') })
      const response = await fetch(`/api/reports/metrics.${format}?${query}`, { credentials: 'include' })
      if (!response.ok) {
        const body = await response.json().catch(() => ({}))
        throw new Error(body.error || 'Laporan tidak dapat diunduh.')
      }
      const blobUrl = URL.createObjectURL(await response.blob())
      const anchor = document.createElement('a')
      anchor.href = blobUrl
      anchor.download = `dctrafficview-${metric}-${range.from.slice(0, 10)}.${format}`
      document.body.append(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(blobUrl)
    } catch (e) { setExportError(e.message) }
    finally { setExporting(false) }
  }

  async function downloadDatabaseExperiment() {
    setDatabaseExporting(true)
    setExportError('')
    try {
      const response = await fetch('/api/reports/databases.xlsx', { credentials: 'include' })
      if (!response.ok) {
        const body = await response.json().catch(() => ({}))
        throw new Error(body.error || 'Laporan eksperimen tidak dapat diunduh.')
      }
      const url = URL.createObjectURL(await response.blob())
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = 'dc-trafficview-eksperimen-10-database.xlsx'
      document.body.append(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
    } catch (e) { setExportError(e.message) }
    finally { setDatabaseExporting(false) }
  }

  const statsBySource = selectedSources.map((source) => ({ source, ...reportMetric(history[source.id] || [], metric) }))
  const preview = [...reportRows].reverse().slice(0, 100)

  return <>
    <PageHead title="Laporan metrik" sub="Bandingkan data tersimpan, periksa celah, dan unduh Excel/CSV untuk rentang maksimal 30 hari." right={<div className="report-actions"><button className="btn btn-primary" type="button" disabled={exporting || loading || !selectedIds.length || Boolean(range.error)} onClick={() => downloadReport('xlsx')}><Download size={15} />{exporting ? 'Menyiapkan…' : 'Unduh Excel'}</button><button className="btn btn-ghost" type="button" disabled={exporting || loading || !selectedIds.length || Boolean(range.error)} onClick={() => downloadReport('csv')}><Download size={15} />Unduh CSV</button></div>} />
    <Card className="report-filter-card" pad={false}>
      <div className="report-filter-head"><div><strong>Sumber dan rentang</strong><small>Centang satu atau lebih sumber. Metrik tanpa data tetap kosong.</small></div><button className="btn btn-ghost" type="button" onClick={() => setSelectedIds(sources.map((source) => source.id))}><RefreshCw size={14} />Pilih semua</button></div>
      <fieldset className="report-source-picker"><legend>Sumber</legend>{sources.map((source) => <label key={source.id}><input type="checkbox" checked={selectedIds.includes(source.id)} onChange={() => toggleSource(source.id)} /><span>{source.name}</span><small>{source.osName || (source.kind === 'windows' ? 'Windows' : 'Linux')}</small></label>)}</fieldset>
      {!sources.length && <div className="compact-empty">{sourcesLoading ? 'Memuat sumber…' : 'Belum ada sumber terdaftar.'}</div>}
      <div className="report-date-fields">
        <label className="field"><span>Dari (WIB)</span><input type="datetime-local" value={from} max={to} onChange={(event) => setFrom(event.target.value)} /></label>
        <label className="field"><span>Sampai (WIB)</span><input type="datetime-local" value={to} min={from} max={toLocalInput(Date.now())} onChange={(event) => setTo(event.target.value)} /></label>
        <label className="field"><span>Metrik grafik</span><select value={availableMetrics.some((item) => item.key === metric) ? metric : 'cpu'} onChange={(event) => setMetric(event.target.value)}>{availableMetrics.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
      </div>
      <div className="report-filter-foot"><span>{selectedSources.length} sumber dipilih</span><span>Bucket grafik mengikuti interval rentang; baris kosong tetap kosong saat ekspor.</span></div>
    </Card>
    {error && <div className="empty-state error" role="alert">{error}</div>}
    {range.error && !error && <div className="empty-state error" role="alert">{range.error}</div>}

    <div className="section-heading report-section-heading"><div><h2>{currentMetric.label}</h2><p>Nilai agregat per sumber dari sampel yang tersimpan.</p></div>{loading && <span className="connection-chip"><i />Memuat riwayat</span>}</div>
    <div className="report-stat-grid">{statsBySource.map(({ source, average, peak, count }) => <Card key={source.id} className="report-stat-card"><strong>{source.name}</strong><div><span><small>Rata-rata</small><b>{formatMetricText(metric, average)}</b></span><span><small>Puncak</small><b>{formatMetricText(metric, peak)}</b></span><span><small>Sampel</small><b>{count}</b></span></div></Card>)}</div>
    <Card className="report-chart-card"><div className="chart-card-head"><div><h3>Perbandingan sumber</h3><p>Periode tanpa sampel menjadi celah grafik; tidak ada nilai yang diperkirakan.</p></div><FileBarChart size={18} /></div>
      {loading && !reportRows.length ? <div className="chart-empty">Mengambil riwayat…</div> : !selectedSources.length ? <div className="chart-empty">Pilih sumber untuk melihat grafik.</div> : <ComparisonChart rows={reportRows} metric={metric} sources={selectedSources} height={290} area />}
    </Card>
    <Card className="history-table-card report-table-card"><div className="chart-card-head"><div><h3>Data per bucket</h3><p>{preview.length} titik terakhir ditampilkan. Unduhan CSV berisi seluruh rentang.</p></div></div>
      {loading && !reportRows.length ? <div className="chart-empty">Mengambil sampel…</div> : !preview.length ? <div className="chart-empty">Tidak ada pengukuran pada rentang ini.</div> : <div className="table-wrap"><table className="table monitoring-table"><thead><tr><th>Waktu (WIB)</th>{selectedSources.map((source) => <th key={source.id}>{source.name}</th>)}</tr></thead><tbody>{preview.map((row) => {
        const hasValue = selectedSources.some((source) => Number.isFinite(row[metric + '_' + source.id]))
        return <tr key={row.t} className={hasValue ? '' : 'row-gap'}><td>{dateTime(row.t)}</td>{selectedSources.map((source) => <td key={source.id}>{Number.isFinite(row[metric + '_' + source.id]) ? formatMetricText(metric, row[metric + '_' + source.id]) : 'Tidak ada pengukuran'}</td>)}</tr>
      })}</tbody></table></div>}
    </Card>
    <Card className="history-table-card report-table-card">
      <div className="chart-card-head">
        <div><h3><Database size={17} style={{ verticalAlign: 'text-bottom', marginRight: 8 }} />Eksperimen 10 database</h3><p>Backend memeriksa koneksi, latensi, ukuran, dan jumlah tabel setiap 60 detik. Sampel disimpan di database aplikasi.</p></div>
        <button className="btn btn-primary" type="button" disabled={databaseExporting || !databaseExperiment.data?.rows?.length} onClick={downloadDatabaseExperiment}><Download size={15} />{databaseExporting ? 'Menyiapkan…' : 'Unduh Excel eksperimen'}</button>
      </div>
      {databaseExperiment.isError && <div className="empty-state error" role="alert">{databaseExperiment.error.message}</div>}
      {databaseExperiment.isLoading ? <div className="chart-empty">Memuat hasil eksperimen…</div> : !databaseExperiment.data?.rows?.length ? <div className="chart-empty">Belum ada sampel eksperimen. Hasil mulai tercatat saat backend berjalan.</div> : <>
        <div className="report-filter-foot"><span>{databaseExperiment.data.rows.length} sampel terbaru ditampilkan{databaseExperiment.data.truncated ? ' (tampilan dibatasi)' : ''}</span><span>Diperbarui otomatis setiap menit · rentang 72 jam terakhir</span></div>
        <div className="table-wrap"><table className="table monitoring-table"><thead><tr><th>Database</th><th>Sampel</th><th>Berhasil</th><th>Gagal</th><th>Ketersediaan</th><th>Rata-rata latensi</th><th>Ukuran</th><th>Tabel</th><th>Sampel terakhir</th></tr></thead><tbody>{databaseExperiment.data.targets.map((target) => {
          const latest = [...databaseExperiment.data.rows].reverse().find((row) => row.database_name === target.databaseName)
          return <tr key={target.databaseName}><td className="strong">{target.databaseName}</td><td>{target.samples}</td><td>{target.successes}</td><td>{target.failures}</td><td>{target.availability == null ? '—' : `${target.availability.toFixed(1)}%`}</td><td>{target.averageLatencyMs == null ? '—' : `${target.averageLatencyMs.toFixed(2)} ms`}</td><td>{target.sizeBytes == null ? '—' : bytes(target.sizeBytes)}</td><td>{target.tableCount ?? '—'}</td><td>{latest ? `${dateTime(new Date(latest.sampled_at).getTime())} · ${latest.reachable ? 'Berhasil' : 'Gagal'}` : 'Belum ada sampel'}</td></tr>
        })}</tbody></table></div>
        {databaseExperiment.data.rows.at(-1)?.error_message && <p className="muted small">Gangguan terakhir: {databaseExperiment.data.rows.at(-1).error_message}</p>}
      </>}
    </Card>
  </>
}
