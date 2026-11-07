import { describe, expect, it } from 'vitest'
import { effectiveFreshMs, historyStats, mergeHistory, sourceStatus } from './monitoring'

describe('monitoring data behavior', () => {
  it('marks unreported, recent, delayed, and disconnected sources', () => {
    const now = Date.parse('2026-11-01T15:00:00.000Z')
    expect(sourceStatus(null, now)).toBe('menunggu')
    expect(sourceStatus(new Date(now - 5_000).toISOString(), now)).toBe('terbaru')
    expect(sourceStatus(new Date(now - 6_000).toISOString(), now)).toBe('kedaluwarsa')
    expect(sourceStatus(new Date(now - 15_000).toISOString(), now, { freshMs: 15_000, staleMs: 60_000 })).toBe('terbaru')
    expect(sourceStatus(new Date(now - 25_000).toISOString(), now)).toBe('kedaluwarsa')
    expect(sourceStatus(new Date(now - 31_000).toISOString(), now)).toBe('terputus')
  })

  it('keeps sources polled over an API fresh between polls and leaves collectors at 5 seconds', () => {
    const now = Date.parse('2026-11-07T15:00:00.000Z')
    const defaults = { freshMs: 5_000, staleMs: 30_000 }
    expect(effectiveFreshMs('collector', defaults)).toBe(5_000)
    expect(effectiveFreshMs('proxmox', defaults)).toBe(11_000)
    expect(effectiveFreshMs('hmon', defaults)).toBe(21_000)
    expect(sourceStatus(new Date(now - 5_001).toISOString(), now, defaults, 'collector')).toBe('kedaluwarsa')
    expect(sourceStatus(new Date(now - 5_600).toISOString(), now, defaults, 'proxmox')).toBe('terbaru')
    expect(sourceStatus(new Date(now - 10_000).toISOString(), now, defaults, 'hmon')).toBe('terbaru')
    expect(sourceStatus(new Date(now - 21_001).toISOString(), now, defaults, 'hmon')).toBe('kedaluwarsa')
    expect(sourceStatus(new Date(now - 30_001).toISOString(), now, defaults, 'hmon')).toBe('terputus')
    expect(effectiveFreshMs('hmon', { freshMs: 5_000, staleMs: 15_000 })).toBe(14_000)
  })

  it('keeps gaps empty while aligning history from both sources', () => {
    const sources = [{ id: 'windows-laptop' }, { id: 'debian-vm' }]
    const result = mergeHistory({
      'windows-laptop': [{ t: 5000, cpu: 12 }, { t: 15000, cpu: 25 }],
      'debian-vm': [{ t: 5000, cpu: 40 }, { t: 10000, cpu: 50 }],
    }, sources, 'cpu')
    expect(result).toEqual([
      { t: 5000, 'cpu_windows-laptop': 12, 'cpu_debian-vm': 40 },
      { t: 10000, 'cpu_debian-vm': 50 },
      { t: 15000, 'cpu_windows-laptop': 25 },
    ])
  })

  it('computes average and peak only from actual numeric samples', () => {
    expect(historyStats([{ cpu: 20 }, { cpu: null }, { cpu: 40 }], 'cpu')).toEqual({ average: 30, peak: 40, count: 2 })
    expect(historyStats([{ cpu: null }], 'cpu')).toEqual({ average: null, peak: null, count: 0 })
  })
})
