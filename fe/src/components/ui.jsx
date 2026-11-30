import { AlertTriangle, Check, Info, WifiOff } from 'lucide-react'
import { time } from '../lib/format'

export function Card({ title, sub, right, children, className = '', pad = true }) {
  return <section className={'card ' + (pad ? 'card-pad ' : '') + className}>
    {(title || right) && <header className="card-head"><div>{title && <h3>{title}</h3>}{sub && <p className="muted small">{sub}</p>}</div>{right}</header>}
    {children}
  </section>
}

export function PageHead({ title, sub, right }) {
  return <div className="page-head"><div><h1>{title}</h1><p className="muted">{sub}</p></div>{right}</div>
}

export const Skel = ({ w = '100%', h = 14, r = 6, style }) => <span className="skel" style={{ width: w, height: h, borderRadius: r, ...style }} />

export function Badge({ tone = 'green', children, icon = true }) {
  return <span className={'badge badge-' + tone}>{icon && tone === 'green' && <Check size={13} strokeWidth={2.6} />}{children}</span>
}

export function Notice({ tone = 'info', title, children }) {
  const Icon = tone === 'info' ? Info : tone === 'red' ? WifiOff : AlertTriangle
  return <div className={'notice notice-' + tone}><Icon size={18} /><div>{title && <strong>{title}</strong>}{children && <div>{children}</div>}</div></div>
}

export function ChartTip({ active, payload, label, fmt, labelFmt }) {
  if (!active || !payload?.length) return null
  const values = payload.filter((item) => item.value != null)
  return <div className="tip" role="tooltip"><strong>{labelFmt ? labelFmt(label) : time(label) + ' WIB'}</strong>
    {payload.map((item) => <div className={item.value == null ? 'tip-row is-empty' : 'tip-row'} key={item.dataKey}>
      <i style={{ background: item.color }} /><span>{item.name}</span><b>{item.value == null ? 'Tidak ada data' : fmt(item.value)}</b>
    </div>)}
    {!values.length && <small>Tidak ada pengukuran pada waktu ini.</small>}
  </div>
}
