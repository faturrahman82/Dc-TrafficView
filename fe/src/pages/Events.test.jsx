import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

const state = vi.hoisted(() => ({ events: [
  { id: 2, sourceName: 'Laptop Windows', type: 'resolved', severity: 'warning', metric: 'cpu', message: 'CPU kembali normal.', occurredAt: '2026-11-03T04:02:00.000Z' },
  { id: 1, sourceName: 'Ubuntu Web', type: 'opened', severity: 'critical', metric: 'disk', message: 'Disk melewati ambang kritis.', occurredAt: '2026-11-03T04:00:00.000Z' },
], loading: false }))
vi.mock('../context/MonitorContext', () => ({ useMonitor: () => state }))

import Events from './Events'

describe('events page', () => {
  it('lists persisted alert transitions without inventing probe events', () => {
    render(<Events />)
    expect(screen.getByRole('heading', { name: 'Event operasional' })).toBeInTheDocument()
    expect(screen.getByText('Ubuntu Web')).toBeInTheDocument()
    expect(screen.getByText('Laptop Windows')).toBeInTheDocument()
    expect(screen.getByText('Disk melewati ambang kritis.')).toBeInTheDocument()
    expect(screen.queryByText(/probe|packet loss/i)).not.toBeInTheDocument()
  })

  it('shows an empty state for a source with no recorded transitions', () => {
    const previous = state.events
    state.events = []
    render(<Events />)
    expect(screen.getByText('Belum ada event yang tersimpan.')).toBeInTheDocument()
    state.events = previous
  })
})
