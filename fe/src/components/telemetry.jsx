import { CheckCircle2, Clock3, Cpu, Database, HardDrive, MemoryStick, WifiOff } from 'lucide-react'
import { Card } from './ui'
import { bytes, pct, time } from '../lib/format'
import { rate } from '../lib/monitoring'
import { supportsMetric } from '../lib/sources'

const metricIcons = { cpu: Cpu, ram: MemoryStick, disk: HardDrive }
const metricLabels = { cpu: 'CPU', ram: 'RAM', disk: 'Disk' }
const statusInfo = {
  berhenti: { label: 'Berhenti', tone: 'muted', Icon: Clock3 },
  offline: { label: 'Offline', tone: 'bad', Icon: WifiOff },
  menunggu: { label: 'Belum ada data', tone: 'muted', Icon: Clock3 },
  terbaru: { label: 'Aktif', tone: 'good', Icon: CheckCircle2 },
  kedaluwarsa: { label: 'Terlambat', tone: 'warn', Icon: Clock3 },
  terputus: { label: 'Terputus', tone: 'bad', Icon: WifiOff },
}

export function SourceStatus({ status }) {
  const item = statusInfo[status] || statusInfo.menunggu
  const Icon = item.Icon
  return <span className={'source-status ' + item.tone}><Icon size={14} />{item.label}</span>
}

export function MetricValue({ source, metric, compact = false }) {
  const sample = source.sample
  const value = sample?.[metric === 'cpu' ? 'cpuPercent' : metric === 'ram' ? 'memoryPercent' : 'diskPercent']
  const used = metric === 'ram' ? sample?.memoryUsedBytes : sample?.diskUsedBytes
  const total = metric === 'ram' ? sample?.memoryTotalBytes : sample?.diskTotalBytes
  return (
    <div className={'metric-value-card ' + (compact ? 'compact' : '')}>
      <div className="metric-mini-label">{metricLabels[metric]}</div>
      <strong className="metric-reading">{pct(value)}</strong>
      <div className="metric-progress"><span style={{ width: value == null ? '0%' : Math.max(0, Math.min(100, value)) + '%' }} /></div>
      <div className="metric-capacity">{value == null ? 'Belum ada pengukuran' : metric === 'cpu' ? (source.logicalCpuCount || '—') + ' inti logis' : bytes(used, 1) + ' dari ' + bytes(total, 1)}</div>
    </div>
  )
}

export function SourcePanel({ source }) {
  const sample = source.sample
  return (
    <Card className="source-panel" pad={false}>
      <div className="source-panel-head">
        <div className="source-identity">
          <span className={'source-kind-icon ' + (source.kind === 'linux' ? 'linux' : 'windows')}><Database size={18} /></span>
          <div><h2>{source.name}</h2><p>{source.hostname || 'Menunggu hostname'}{source.osName ? ' · ' + source.osName + ' ' + (source.osVersion || '') : ''}</p></div>
        </div>
        <SourceStatus status={source.status} />
      </div>
      <div className="source-metrics">{['cpu', 'ram', 'disk'].map((metric) => <MetricValue key={metric} source={source} metric={metric} />)}</div>
      <div className="network-rate-row" aria-label={'Trafik jaringan ' + source.name}>
        <div><small>Masuk (Receive/RX)</small><strong>{rate(sample?.networkRxMbps)}</strong></div>
        <div><small>Keluar (Transmit/TX)</small><strong>{rate(sample?.networkTxMbps)}</strong></div>
        <small>{!supportsMetric(source, 'networkRxMbps') ? 'Trafik belum disediakan penyedia' : 'Interface: ' + (sample?.networkInterfaces?.join(', ') || (sample?.networkRxMbps != null ? 'dilaporkan penyedia' : 'menunggu sampel pembanding'))}</small>
      </div>
      {supportsMetric(source, 'temperatureC') && <div className="temperature-row" aria-label="Suhu CPU">
        <div><small>Suhu CPU</small><strong>{Number.isFinite(sample?.temperatureC) ? `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(sample.temperatureC)} °C` : 'Belum tersedia'}</strong></div>
        <small>{sample?.temperatureSensor ? `Sensor: ${sample.temperatureSensor}` : 'Sensor suhu belum melaporkan data'}</small>
      </div>}
      <div className="source-panel-foot">
        <span><HardDrive size={14} /> Disk {sample?.diskMount || source.diskMount || '—'}</span>
        <span>{source.lastReceivedAt ? 'Terakhir diterima ' + time(Date.parse(source.lastReceivedAt)) + ' WIB' : 'Belum menerima sampel'}</span>
      </div>
    </Card>
  )
}

export function MetricIcon({ metric, size = 17 }) {
  const Icon = metricIcons[metric] || Cpu
  return <Icon size={size} />
}
