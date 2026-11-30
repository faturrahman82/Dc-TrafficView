export const providerLabel = (provider) => ({ collector: 'Collector lokal', proxmox: 'Proxmox', hmon: 'HMPS' }[provider] || 'Collector lokal')
export function supportsMetric(source, metric) {
  const capability = { networkRxMbps: 'network', networkTxMbps: 'network', temperatureC: 'temperature', diskReadBps: 'diskio', diskWriteBps: 'diskio', latencyMs: 'latency' }[metric] || metric
  if (source.capabilities) return Boolean(source.capabilities[capability])
  return ['cpu', 'ram', 'disk', 'networkRxMbps', 'networkTxMbps'].includes(metric) || (metric === 'temperatureC' && source.sample?.temperatureC != null)
}
