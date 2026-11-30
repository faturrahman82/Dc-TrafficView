import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

const state = vi.hoisted(() => ({
  alerts: [{ id: 'server-web-ubuntu:metric_cpu', sourceId: 'server-web-ubuntu', sourceName: 'server-web', metric: 'cpu', severity: 'critical', currentValue: 94, message: 'CPU 94,0%; melewati ambang kritis.', openedAt: '2026-11-03T04:00:00.000Z' }],
  sources: [{ id: 'server-web-ubuntu', name: 'Ubuntu Web' }],
  loading: false,
}))

vi.mock('../context/MonitorContext', () => ({ useMonitor: () => state }))

import Alerts from './Alerts'

describe('alerts page', () => {
  it('shows active alerts with source, severity, and measured value', () => {
    render(<Alerts />)
    expect(screen.getByRole('heading', { name: 'Alert aktif' })).toBeInTheDocument()
    expect(screen.getAllByText('server-web')).toHaveLength(2)
    expect(screen.getAllByText('Kritis')).toHaveLength(2)
    expect(screen.getByText('94,0%')).toBeInTheDocument()
  })

  it('explains the empty state when no threshold or source alert is active', () => {
    const previous = state.alerts
    state.alerts = []
    render(<Alerts />)
    expect(screen.getByText('Tidak ada alert aktif.')).toBeInTheDocument()
    state.alerts = previous
  })
})
