import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { Card } from './ui'
import { dateTime } from '../lib/format'
import { providerLabel } from '../lib/sources'

export default function Integrations() {
  const { canEdit } = useAuth()
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')
  const query = useQuery({ queryKey: ['integrations'], queryFn: ({ signal }) => api('/api/integrations', { signal }), refetchInterval: 5000 })
  async function check() {
    setChecking(true); setError('')
    try { await api('/api/integrations/check', { method: 'POST' }); await query.refetch() }
    catch (e) { setError(e.message) } finally { setChecking(false) }
  }
  return <Card title="Integrasi API" sub="Backend mengumpulkan sampel tanpa menunggu halaman dibuka." right={canEdit && <button className="btn btn-outline" disabled={checking} onClick={check}>{checking ? 'Memeriksa…' : 'Periksa koneksi'}</button>}>
    {(error || query.error) && <p role="alert">{error || query.error.message}</p>}
    <div className="fleet-provider-list">{Object.entries(query.data?.integrations || {}).map(([provider, info]) => <div key={provider}><strong>{providerLabel(provider)}</strong><span>{!info.configured ? 'Belum dikonfigurasi' : info.error ? 'Koneksi bermasalah' : info.lastSuccessAt ? 'Terhubung' : 'Menunggu pembacaan'} · {info.intervalSeconds} detik</span><small>{info.lastSuccessAt ? dateTime(Date.parse(info.lastSuccessAt)) : 'Belum ada pembacaan sukses'}</small></div>)}</div>
    <p className="muted small">Kunci dikelola melalui konfigurasi backend. Tidak ada kunci yang ditampilkan di browser.</p>
  </Card>
}
