import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const state = vi.hoisted(() => ({
  sources: [
    { id: 'windows-laptop', name: 'Laptop Windows', kind: 'windows', status: 'terbaru', hostname: 'MAUL-PC', osName: 'Windows', osVersion: '11', diskMount: 'C:\\', lastReceivedAt: '2026-11-01T15:00:00.000Z', logicalCpuCount: 8, sample: { cpuPercent: 22, memoryPercent: 50, memoryUsedBytes: 8_000_000_000, memoryTotalBytes: 16_000_000_000, diskPercent: 30, diskUsedBytes: 150_000_000_000, diskTotalBytes: 500_000_000_000, diskMount: 'C:\\' } },
    { id: 'debian-vm', name: 'VM Debian', kind: 'linux', status: 'terputus', hostname: 'dc-trafficview', osName: 'Debian GNU/Linux', osVersion: '13', diskMount: '/', lastReceivedAt: null, logicalCpuCount: null, sample: null },
  ], alerts: [], events: [], loading: false, socketConnected: true, error: '',
}))

vi.mock('../context/MonitorContext', () => ({ useMonitor: () => state }))
vi.mock('../lib/useHistory', () => ({ useHistory: () => ({ history: {}, error: '' }) }))

import Ringkasan from './Ringkasan'

describe('monitoring overview', () => {
  it('shows two real sources and does not fill missing VM readings with demo numbers', () => {
    render(<MemoryRouter><Ringkasan /></MemoryRouter>)
    expect(screen.getAllByText('Laptop Windows')[0]).toBeInTheDocument()
    expect(screen.getAllByText('VM Debian')[0]).toBeInTheDocument()
    expect(screen.getByText('22,0%')).toBeInTheDocument()
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(3)
    expect(screen.getAllByText('Terputus').length).toBeGreaterThan(0)
    expect(screen.getByText('Sumber terdaftar')).toBeInTheDocument()
    expect(screen.getAllByText('Aktif').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Alert aktif').length).toBeGreaterThan(0)
  })

  it('shows an explicit empty state when no sources are configured', () => {
    const previous = state.sources
    state.sources = []
    render(<MemoryRouter><Ringkasan /></MemoryRouter>)
    expect(screen.getByText('Belum ada sumber terdaftar.')).toBeInTheDocument()
    state.sources = previous
  })
})
