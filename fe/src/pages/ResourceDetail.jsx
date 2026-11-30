import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useMonitor } from '../context/MonitorContext'
import { useHistory } from '../lib/useHistory'
import { Card, PageHead, Notice } from '../components/ui'
import { SourcePanel, SourceStatus } from '../components/telemetry'
import SourceDetails from '../components/SourceDetails'
import { ComparisonChart, RangePicker } from '../components/monitoring'
import { METRICS, metricText } from '../lib/monitoring'
import { providerLabel, supportsMetric } from '../lib/sources'
import { dateTime, num } from '../lib/format'

const SAMPLE_FIELD = { cpu: 'cpuPercent', ram: 'memoryPercent', disk: 'diskPercent' }

export default function ResourceDetail() {
  const { id } = useParams()
  const { sources } = useMonitor()
  const [params, setParams] = useSearchParams()
  const tab = ['summary', 'history', 'technical'].includes(params.get('tab')) ? params.get('tab') : 'summary'
  const [paused, setPaused] = useState(false)
  const [range, setRange] = useState('1h')
  const [metric, setMetric] = useState('cpu')
  const detail = useQuery({ queryKey: ['source-detail', id], queryFn: ({ signal }) => api('/api/sources/' + encodeURIComponent(id), { signal }), refetchInterval: paused ? false : 5000, refetchOnWindowFocus: !paused })
  const source = detail.data?.source || sources.find((s) => s.id === id)
  const available = source ? METRICS.filter((m) => supportsMetric(source, m.key)) : []
  const selectedMetric = available.find((m) => m.key === metric)?.key || 'cpu'
  const { history, error, loading } = useHistory(source && tab === 'history' ? [source] : [], range, { paused })
  const points = history[id] || []
  const chartRows = points.map((row) => ({ t: row.t, [selectedMetric + '_' + id]: row[selectedMetric] }))
  const parent = sources.find((s) => s.id === source?.parentId)
  if (!source) return <><PageHead title="Detail sumber" sub="Memuat metadata sumber." /><Link to="/resources" className="text-link">← Resources</Link><div className="empty-state">{detail.error?.message || 'Memuat sumber…'}</div></>
  const details = detail.data?.source?.details
  const temperatures = details?.node?.temperature
  return <>
    <Link className="text-link" to="/resources">← Semua resources</Link>
    <PageHead title={source.name} sub={providerLabel(source.provider) + ' · ' + (source.deviceType || 'host') + ' · ' + (source.hostname || 'Hostname belum tersedia')} right={<div className="vps-controls"><SourceStatus status={source.status} /><button className="btn btn-outline" onClick={() => setPaused(!paused)}>{paused ? 'Lanjutkan' : 'Jeda pembaruan'}</button></div>} />
    {parent && <p className="parent-source">Induk: <Link to={'/resources/' + parent.id}>{parent.name}</Link>. Kapasitas sumber ini tidak ditambahkan ke kapasitas host.</p>}
    {detail.error && <Notice tone="amber" title="Detail terbaru belum dapat dimuat.">{detail.error.message}</Notice>}
    <div className="tabline resource-tabs" aria-label="Tampilan sumber">{[['summary', 'Ringkasan'], ['history', 'Grafik & Riwayat'], ['technical', 'Detail Teknis']].map(([key, label]) => <button key={key} className={tab === key ? 'on' : ''} onClick={() => setParams({ tab: key })}>{label}</button>)}</div>
    {tab === 'summary' && <>
      <SourcePanel source={source} />
      <Card className="mt" title="Status pengumpulan"><dl className="vps-facts"><div><dt>Penyedia</dt><dd>{providerLabel(source.provider)}</dd></div><div><dt>Keadaan perangkat</dt><dd>{({ running: 'Berjalan', stopped: 'Berhenti', offline: 'Offline', unknown: 'Belum diketahui' })[source.runtimeState] || 'Belum diketahui'}</dd></div><div><dt>Kesegaran sampel</dt><dd><SourceStatus status={source.collectionStatus || source.status} /></dd></div><div><dt>Waktu sampel</dt><dd>{source.sample?.capturedAt ? dateTime(Date.parse(source.sample.capturedAt)) : 'Belum ada sampel'}</dd></div></dl>{source.collectionError && <p className="txt-amber">{source.collectionError}</p>}</Card>
      {source.capabilities?.temperature && <Card className="mt" title="Sensor suhu"><div className="vps-mini-facts">{temperatures?.readings?.length ? temperatures.readings.map((v) => <span key={v.sensor}>{v.sensor}<strong>{num(v.celsius, 1)} °C</strong></span>) : <span>{source.sample?.temperatureSensor || 'Sensor CPU'}<strong>{metricText('temperatureC', source.sample?.temperatureC)}</strong></span>}</div><p className="muted small">Suhu fisik host tidak diwariskan kepada VM atau container.</p></Card>}
      <Card className="mt" title="Cakupan metrik" sub={available.length + ' dari ' + METRICS.length + ' metrik dilaporkan oleh sumber ini'}><div className="table-wrap"><table className="table monitoring-table metric-coverage"><thead><tr><th>Metrik</th><th>Status</th><th>Nilai terakhir</th></tr></thead><tbody>{METRICS.map((m) => { const on = supportsMetric(source, m.key); const raw = source.sample?.[SAMPLE_FIELD[m.key] || m.key]; return <tr key={m.key} className={on ? '' : 'metric-off'}><td>{m.label}</td><td><span className={'coverage-badge ' + (on ? 'on' : 'off')}>{on ? 'Tersedia' : 'Tidak dilaporkan'}</span></td><td>{on ? metricText(m.key, raw) : '—'}</td></tr> })}</tbody></table></div><p className="muted small">"Tidak dilaporkan" berarti sumber ini tidak mengirim metrik tersebut, bukan berarti error. Detail penyedia selengkapnya ada di tab Detail Teknis.</p></Card>
    </>}
    {tab === 'history' && <>
      <Card><div className="fleet-filters"><label>Metrik<select value={selectedMetric} onChange={(e) => setMetric(e.target.value)}>{available.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</select></label><RangePicker value={range} onChange={setRange} /><Link className="btn btn-outline" to="/reports">Laporan & CSV</Link></div>{error ? <p role="alert">{error}</p> : loading && !points.length ? <div className="chart-empty">Mengambil riwayat…</div> : <ComparisonChart rows={chartRows} metric={selectedMetric} sources={[source]} height={300} area />}<p className="muted small">Riwayat tersimpan maksimal 30 hari. Celah menunjukkan tidak ada pengukuran.</p></Card>
      <Card className="mt" title="Tabel pengukuran" sub="100 bucket terakhir ditampilkan. Seluruh rentang dapat diekspor dari Reports."><div className="table-wrap vps-history-table"><table className="table monitoring-table"><thead><tr><th>Waktu WIB</th>{available.map((m) => <th key={m.key}>{m.label}</th>)}</tr></thead><tbody>{points.slice(-100).reverse().map((p) => <tr key={p.t}><td>{dateTime(p.t)}</td>{available.map((m) => <td key={m.key}>{metricText(m.key, p[m.key])}</td>)}</tr>)}</tbody></table></div>{!points.length && <p className="muted">Belum ada pengukuran pada rentang ini.</p>}</Card>
    </>}
    {tab === 'technical' && <><p className="page-footnote">Snapshot terakhir dari penyedia; waktunya mengikuti sampel sumber.</p><div className="vps-detail-grid">{details && Object.keys(details).length ? Object.entries(details).map(([key, value]) => <details className="card card-pad vps-disclosure" key={key}><summary>{key.replace(/([a-z])([A-Z])/g, '$1 $2')}</summary><SourceDetails data={value} /></details>) : <Card title="Metadata sumber"><SourceDetails data={{ hostname: source.hostname, os: source.osName, kernel: source.osVersion, logicalCpuCount: source.logicalCpuCount, diskMount: source.diskMount }} /><p className="muted small">Collector ini belum mengirim detail tambahan.</p></Card>}</div></>}
  </>
}
