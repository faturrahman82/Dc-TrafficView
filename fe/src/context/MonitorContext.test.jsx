import { describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const apiMock = vi.hoisted(() => vi.fn())
const listeners = vi.hoisted(() => ({}))
const socket = vi.hoisted(() => ({
  on: vi.fn((event, handler) => { listeners[event] = handler }),
  disconnect: vi.fn(),
}))
const ioMock = vi.hoisted(() => vi.fn(() => socket))

vi.mock('../lib/api', () => ({ api: apiMock, jsonBody: JSON.stringify }))
vi.mock('socket.io-client', () => ({ io: ioMock }))

import { MonitorProvider, useMonitor } from './MonitorContext'

function StateView() {
  const { sources, alerts, events, socketConnected } = useMonitor()
  return <output data-testid="monitor-state">{sources.length}:{alerts.length}:{events.length}:{socketConnected ? 'live' : 'offline'}</output>
}

describe('monitor live state', () => {
  it('loads persisted data and applies live alert and event changes', async () => {
    Object.keys(listeners).forEach((key) => delete listeners[key])
    apiMock.mockImplementation(async (path) => {
      if (path === '/api/overview') return { sources: [{ id: 'windows-laptop', name: 'Laptop Windows', status: 'terbaru', lastReceivedAt: new Date().toISOString() }], alerts: [] }
      if (path === '/api/events?limit=100') return { events: [] }
      if (path === '/api/settings/thresholds') return { thresholds: { cpu: { warn: 80, crit: 90 }, ram: { warn: 80, crit: 90 }, disk: { warn: 80, crit: 90 } } }
      if (path === '/api/settings/status-thresholds') return { statusThresholds: { freshMs: 5000, staleMs: 30000 } }
      if (path === '/api/racks') return { racks: [] }
      throw new Error(`Unexpected API request: ${path}`)
    })
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<QueryClientProvider client={queryClient}><MonitorProvider><StateView /></MonitorProvider></QueryClientProvider>)
    await waitFor(() => expect(screen.getByText('1:0:0:offline')).toBeInTheDocument())
    const alert = { id: 'windows-laptop:metric_cpu', sourceId: 'windows-laptop', state: 'active', severity: 'warning' }
    const event = { id: 11, sourceId: 'windows-laptop', type: 'opened' }
    act(() => listeners.connect())
    await waitFor(() => expect(screen.getByTestId('monitor-state')).toHaveTextContent('1:0:0:live'))
    await act(async () => {
      listeners['alert:update'](alert)
      listeners['event:new'](event)
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    await waitFor(() => expect(screen.getByTestId('monitor-state')).toHaveTextContent('1:1:1:live'))
    await act(async () => {
      listeners['alert:update']({ ...alert, state: 'resolved' })
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    await waitFor(() => expect(screen.getByTestId('monitor-state')).toHaveTextContent('1:0:1:live'))
  })
})
