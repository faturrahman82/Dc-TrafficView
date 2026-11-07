import { useState } from 'react'
import { Check, Cpu, HardDrive, MapPin, MemoryStick, Pencil, Save, Server, ShieldCheck, Wifi, X } from 'lucide-react'
import { useMonitor } from '../context/MonitorContext'
import { useAuth } from '../context/AuthContext'
import { Card, PageHead } from '../components/ui'
import { SourceStatus } from '../components/telemetry'
import { bytes, pct, time } from '../lib/format'
import { rate } from '../lib/monitoring'
import { supportsMetric } from '../lib/sources'

const stateLabels = {
  active: 'Aktif', inactive: 'Tidak aktif', restricted: 'Dibatasi', passwordEnabled: 'Password aktif',
  available: 'Tersedia', none: 'Tidak ada', unknown: 'Belum diketahui',
}

function checkTone(key, state) {
  if (state === 'unknown') return 'unknown'
  if (key === 'remoteAccess') return state === 'active' ? 'attention' : 'ok'
  if (key === 'sshPasswordAuth' || key === 'sshRootLogin') return state === 'passwordEnabled' ? 'attention' : 'ok'
  if (key === 'firewall' || key === 'endpointProtection') return state === 'active' || state === 'restricted' || state === 'none' ? 'ok' : 'attention'
  return state === 'available' ? 'attention' : 'ok'
}

function checkLabel(key) {
  return ({
    firewall: 'Firewall', remoteAccess: 'Akses jarak jauh', endpointProtection: 'Proteksi endpoint',
    sshRootLogin: 'Login root SSH', sshPasswordAuth: 'Autentikasi SSH dengan password', securityUpdates: 'Pembaruan keamanan',
  })[key] || 'Pemeriksaan keamanan'
}

const resourceDefinitions = [
  { key: 'cpu', label: 'CPU', value: 'cpuPercent', Icon: Cpu },
  { key: 'memory', label: 'Memori', value: 'memoryPercent', used: 'memoryUsedBytes', total: 'memoryTotalBytes', Icon: MemoryStick },
  { key: 'disk', label: 'Penyimpanan', value: 'diskPercent', used: 'diskUsedBytes', total: 'diskTotalBytes', Icon: HardDrive },
]

function RackResources({ source }) {
  const sample = source?.sample
  return <section className="rack-resources" aria-label={`Metrik aktual ${source?.name || 'sumber'}`}>
    <div className="rack-section-title"><h3>Resource aktual</h3><span>{source?.lastReceivedAt ? `Sampel ${time(Date.parse(source.lastReceivedAt))} WIB` : 'Belum menerima sampel'}</span></div>
    <div className="rack-resource-grid">
      {resourceDefinitions.map(({ key, label, value, used, total, Icon }) => {
        const reading = sample?.[value]
        const hasReading = Number.isFinite(reading)
        return <div className="rack-resource" key={key}>
          <div className="rack-resource-label"><Icon size={13} /><span>{label}</span></div>
          <strong>{pct(hasReading ? reading : null)}</strong>
          <div className="rack-resource-track" aria-hidden="true"><i style={{ width: hasReading ? `${Math.max(0, Math.min(100, reading))}%` : '0%' }} /></div>
          <small>{!hasReading ? 'Belum ada pengukuran' : used ? `${bytes(sample?.[used], 1)} dari ${bytes(sample?.[total], 1)}` : `${source?.logicalCpuCount || '—'} inti logis`}</small>
        </div>
      })}
    </div>
  </section>
}

function RackTelemetry({ source }) {
  if (!source) return null
  const sample = source.sample
  const hasNetwork = Number.isFinite(sample?.networkRxMbps) || Number.isFinite(sample?.networkTxMbps)
  const hasTemperature = supportsMetric(source, 'temperatureC')
  return <section className="rack-telemetry" aria-label={`Sensor tambahan ${source.name}`}>
    <div className="rack-section-title"><h3>Sensor tambahan</h3><span>Hanya data yang dilaporkan sumber</span></div>
    <div className="rack-telemetry-grid">
      <div className="rack-telemetry-item">
        <span><Wifi size={13} /> Trafik jaringan</span>
        {hasNetwork ? <strong>RX {rate(sample.networkRxMbps)} <i>·</i> TX {rate(sample.networkTxMbps)}</strong> : <strong className="rack-unavailable">Belum tersedia</strong>}
        {hasNetwork && <small>{sample.networkInterfaces?.join(', ') || 'Nama interface tidak dilaporkan'}</small>}
      </div>
      {hasTemperature && <div className="rack-telemetry-item">
        <span>Sensor suhu prosesor</span>
        {Number.isFinite(sample?.temperatureC) ? <strong>{new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(sample.temperatureC)} °C</strong> : <strong className="rack-unavailable">Belum tersedia</strong>}
        <small>{sample?.temperatureSensor ? `Sensor: ${sample.temperatureSensor}` : 'Sumber suhu belum melaporkan data'}</small>
      </div>}
    </div>
  </section>
}

function SecuritySummary({ security }) {
  if (!security?.checks?.length) return null
  const checks = security.checks.map((check) => ({ ...check, tone: checkTone(check.key, check.state) }))
  const attention = checks.filter((check) => check.tone === 'attention').length
  const unknown = checks.filter((check) => check.tone === 'unknown').length
  const ok = checks.filter((check) => check.tone === 'ok').length
  return <div className="rack-security-summary" aria-label="Ringkasan pemeriksaan keamanan">
    <span className="ok">{ok} sesuai indikator</span>
    <span className="attention">{attention} perlu perhatian</span>
    <span className="unknown">{unknown} belum diketahui</span>
  </div>
}

function RackOverview({ racks, sourceById }) {
  const counts = racks.reduce((summary, rack) => {
    const status = sourceById.get(rack.sourceId)?.status || 'menunggu'
    summary[status] = (summary[status] || 0) + 1
    return summary
  }, {})
  const items = [
    ['Aktif', counts.terbaru || 0, 'good'],
    ['Terlambat', counts.kedaluwarsa || 0, 'warn'],
    ['Terputus', counts.terputus || 0, 'bad'],
    ['Belum ada data', counts.menunggu || 0, 'muted'],
    ['Berhenti', counts.berhenti || 0, 'muted'],
    ['Offline', counts.offline || 0, 'bad'],
  ]
  return <div className="rack-overview" aria-label="Status rack logis">
    <div className="rack-summary"><strong>{racks.length} rack logis</strong><span>Jumlah mengikuti sumber pemantauan. Visual ini bukan denah fisik atau posisi U rack.</span></div>
    <div className="rack-status-grid">{items.map(([label, count, tone]) => <div className={`rack-status-card ${tone}`} key={label}><span>{label}</span><strong>{count}</strong></div>)}</div>
  </div>
}

function RackCard({ rack, source, canEdit, onSave }) {
  const [editing, setEditing] = useState(false)
  const [rackName, setRackName] = useState(rack.rackName)
  const [location, setLocation] = useState(rack.location || '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const security = rack.security
  const stale = security && Date.now() - Date.parse(security.checkedAt) > 180_000
  const sourceStatus = source?.status || 'menunggu'
  const visualTone = sourceStatus === 'terbaru' ? 'good' : sourceStatus === 'kedaluwarsa' ? 'warn' : sourceStatus === 'terputus' ? 'bad' : 'muted'

  async function submit(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      await onSave(rack.sourceId, { rackName, location })
      setEditing(false)
    } catch (saveError) { setError(saveError.message) }
    finally { setSaving(false) }
  }

  return (
    <Card className="rack-card" pad={false}>
      <div className="rack-card-head">
        <div><span className="rack-code">RACK · {rack.sourceId.toUpperCase()}</span><h2>{rack.rackName}</h2></div>
        <SourceStatus status={source?.status || 'menunggu'} />
      </div>
      <div className="rack-card-body">
        {source?.parentId && <p className="parent-source">Induk: {source.parentId}</p>}
        <div className="rack-visual" aria-label={`Rack logis untuk ${source?.name || rack.sourceName}`}>
          <div className="rack-rail"><i /><i /><i /><i /><i /></div>
          <div className={`rack-device ${visualTone}`}><Server size={17} /><span>{source?.name || rack.sourceName}</span><i /></div>
          <div className="rack-rail"><i /><i /><i /><i /><i /></div>
        </div>
        <div className="rack-facts">
          <div><span>Sistem operasi</span><strong>{source?.osName ? `${source.osName} ${source.osVersion || ''}`.trim() : 'Menunggu data collector'}</strong></div>
          <div><span>Perangkat</span><strong>{source?.hostname || rack.hostname || 'Hostname belum diterima'}</strong></div>
          <div><span>Lokasi logis</span><strong><MapPin size={13} /> {rack.location || 'Belum diatur'}</strong></div>
          <div><span>Filesystem dipantau</span><strong><HardDrive size={13} /> {source?.sample?.diskMount || source?.diskMount || '/'}</strong></div>
        </div>
      </div>
      <RackResources source={source} />
      <RackTelemetry source={source} />
      <section className="rack-security" aria-label={`Pemeriksaan keamanan ${source?.name || rack.sourceName}`}>
        <div className="rack-security-head"><h3><ShieldCheck size={15} /> Pemeriksaan keamanan</h3><span>{security ? (stale ? 'Pemeriksaan terlambat' : `Dicek ${time(Date.parse(security.checkedAt))} WIB`) : 'Belum ada snapshot'}</span></div>
        <SecuritySummary security={security} />
        {security?.checks?.length ? <ul>{security.checks.map((check) => <li key={check.key}>
          <span className={'security-state ' + checkTone(check.key, check.state)}>{checkTone(check.key, check.state) === 'ok' ? <Check size={12} /> : null}{stateLabels[check.state] || stateLabels.unknown}</span>
          <div><strong>{checkLabel(check.key)}</strong><small>{check.detail || 'Detail tidak dilaporkan collector'}</small></div>
        </li>)}</ul> : <p className="rack-no-security">{source?.provider && source.provider !== 'collector' ? 'Pemeriksaan keamanan belum disediakan oleh API ini.' : 'Collector belum mengirim pemeriksaan keamanan. Status kosong tidak dianggap aman.'}</p>}
      </section>
      {canEdit && (editing ? <form className="rack-edit" onSubmit={submit}>
        <label>Nama rack<input required maxLength={120} value={rackName} onChange={(event) => setRackName(event.target.value)} /></label>
        <label>Lokasi logis<input maxLength={160} value={location} onChange={(event) => setLocation(event.target.value)} placeholder="Mis. lab virtual" /></label>
        {error && <p role="alert">{error}</p>}
        <div><button className="btn btn-primary" type="submit" disabled={saving}><Save size={14} />{saving ? 'Menyimpan…' : 'Simpan'}</button><button className="btn btn-ghost" type="button" onClick={() => { setRackName(rack.rackName); setLocation(rack.location || ''); setEditing(false); setError('') }}><X size={14} />Batal</button></div>
      </form> : canEdit && <button className="rack-edit-button" type="button" onClick={() => setEditing(true)}><Pencil size={13} /> Atur label dan lokasi</button>)}
    </Card>
  )
}

export default function RackDashboard() {
  const { sources, racks, updateRack, loading, error } = useMonitor()
  const { user } = useAuth()
  const sourceById = new Map(sources.map((source) => [source.id, source]))
  return <>
    <PageHead title="Rack, sistem operasi & keamanan" sub="Satu rack logis untuk setiap sumber; status berasal dari collector atau API penyedia." />
    {error && <div className="empty-state error" role="alert">{error}</div>}
    {loading ? <div className="empty-state">Memuat rack dan status sumber…</div> : <>
      <RackOverview racks={racks} sourceById={sourceById} />
      <div className="rack-grid">{racks.map((rack) => <RackCard key={rack.sourceId} rack={rack} source={sourceById.get(rack.sourceId)} canEdit={user?.role === 'Administrator'} onSave={updateRack} />)}</div>
      {!racks.length && <div className="empty-state">Belum ada sumber yang dapat ditempatkan pada rack logis.</div>}
      <p className="rack-security-note">Pemeriksaan keamanan bersifat read-only dan terbatas pada item yang dilaporkan OS. “Belum diketahui” berarti tidak ada hasil yang diterima, bukan status aman.</p>
    </>}
  </>
}
