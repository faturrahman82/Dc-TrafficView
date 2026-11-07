import { describe, expect, it } from 'vitest'
import { prepareVpsHistory, mbps, sampledTime } from './vps'

describe('VPS history presentation', () => {
  it('orders actual samples, converts units, and leaves missing periods empty', () => {
    const points = prepareVpsHistory([
      { t: 20000, cpu: 0, memPct: null, rxBps: 0, diskReadBps: 1048576 },
      { t: 5000, cpu: 12, memPct: 48, rxBps: 125000 },
    ])
    expect(points.map((p) => p.t)).toEqual([5000, 10000, 20000])
    expect(points[0].rx).toBe(1)
    expect(points[1].cpu).toBeNull()
    expect(points[2]).toMatchObject({ cpu: 0, ram: null, rx: 0, read: 1 })
    expect(mbps(null)).toBeNull()
  })
  it('keeps invalid timestamps out of charts and formats missing times safely', () => {
    expect(prepareVpsHistory([{ time: 'bad', cpu: 50 }])).toEqual([])
    expect(sampledTime(null)).toBe('Belum dilaporkan')
  })
})
