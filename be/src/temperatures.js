const temperature = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= -50 && v <= 200) ? v : null

export function mapHostThermal(data, nodeName) {
  if (!data || data.node !== nodeName || data.unit !== 'celsius') return []
  const readings = []
  if (temperature(data.cpu_temp) != null) readings.push({ sensor: 'CPU', celsius: data.cpu_temp })
  for (const [sensor, value] of Object.entries(data.sensors || {})) {
    if (temperature(value) != null) readings.push({ sensor, celsius: value })
  }
  return readings
}

export function readTemperatures(detail) {
  let output = detail?.sensorsOutput
  if (typeof output === 'string') {
    try { output = JSON.parse(output) } catch { return [] }
  }
  if (!output || typeof output !== 'object') return []
  const readings = []
  for (const [chip, features] of Object.entries(output)) {
    if (!features || typeof features !== 'object') continue
    for (const [label, values] of Object.entries(features)) {
      if (!values || typeof values !== 'object') continue
      for (const [key, value] of Object.entries(values)) {
        if (!/^temp\d+_input$/.test(key) || temperature(value) == null) continue
        readings.push({ sensor: `${chip} / ${label}`, celsius: value })
      }
    }
  }
  return readings
}

export function mapTemperatureSensors(data) {
  return Array.isArray(data) ? data.filter((item) => typeof item?.sensor === 'string' && temperature(item.temperature) != null && (!item.unit || item.unit === 'celsius')).map((item) => ({ sensor: item.sensor, celsius: item.temperature })) : []
}
