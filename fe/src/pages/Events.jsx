import { Activity, CircleCheck, CirclePlus, RefreshCw } from 'lucide-react'
import { useMonitor } from '../context/MonitorContext'
import { PageHead } from '../components/ui'
import { dateTime, pct } from '../lib/format'

const EVENT_META = {
  opened: { label: 'Dibuka', Icon: CirclePlus, tone: 'critical' },
  severity_changed: { label: 'Tingkat berubah', Icon: RefreshCw, tone: 'warning' },
  resolved: { label: 'Pulih', Icon: CircleCheck, tone: 'resolved' },
}

export default function Events() {
  const { events, loading } = useMonitor()
  return <>
    <PageHead title="Event operasional" sub="Riwayat pembukaan, perubahan tingkat, dan pemulihan alert yang tersimpan." />
    <section className="card event-card" aria-label="Daftar event">
      <div className="event-card-head"><div><Activity size={17} /><strong>Perubahan terbaru</strong></div><span>{events.length} event dimuat</span></div>
      {loading ? <div className="empty-state">Mengambil event…</div> : !events.length ? <div className="empty-state"><Activity size={18} />Belum ada event yang tersimpan.</div> : <ol className="event-list">{events.map((event) => {
        const meta = EVENT_META[event.type] || EVENT_META.opened
        const Icon = meta.Icon
        return <li key={event.id}>
          <span className={'event-marker ' + meta.tone}><Icon size={15} /></span>
          <div className="event-content"><div className="event-title-row"><strong>{event.sourceName}</strong><span className={'severity-badge ' + (event.severity === 'critical' ? 'critical' : 'warning')}>{meta.label}</span></div>
            <p>{event.message}</p><small>{event.metric === 'source' ? 'Ketersediaan sumber' : event.metric.toUpperCase()}{event.currentValue == null || event.metric === 'source' ? '' : ' · ' + pct(event.currentValue)}</small>
          </div>
          <time>{dateTime(Date.parse(event.occurredAt))}</time>
        </li>
      })}</ol>}
    </section>
  </>
}
