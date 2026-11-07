import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ChartTip } from './ui'
import { dateTime, time } from '../lib/format'
import { metricText } from '../lib/monitoring'

const COLORS = ['#62d6a6', '#67a9ff', '#ffbb64', '#c49bff', '#f384a1', '#66d6df', '#c4d779', '#ffa17a']
function sourceColor(source) {
  const hash = [...source.id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0)
  return COLORS[hash % COLORS.length]
}

function timeFormat(span) {
  if (span > 2 * 86400_000) return (value) => dateTime(value).split(',')[0]
  if (span > 20 * 3600_000) return (value) => dateTime(value).split(', ')[1]?.replace(' WIB', '') || time(value)
  return (value) => time(value)
}

export function ComparisonChart({ rows, metric, sources, height = 260, area = false }) {
  const keys = sources.map((source) => metric + '_' + source.id)
  const hasValues = rows.some((row) => keys.some((key) => Number.isFinite(row[key])))
  if (!hasValues) return <div className="chart-empty">Belum ada pengukuran pada rentang ini.</div>
  const span = rows.length > 1 ? rows.at(-1).t - rows[0].t : 1
  const Chart = area ? AreaChart : LineChart
  const Series = area ? Area : Line
  const isNetwork = ['networkRxMbps', 'networkTxMbps', 'diskReadBps', 'diskWriteBps', 'latencyMs'].includes(metric)
  const isTemperature = metric === 'temperatureC'
  const values = rows.flatMap((row) => keys.map((key) => row[key])).filter(Number.isFinite)
  const maxRate = Math.max(0.01, ...values) * 1.15
  return (
    <ResponsiveContainer width="100%" height={height}>
      <Chart data={rows} margin={{ top: 10, right: 10, bottom: 0, left: 0 }}>
        {area && <defs>{sources.map((source, i) => {
          const color = sourceColor(source, i)
          return <linearGradient key={source.id} id={'fill-' + metric + '-' + source.id} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={color} stopOpacity={0.25} /><stop offset="1" stopColor={color} stopOpacity={0.01} /></linearGradient>
        })}</defs>}
        <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
        <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={timeFormat(span)} tick={{ fontSize: 11, fill: 'var(--chart-label)' }} axisLine={false} tickLine={false} minTickGap={32} />
        <YAxis domain={isNetwork ? [0, maxRate] : isTemperature ? [0, 120] : [0, 100]} tickFormatter={(v) => isNetwork ? metricText(metric, v) : isTemperature ? `${v} °C` : v + '%'} tick={{ fontSize: 11, fill: 'var(--chart-label)' }} axisLine={false} tickLine={false} width={58} />
        <Tooltip content={<ChartTip fmt={(value) => metricText(metric, value)} labelFmt={(value) => dateTime(value)} />} />
        {sources.map((source, index) => {
          const color = sourceColor(source, index)
          return <Series key={source.id} name={source.name} type="linear" dataKey={metric + '_' + source.id} stroke={color} strokeWidth={2} strokeDasharray={index % 3 === 1 ? '6 3' : index % 3 === 2 ? '2 3' : undefined} fill={area ? 'url(#fill-' + metric + '-' + source.id + ')' : undefined} dot={false} isAnimationActive={false} connectNulls={false} />
        })}
      </Chart>
    </ResponsiveContainer>
  )
}

export function RangePicker({ value, onChange }) {
  const options = [['5m', '5 menit'], ['1h', '1 jam'], ['24h', '24 jam'], ['7d', '7 hari'], ['30d', '30 hari']]
  return <div className="range-picker" aria-label="Rentang waktu">{options.map(([key, label]) => <button type="button" key={key} onClick={() => onChange(key)} className={value === key ? 'active' : ''}>{label}</button>)}</div>
}
