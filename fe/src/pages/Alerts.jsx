import { useMemo, useState } from 'react'
import { CircleAlert, Clock3 } from 'lucide-react'
import { useMonitor } from '../context/MonitorContext'
import { Card, PageHead } from '../components/ui'
import { dateTime, pct } from '../lib/format'

const severityName = { critical: 'Kritis', warning: 'Peringatan' }

export default function Alerts() {
  const { alerts, loading } = useMonitor()
  const [sourceId, setSourceId] = useState('all')
  const [severity, setSeverity] = useState('all')
  const sourceOptions = useMemo(() => [...new Map(alerts.map((alert) => [alert.sourceId, { id: alert.sourceId, name: alert.sourceName }])).values()], [alerts])
  const shown = alerts.filter((alert) => (sourceId === 'all' || alert.sourceId === sourceId) && (severity === 'all' || alert.severity === severity))

  return <>
    <PageHead title="Alert aktif" sub="Alert berasal dari ambang CPU, RAM, disk, dan sumber yang berhenti mengirim sampel." />
    <div className="filter-card card">
      <label className="field"><span>Sumber</span><select value={sourceId} onChange={(event) => setSourceId(event.target.value)}><option value="all">Semua sumber</option>{sourceOptions.map((source) => <option value={source.id} key={source.id}>{source.name}</option>)}</select></label>
      <label className="field"><span>Tingkat</span><select value={severity} onChange={(event) => setSeverity(event.target.value)}><option value="all">Semua tingkat</option><option value="critical">Kritis</option><option value="warning">Peringatan</option></select></label>
      <span className="result-count">{shown.length} alert</span>
    </div>
    {loading ? <div className="empty-state">Mengambil alert…</div> : !shown.length ? <div className="empty-state"><CircleAlert size={18} />{alerts.length ? 'Tidak ada alert yang cocok dengan filter.' : 'Tidak ada alert aktif.'}</div> : (
      <div className="alert-list">{shown.map((alert) => <Card key={alert.id} className={'alert-card ' + (alert.severity === 'critical' ? 'critical' : 'warning')}>
        <span className="alert-mark"><CircleAlert size={18} /></span>
        <div className="alert-main"><div className="alert-title-row"><strong>{alert.sourceName}</strong><span className={'severity-badge ' + alert.severity}>{severityName[alert.severity] || 'Alert'}</span></div>
          <p>{alert.message}</p><small>{alert.metric === 'source' ? 'Ketersediaan sumber' : alert.metric.toUpperCase()} · Mulai {dateTime(Date.parse(alert.openedAt))}</small>
        </div>
        <strong className="alert-reading">{alert.currentValue == null || alert.metric === 'source' ? '—' : pct(alert.currentValue)}</strong>
      </Card>)}</div>
    )}
    <p className="page-footnote"><Clock3 size={14} /> Alert pulih otomatis setelah sampel kembali atau metrik berada di bawah ambang peringatan.</p>
  </>
}
