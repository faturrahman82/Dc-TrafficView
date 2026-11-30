import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Plus, Save, ShieldCheck } from 'lucide-react'
import { api } from '../lib/api'
import { queryKeys } from '../lib/queryClient'
import { useAuth } from '../context/AuthContext'
import { useMonitor } from '../context/MonitorContext'
import { Badge, Card, Notice, PageHead } from '../components/ui'
import { SourceStatus } from '../components/telemetry'

import Integrations from '../components/Integrations'

const EMPTY = { nip: '', name: '', username: '', email: '', password: '', role: 'Operator', status: 'Aktif' }

const EMPTY_SOURCE = { displayName: '', sourceId: '', diskMount: '/', kind: 'linux' }

function SourceForm({ onCancel, onCreated }) {
  const { registerSource } = useMonitor()
  const [form, setForm] = useState(EMPTY_SOURCE)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const update = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }))
  async function submit(event) {
    event.preventDefault()
    const sourceId = form.sourceId.trim().toLowerCase()
    if (!form.displayName.trim()) return setError('Nama sumber wajib diisi.')
    if (!/^[a-z0-9-]{3,64}$/.test(sourceId)) return setError('ID sumber harus 3–64 karakter: huruf kecil, angka, atau tanda hubung.')
    setSaving(true)
    try {
      const result = await registerSource({ ...form, sourceId, displayName: form.displayName.trim(), diskMount: form.diskMount.trim() || '/' })
      onCreated(result)
    } catch (e) { setError(e.message) } finally { setSaving(false) }
  }
  return <form className="user-form" onSubmit={submit}>
    <div className="user-form-head"><div><h4>Daftarkan sumber baru</h4><p className="muted small">Token agen dibuat otomatis dan hanya ditampilkan satu kali.</p></div><Badge tone="teal" icon={false}>Baru</Badge></div>
    <div className="form-grid g3">
      <label className="field"><span>Nama tampilan</span><input value={form.displayName} onChange={update('displayName')} required /></label>
      <label className="field"><span>ID sumber (SOURCE_ID)</span><input value={form.sourceId} onChange={update('sourceId')} placeholder="mis. ubuntu-app" required /></label>
      <label className="field"><span>Titik disk</span><input value={form.diskMount} onChange={update('diskMount')} /></label>
      <label className="field"><span>Jenis</span><select value={form.kind} onChange={update('kind')}><option value="linux">Linux</option><option value="windows">Windows</option></select></label>
    </div>
    {error && <p className="txt-red small" role="alert">{error}</p>}
    <div className="form-actions"><button type="button" className="btn btn-ghost" onClick={onCancel}>Batal</button><button className="btn btn-primary" disabled={saving}>{saving ? 'Mendaftarkan…' : 'Daftarkan sumber'}</button></div>
  </form>
}

function TokenNotice({ created, onClose }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try { await navigator.clipboard.writeText(created.token); setCopied(true) } catch { setCopied(false) }
  }
  return <Notice tone="amber" title={'Token untuk ' + created.source.displayName + ' hanya muncul sekali'}>
    <p className="small">Salin sekarang ke <code>collector/.env</code>: <code>SOURCE_ID={created.source.sourceId}</code> dan <code>AGENT_TOKEN</code> di bawah. Token tidak dapat ditampilkan lagi.</p>
    <p><code data-testid="new-agent-token">{created.token}</code></p>
    <div className="form-actions"><button type="button" className="btn btn-outline" onClick={copy}>{copied ? 'Tersalin' : 'Salin token'}</button><button type="button" className="btn btn-ghost" onClick={onClose}>Sudah saya simpan</button></div>
  </Notice>
}

function SourcesTab({ readOnly }) {
  const { sources } = useMonitor()
  const [adding, setAdding] = useState(false)
  const [created, setCreated] = useState(null)
  return <>
    <div className="sub-head"><div><h4>Daftar sumber</h4><p className="muted small">{sources.length} sumber terdaftar</p></div>{!readOnly && !adding && !created && <button className="btn btn-outline" onClick={() => setAdding(true)}><Plus size={16} /> Tambah sumber</button>}</div>
    {adding && <SourceForm onCancel={() => setAdding(false)} onCreated={(result) => { setAdding(false); setCreated(result) }} />}
    {created && <TokenNotice created={created} onClose={() => setCreated(null)} />}
    <SourcesTable sources={sources} />
  </>
}

function SourcesTable({ sources }) {
  return <div className="table-wrap"><table className="table monitoring-table"><thead><tr><th>Sumber</th><th>Hostname</th><th>Sistem operasi</th><th>Disk</th><th>Status</th></tr></thead><tbody>{sources.map((source) => <tr key={source.id}><td className="strong">{source.name}</td><td>{source.hostname || 'Menunggu data'}</td><td>{source.osName ? source.osName + ' ' + (source.osVersion || '') : 'Menunggu data'}</td><td>{source.sample?.diskMount || source.diskMount || '—'}</td><td><SourceStatus status={source.status} /></td></tr>)}</tbody></table></div>
}

function StatusThresholdsForm({ readOnly }) {
  const { statusThresholds, updateStatusThresholds } = useMonitor()
  const [fresh, setFresh] = useState(statusThresholds.freshMs / 1000)
  const [stale, setStale] = useState(statusThresholds.staleMs / 1000)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  useEffect(() => { setFresh(statusThresholds.freshMs / 1000); setStale(statusThresholds.staleMs / 1000) }, [statusThresholds])
  async function submit(event) {
    event.preventDefault()
    const freshMs = Math.round(Number(fresh) * 1000)
    const staleMs = Math.round(Number(stale) * 1000)
    if (!(freshMs >= 1000 && freshMs < staleMs && staleMs <= 300_000)) return setError('Aktif minimal 1 detik, harus lebih kecil dari batas terputus, dan terputus maksimal 300 detik.')
    try { await updateStatusThresholds({ freshMs, staleMs }); setError(''); setSaved(true) }
    catch (e) { setError(e.message) }
  }
  return <form onSubmit={submit} className="mt">
    <h4>Ambang kesegaran data</h4>
    <div className="table-wrap"><table className="table"><thead><tr><th>Status</th><th>Batas umur sampel</th></tr></thead><tbody>
      <tr><td className="strong">Aktif (terbaru)</td><td><label className="num-input"><input aria-label="Batas aktif" type="number" min="1" max="300" step="1" value={fresh} disabled={readOnly} onChange={(e) => { setSaved(false); setFresh(e.target.value) }} /><span>detik</span></label></td></tr>
      <tr><td className="strong">Terputus setelah</td><td><label className="num-input"><input aria-label="Batas terputus" type="number" min="2" max="300" step="1" value={stale} disabled={readOnly} onChange={(e) => { setSaved(false); setStale(e.target.value) }} /><span>detik</span></label></td></tr>
    </tbody></table></div>
    <p className="muted small">Sampel lebih tua dari batas aktif ditandai terlambat; lebih tua dari batas terputus ditandai terputus dan membuka alert. Default 5 dan 30 detik sesuai kriteria K4. Batas aktif berlaku penuh untuk collector VM; sumber yang datanya diambil berkala lewat API (Proxmox sekitar 5 detik, VPS HMPS sekitar 10 detik) otomatis memakai batas aktif yang lebih longgar (11 dan 21 detik) agar statusnya tidak berkedip. Batas terputus berlaku sama untuk semua sumber.</p>
    {error && <p className="txt-red small" role="alert">{error}</p>}{saved && <p className="txt-green small" role="status">Ambang status berhasil disimpan.</p>}
    {!readOnly && <div className="form-actions"><button className="btn btn-primary"><Save size={16} /> Simpan ambang status</button></div>}
  </form>
}

function AuditTab() {
  const { data, isPending, error } = useQuery({ queryKey: queryKeys.auditLog, queryFn: ({ signal }) => api('/api/audit-log?limit=100', { signal }) })
  const entries = data?.entries || []
  if (isPending) return <p className="muted">Memuat log aktivitas…</p>
  if (error) return <p className="txt-red small" role="alert">{error.message}</p>
  return <>
    <div className="sub-head"><div><h4>Log aktivitas administrator</h4><p className="muted small">100 aksi terbaru: perubahan pengguna, ambang, rack, dan sumber.</p></div></div>
    {!entries.length ? <div className="empty-state">Belum ada aktivitas tercatat.</div> : <div className="table-wrap"><table className="table monitoring-table"><thead><tr><th>Waktu</th><th>Pelaku</th><th>Aksi</th><th>Target</th><th>Detail</th></tr></thead><tbody>{entries.map((entry) => <tr key={entry.id}><td>{new Date(entry.createdAt).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} WIB</td><td>{entry.actor}</td><td className="strong">{entry.action}</td><td>{entry.target || '—'}</td><td><small>{entry.detail ? JSON.stringify(entry.detail) : '—'}</small></td></tr>)}</tbody></table></div>}
  </>
}

function ThresholdsTab({ readOnly }) {
  const { thresholds, updateThresholds } = useMonitor()
  const [form, setForm] = useState(thresholds)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  useEffect(() => setForm(thresholds), [thresholds])
  function change(metric, key, value) {
    setSaved(false)
    setForm((current) => ({ ...current, [metric]: { ...current[metric], [key]: value === '' ? '' : Number(value) } }))
  }
  async function submit(event) {
    event.preventDefault()
    for (const metric of ['cpu', 'ram', 'disk']) {
      const { warn, crit } = form[metric]
      if (!(warn > 0 && warn < crit && crit <= 100)) return setError(metric.toUpperCase() + ': peringatan harus lebih kecil dari kritis (1–100%).')
    }
    try { await updateThresholds(form); setError(''); setSaved(true) }
    catch (e) { setError(e.message) }
  }
  return <><form onSubmit={submit}>
    <div className="table-wrap"><table className="table"><thead><tr><th>Metrik</th><th>Peringatan</th><th>Kritis</th></tr></thead><tbody>{[['cpu', 'CPU'], ['ram', 'RAM'], ['disk', 'Disk']].map(([key, label]) => <tr key={key}><td className="strong">{label}</td>{['warn', 'crit'].map((field) => <td key={field}><label className="num-input"><input aria-label={label + ' ' + field} type="number" min="1" max="100" value={form[key][field]} disabled={readOnly} onChange={(event) => change(key, field, event.target.value)} /><span>%</span></label></td>)}</tr>)}</tbody></table></div>
    <p className="muted small">Ambang mengatur indikator serta alert CPU, RAM, dan disk untuk seluruh sumber. Nilai pengukuran tetap berasal dari mesin.</p>
    {error && <p className="txt-red small" role="alert">{error}</p>}{saved && <p className="txt-green small" role="status">Ambang berhasil disimpan.</p>}
    {!readOnly && <div className="form-actions"><button className="btn btn-primary"><Save size={16} /> Simpan ambang</button></div>}
  </form>
  <StatusThresholdsForm readOnly={readOnly} />
  </>
}

function UserForm({ initial, onCancel, onDone }) {
  const { saveUser } = useAuth()
  const [form, setForm] = useState({ ...EMPTY, ...initial, password: '' })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const editing = Boolean(initial?.id)
  const update = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }))
  async function submit(event) {
    event.preventDefault()
    if (!form.name.trim() || !form.username.trim()) return setError('Nama dan nama pengguna wajib diisi.')
    if (form.email && !/^\S+@\S+\.\S+$/.test(form.email)) return setError('Format email tidak valid.')
    if ((!editing || form.password) && form.password.length < 12) return setError('Kata sandi minimal 12 karakter.')
    setSaving(true)
    const result = await saveUser({ ...form, username: form.username.trim() })
    setSaving(false)
    if (!result.ok) return setError(result.message)
    onDone(editing ? 'Data pengguna diperbarui.' : 'Pengguna berhasil ditambahkan.')
  }
  return <form className="user-form" onSubmit={submit}>
    <div className="user-form-head"><div><h4>{editing ? 'Ubah data pengguna' : 'Tambah pengguna'}</h4><p className="muted small">Kata sandi minimal 12 karakter dan tidak disimpan dalam bentuk teks biasa.</p></div><Badge tone="teal" icon={false}>{editing ? 'Edit' : 'Baru'}</Badge></div>
    <div className="form-grid g3">
      <label className="field"><span>NIP / ID pegawai</span><input value={form.nip} onChange={update('nip')} /></label>
      <label className="field"><span>Nama lengkap</span><input value={form.name} onChange={update('name')} required /></label>
      <label className="field"><span>Nama pengguna</span><input value={form.username} onChange={update('username')} required disabled={initial?.primary} /></label>
      <label className="field"><span>Email</span><input type="email" value={form.email} onChange={update('email')} /></label>
      <label className="field"><span>{editing ? 'Kata sandi baru (opsional)' : 'Kata sandi awal'}</span><input type="password" autoComplete="new-password" value={form.password} onChange={update('password')} minLength={12} required={!editing} /></label>
      <label className="field"><span>Peran</span><select value={form.role} disabled={initial?.primary} onChange={update('role')}><option>Administrator</option><option>Operator</option><option>Manajer</option></select></label>
      <label className="field"><span>Status akun</span><select value={form.status} disabled={initial?.primary} onChange={update('status')}><option>Aktif</option><option>Nonaktif</option></select></label>
    </div>
    {error && <p className="txt-red small" role="alert">{error}</p>}
    <div className="form-actions"><button type="button" className="btn btn-ghost" onClick={onCancel}>Batal</button><button className="btn btn-primary" disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan pengguna'}</button></div>
  </form>
}

function UsersTab({ readOnly }) {
  const { users, user, deleteUser } = useAuth()
  const [editing, setEditing] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  async function remove(target) {
    const result = await deleteUser(target.id)
    setConfirm(null)
    if (!result.ok) return setError(result.message)
    setNotice('Akun ' + target.username + ' dihapus.')
  }
  function done(message) { setEditing(null); setNotice(message); setError('') }
  return <>
    <div className="sub-head"><div><h4>Daftar pengguna</h4><p className="muted small">{users.length} akun terdaftar · dikelola melalui backend</p></div>{!readOnly && !editing && <button className="btn btn-outline" onClick={() => setEditing({})}><Plus size={16} /> Tambah pengguna</button>}</div>
    {notice && <p className="txt-green small" role="status">{notice}</p>}{error && <p className="txt-red small" role="alert">{error}</p>}
    {editing && <UserForm key={editing.id || 'new'} initial={editing.id ? editing : null} onCancel={() => setEditing(null)} onDone={done} />}
    <div className="table-wrap"><table className="table"><thead><tr><th>NIP</th><th>Nama</th><th>Pengguna</th><th>Email</th><th>Peran</th><th>Status</th>{!readOnly && <th>Tindakan</th>}</tr></thead><tbody>{users.map((entry) => <tr key={entry.id}><td>{entry.nip || '—'}</td><td className="strong">{entry.name}</td><td>{entry.username}</td><td>{entry.email || '—'}</td><td>{entry.role}</td><td><Badge tone={entry.status === 'Aktif' ? 'green' : 'grey'} icon={false}>{entry.status}</Badge></td>{!readOnly && <td><div className="actions">{confirm === entry.id ? <><span className="small">Hapus akun?</span><button className="link txt-red" onClick={() => remove(entry)}>Ya</button><button className="link" onClick={() => setConfirm(null)}>Batal</button></> : <><button className="link" onClick={() => { setEditing(entry); setNotice('') }}>Edit</button>{entry.primary ? <span className="tag">Akun utama</span> : entry.id !== user?.id && <button className="link txt-red" onClick={() => setConfirm(entry.id)}>Hapus</button>}</>}</div></td>}</tr>)}</tbody></table></div>
  </>
}

export default function Konfigurasi() {
  const { canEdit } = useAuth()
  const [tab, setTab] = useState('sumber')
  const tabs = [['sumber', 'Sumber'], ['ambang', 'Ambang'], ['pengguna', 'Pengguna'], ['integrasi', 'Integrasi'], ...(canEdit ? [['audit', 'Log Aktivitas']] : [])]
  return <>
    <PageHead title="Konfigurasi" sub="Sumber dan akses mengikuti data yang tersimpan di backend." right={<span className="connection-chip connected"><ShieldCheck size={14} /> {canEdit ? 'Administrator' : 'Akses baca'}</span>} />
    <Notice tone="info" title="Nilai metrik bersifat baca-saja.">Konfigurasi tidak dapat mengubah hasil pengukuran yang diterima dari perangkat.</Notice>
    <Card className="mt"><div className="tabline">{tabs.map(([key, label]) => <button type="button" key={key} className={tab === key ? 'on' : ''} onClick={() => setTab(key)}>{label}</button>)}</div>
      {tab === 'integrasi' && <Integrations />}{tab === 'sumber' && <SourcesTab readOnly={!canEdit} />}{tab === 'audit' && canEdit && <AuditTab />}{tab === 'ambang' && <ThresholdsTab readOnly={!canEdit} />}{tab === 'pengguna' && <UsersTab readOnly={!canEdit} />}
    </Card>
  </>
}
