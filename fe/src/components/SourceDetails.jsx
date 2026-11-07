import { detailValue } from '../lib/vps'

export default function SourceDetails({ data }) {
  if (data == null) return <p className="muted">Detail ini belum disediakan oleh sumber.</p>
  if (Array.isArray(data)) return !data.length ? <p className="muted">Tidak ada item yang dilaporkan.</p> : data.every((v) => v == null || typeof v !== 'object') ? <div className="vps-tags">{data.map((v, i) => <span key={i}>{String(v)}</span>)}</div> : <div>{data.map((v, i) => <div className="vps-detail-item" key={i}><SourceDetails data={v} /></div>)}</div>
  if (typeof data !== 'object') return <span>{String(data)}</span>
  return <dl className="vps-fields">{Object.entries(data).map(([key, value]) => <div key={key}><dt>{key.replace(/([a-z])([A-Z])/g, '$1 $2')}</dt><dd>{value && typeof value === 'object' ? <SourceDetails data={value} /> : detailValue(key, value)}</dd></div>)}</dl>
}
