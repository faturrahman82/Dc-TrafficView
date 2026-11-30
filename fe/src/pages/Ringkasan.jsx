import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Activity, ArrowRight, CircleAlert, Server, WifiOff } from 'lucide-react'
import { useMonitor } from '../context/MonitorContext'
import { Card, PageHead } from '../components/ui'
import { SourceStatus } from '../components/telemetry'
import { ComparisonChart, RangePicker } from '../components/monitoring'
import { useHistory } from '../lib/useHistory'
import { METRICS, metricText } from '../lib/monitoring'
import { dateTime, pct } from '../lib/format'
import { providerLabel, supportsMetric } from '../lib/sources'

export default function Ringkasan() {
  const { sources, loading, error, alerts = [], events = [], socketConnected } = useMonitor()
  const [selectedId, setSelectedId] = useState('')
  const [metric, setMetric] = useState('cpu')
  const [range, setRange] = useState('1h')
  const [paused, setPaused] = useState(false)
  const selected = sources.find((s) => s.id === selectedId) || sources.find((s) => s.status === 'terbaru') || sources[0]
  const metrics = METRICS.filter((m) => selected && supportsMetric(selected, m.key))
  const currentMetric = metrics.find((m) => m.key === metric)?.key || 'cpu'
  const { history, error: historyError } = useHistory(selected ? [selected] : [], range, { paused })
  const rows = (history[selected?.id] || []).map((p) => ({ t: p.t, [currentMetric + '_' + selected?.id]: p[currentMetric] }))
  const problems = sources.filter((s) => ['terputus', 'kedaluwarsa', 'offline', 'berhenti'].includes(s.status))
  const counts = [
    ['Sumber terdaftar', sources.length, Server],
    ['Aktif', sources.filter((s) => s.status === 'terbaru').length, Activity],
    ['Terlambat', sources.filter((s) => s.status === 'kedaluwarsa').length, CircleAlert],
    ['Terputus / offline', sources.filter((s) => ['terputus', 'offline'].includes(s.status)).length, WifiOff],
    ['Belum ada data', sources.filter((s) => s.status === 'menunggu').length, Server],
    ['Berhenti', sources.filter((s) => s.status === 'berhenti').length, Server],
    ['Alert aktif', alerts.length, CircleAlert],
  ]
  return <>
    <PageHead title="Dashboard infrastruktur" sub="Semua sumber, kesehatan pengumpulan, dan aktivitas resource dalam satu tampilan." right={<Link className="btn btn-outline" to="/resources">Jelajahi resources <ArrowRight size={15} /></Link>} />
    <div className="overview-stats nms-stats">{counts.map(([label, count, Icon]) => <div className="overview-stat" key={label}><span className="overview-icon"><Icon size={18} aria-hidden="true" /></span><div><small>{label}</small><strong>{loading ? '…' : count}</strong></div></div>)}</div>
    {error && <div className="empty-state error" role="alert">{error}</div>}
    <div className="fleet-operations">
      <Card title="Kondisi infrastruktur" sub="Prioritaskan sumber yang perlu diperiksa."><div className="fleet-health"><CircleAlert size={26} aria-hidden="true" /><div><strong>{problems.length || alerts.length ? 'Perlu perhatian' : loading ? 'Memuat sumber' : 'Tidak ada masalah terdeteksi'}</strong><p>{problems.length} sumber perlu diperiksa · {alerts.length} alert aktif</p></div></div><div className="fleet-problems">{problems.slice(0, 4).map((s) => <Link key={s.id} to={'/resources/' + s.id}><span>{s.name}</span><SourceStatus status={s.status} /></Link>)}</div></Card>
      <Card title="Kesehatan pengumpulan" sub="Kesegaran sampel dibedakan dari keadaan perangkat."><div className="fleet-provider-list">{['collector', 'proxmox', 'hmon'].map((provider) => { const group = sources.filter((s) => (s.provider || 'collector') === provider); return <div key={provider}><strong>{providerLabel(provider)}</strong><span>{group.filter((s) => (s.collectionStatus || s.status) === 'terbaru').length} / {group.length} terbaru</span></div> })}</div><p className="muted small">{socketConnected ? 'Saluran pembaruan dashboard terhubung.' : 'Saluran dashboard sedang menyambungkan ulang.'} Status ini berbeda dari status perangkat.</p></Card>
    </div>
    <div className="section-heading"><div><h2>Seluruh sumber</h2><p>Host dan container dihitung sebagai sumber terpisah; kapasitasnya tidak dijumlahkan.</p></div><Link className="text-link" to="/resources">Lihat inventaris →</Link></div>
    <div className="fleet-source-grid">{sources.map((s) => <article className="card card-pad fleet-source" key={s.id}><div className="fleet-source-top"><div><small>{providerLabel(s.provider)}{s.parentId ? ' · Container' : ''}</small><h3><Link to={'/resources/' + s.id}>{s.name}</Link></h3></div><SourceStatus status={s.status} /></div><div className="fleet-source-values">{[['CPU', 'cpuPercent'], ['RAM', 'memoryPercent'], ['Disk', 'diskPercent']].map(([label, key]) => <div key={key}><small>{label}</small><strong>{pct(s.sample?.[key])}</strong><div className="metric-progress"><span style={{ width: Math.min(100, Math.max(0, s.sample?.[key] || 0)) + '%' }} /></div></div>)}</div><footer><span>{s.osName || 'OS belum dilaporkan'}</span><span>{s.sample?.temperatureC != null ? metricText('temperatureC', s.sample.temperatureC) : providerLabel(s.provider)}</span></footer></article>)}</div>
    {!loading && !sources.length && <div className="empty-state">Belum ada sumber terdaftar.</div>}
    <Card className="fleet-main-chart" title="Aktivitas resource" sub="Riwayat tersimpan per sumber; nilai yang tidak tersedia tetap kosong."><div className="fleet-filters"><label>Sumber<select value={selected?.id || ''} onChange={(e) => setSelectedId(e.target.value)}>{sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label><label>Metrik<select value={currentMetric} onChange={(e) => setMetric(e.target.value)}>{metrics.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</select></label><button className="btn btn-outline" onClick={() => setPaused(!paused)}>{paused ? 'Lanjutkan grafik' : 'Jeda grafik'}</button><RangePicker value={range} onChange={setRange} /></div>{historyError ? <p role="alert">{historyError}</p> : <ComparisonChart rows={rows} sources={selected ? [selected] : []} metric={currentMetric} height={280} area />}<Link className="text-link" to={selected ? '/resources/' + selected.id + '?tab=history' : '/resources'}>Buka grafik dan tabel pengukuran →</Link></Card>
    <div className="overview-ops-grid"><Card title="Alert aktif" sub="Ambang CPU, RAM, disk, dan sumber terputus.">{!alerts.length ? <div className="compact-empty">Tidak ada alert aktif.</div> : <ul className="ops-list">{alerts.slice(0, 5).map((a) => <li key={a.id}><span className={'severity-dot ' + a.severity} /><div><strong>{a.sourceName}</strong><small>{a.message}</small></div><b>{a.metric === 'source' ? 'Koneksi' : pct(a.currentValue)}</b></li>)}</ul>}<Link className="text-link" to="/alerts">Buka semua alert →</Link></Card><Card title="Event terbaru" sub="Perubahan yang sudah tersimpan.">{!events.length ? <div className="compact-empty">Belum ada event yang tersimpan.</div> : <ul className="ops-list event-preview">{events.slice(0, 5).map((e) => <li key={e.id}><Activity size={14} /><div><strong>{e.sourceName}</strong><small>{e.message}</small></div><time>{dateTime(Date.parse(e.occurredAt))}</time></li>)}</ul>}<Link className="text-link" to="/events">Buka event →</Link></Card></div>
  </>
}
