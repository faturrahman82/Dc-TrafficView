const CSV_HEADERS = [
  'source_id', 'source_name', 'timestamp_utc', 'cpu_percent', 'ram_percent',
  'ram_used_bytes', 'ram_total_bytes', 'disk_mount', 'disk_percent',
  'disk_used_bytes', 'disk_total_bytes', 'network_rx_mbps', 'network_tx_mbps',
  'temperature_c', 'temperature_sensor', 'disk_read_bps', 'disk_write_bps', 'latency_ms',
]

export function csvCell(value) {
  if (value == null) return ''
  let text = String(value)
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

export function serializeMetricsCsv(sources) {
  const rows = [CSV_HEADERS.join(',')]
  for (const source of sources) {
    for (const point of source.rows) {
      const missing = point.cpu == null && point.ram == null && point.disk == null
        && point.networkRxMbps == null && point.networkTxMbps == null && point.temperatureC == null && point.diskReadBps == null && point.diskWriteBps == null && point.latencyMs == null
      const values = missing
        ? [source.sourceId, source.sourceName, new Date(point.t).toISOString(), ...Array(CSV_HEADERS.length - 3).fill(null)]
        : [source.sourceId, source.sourceName, new Date(point.t).toISOString(), point.cpu, point.ram,
            point.ramUsedBytes, point.ramTotalBytes, source.diskMount, point.disk,
            point.diskUsedBytes, point.diskTotalBytes, point.networkRxMbps, point.networkTxMbps,
            point.temperatureC, point.temperatureSensor, point.diskReadBps, point.diskWriteBps, point.latencyMs]
      rows.push(values.map(csvCell).join(','))
    }
  }
  return rows.join('\r\n') + '\r\n'
}
