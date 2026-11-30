import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Card, PageHead } from '../components/ui'
import { SourceStatus } from '../components/telemetry'
import { useMonitor } from '../context/MonitorContext'
import { pct, dateTime } from '../lib/format'
import { metricText } from '../lib/monitoring'
import { providerLabel } from '../lib/sources'

export default function BebanServer() {
  const { sources, loading, level } = useMonitor()
  const [search, setSearch] = useState('')
  const [provider, setProvider] = useState('')
  const [os, setOs] = useState('')
  const [status, setStatus] = useState('')
  const visible = sources.filter((s) => (!provider || (s.provider || 'collector') === provider) && (!os || s.osName === os) && (!status || s.status === status) && (s.name + ' ' + s.hostname + ' ' + s.id).toLowerCase().includes(search.toLowerCase()))
  const fresh = sources.filter((s) => s.status === 'terbaru')
  return <>
    <PageHead title="Resources" sub="Inventaris dan pemakaian resource seluruh collector, Proxmox, dan VPS HMPS." />
    <div className="resource-pressure-grid">{[['cpu', 'CPU', 'cpuPercent'], ['ram', 'RAM', 'memoryPercent'], ['disk', 'Disk', 'diskPercent']].map(([key, title, field]) => { const sorted = fresh.filter((s) => s.sample?.[field] != null).sort((a, b) => b.sample[field] - a.sample[field]); return <Card key={key} title={title + ' · tekanan tertinggi'} sub="Sumber dengan sampel terbaru"><ul className="resource-ranking">{sorted.slice(0, 4).map((s) => <li key={s.id}><Link to={'/resources/' + s.id}>{s.name}</Link><div className="metric-progress"><span style={{ width: s.sample[field] + '%' }} /></div><strong>{pct(s.sample[field])}</strong></li>)}</ul>{!sorted.length && <p className="muted">Belum ada pengukuran terbaru.</p>}</Card> })}</div>
    <Card className="resource-fleet-card"><div className="fleet-filters"><label>Cari sumber<input type="search" value={search} placeholder="Nama atau hostname" onChange={(e) => setSearch(e.target.value)} /></label><label>Penyedia<select value={provider} onChange={(e) => setProvider(e.target.value)}><option value="">Semua penyedia</option>{['collector', 'proxmox', 'hmon'].map((p) => <option key={p} value={p}>{providerLabel(p)}</option>)}</select></label><label>Sistem operasi<select value={os} onChange={(e) => setOs(e.target.value)}><option value="">Semua OS</option>{[...new Set(sources.map((s) => s.osName).filter(Boolean))].map((name) => <option key={name}>{name}</option>)}</select></label><label>Status<select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Semua status</option>{[['terbaru', 'Aktif'], ['kedaluwarsa', 'Terlambat'], ['terputus', 'Terputus'], ['menunggu', 'Belum ada data'], ['berhenti', 'Berhenti'], ['offline', 'Offline']].map(([v, label]) => <option value={v} key={v}>{label}</option>)}</select></label></div>
      <div className="resource-fleet-head"><div><h2>Resource per sumber</h2><p>Klik nama untuk grafik, riwayat, dan detail teknis.</p></div><span>{visible.length} / {sources.length} sumber</span></div>
      <div className="table-wrap"><table className="table monitoring-table resource-table"><thead><tr><th>Sumber</th><th>Status</th><th>CPU</th><th>RAM</th><th>Disk</th><th>RX</th><th>TX</th><th>Suhu CPU</th><th>Waktu diterima</th></tr></thead><tbody>{visible.map((s) => <tr key={s.id}><td><Link className="text-link" to={'/resources/' + s.id}>{s.name}</Link><small>{providerLabel(s.provider)} · {s.osName || 'OS belum dilaporkan'}</small>{s.parentId && <small>Induk: {sources.find((p) => p.id === s.parentId)?.name || s.parentId}</small>}</td><td><SourceStatus status={s.status} /></td>{[['cpu', 'cpuPercent'], ['ram', 'memoryPercent'], ['disk', 'diskPercent']].map(([key, field]) => <td key={key} className={s.status === 'terbaru' ? 'resource-level-' + level(key, s.sample?.[field]) : ''}>{pct(s.sample?.[field])}</td>)}<td>{metricText('networkRxMbps', s.sample?.networkRxMbps)}</td><td>{metricText('networkTxMbps', s.sample?.networkTxMbps)}</td><td>{metricText('temperatureC', s.sample?.temperatureC)}</td><td>{s.lastReceivedAt ? dateTime(Date.parse(s.lastReceivedAt)) : 'Belum ada sampel'}</td></tr>)}</tbody></table></div>
      {!visible.length && <div className="empty-state">{loading ? 'Memuat sumber…' : !sources.length ? 'Belum ada sumber terdaftar.' : 'Tidak ada sumber yang cocok dengan filter.'}</div>}
    </Card><p className="page-footnote">Nilai terakhir dapat tetap terlihat saat sumber terputus. Suhu hanya tersedia untuk sumber yang memiliki sensor; kapasitas host dan container tidak dijumlahkan.</p>
  </>
}
