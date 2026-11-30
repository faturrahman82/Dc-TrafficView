import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const apiMock = vi.hoisted(() => vi.fn())
vi.mock('../lib/api', () => ({ api: apiMock }))
vi.mock('../context/MonitorContext', () => ({ useMonitor: () => ({ sources: [
  { id: 'windows-laptop', name: 'Laptop Windows', kind: 'windows' },
  { id: 'debian-vm', name: 'VM Debian', kind: 'linux' },
] }) }))
vi.mock('../components/monitoring', () => ({
  ComparisonChart: ({ rows }) => <output data-testid="report-chart">{rows.map((row) => `${row['cpu_windows-laptop'] ?? 'gap'}:${row['cpu_debian-vm'] ?? 'gap'}`).join('|')}</output>,
}))

import Reports from './Reports'

function renderReports() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={queryClient}><Reports /></QueryClientProvider>)
}

describe('reports page', () => {
  beforeEach(() => {
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    apiMock.mockReset()
    apiMock.mockResolvedValue({ rows: [
      { t: 1_799_999_990_000, cpu: 31, ram: 50, disk: 20, networkRxMbps: 2.4, networkTxMbps: 0.8 },
      { t: 1_800_000_000_000, cpu: null, ram: null, disk: null, networkRxMbps: null, networkTxMbps: null },
    ] })
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(['csv']), headers: { get: () => 'attachment; filename="report.csv"' } })
    globalThis.URL.createObjectURL = vi.fn(() => 'blob:report')
    globalThis.URL.revokeObjectURL = vi.fn()
  })

  afterEach(() => vi.restoreAllMocks())

  it('loads real history for selected sources and retains data gaps', async () => {
    renderReports()
    expect(await screen.findByRole('heading', { name: 'Laporan metrik' })).toBeInTheDocument()
    await waitFor(() => expect(apiMock).toHaveBeenCalledTimes(2))
    expect(screen.getByTestId('report-chart')).toHaveTextContent('31:31')
    expect(screen.getByTestId('report-chart')).toHaveTextContent('gap:gap')
    expect(screen.getAllByText('Tidak ada pengukuran')).toHaveLength(2)
  })

  it('downloads CSV using the chosen source and range filters', async () => {
    const user = userEvent.setup()
    renderReports()
    await screen.findByRole('heading', { name: 'Laporan metrik' })
    await user.click(screen.getByRole('checkbox', { name: /VM Debian/ }))
    await user.click(screen.getByRole('button', { name: 'Unduh CSV' }))
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledWith(expect.stringContaining('sourceIds=windows-laptop'), expect.objectContaining({ credentials: 'include' })))
  })

  it('downloads the formatted Excel report with the same filters', async () => {
    const user = userEvent.setup()
    renderReports()
    await screen.findByRole('heading', { name: 'Laporan metrik' })
    await user.click(screen.getByRole('button', { name: 'Unduh Excel' }))
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledWith(expect.stringContaining('/api/reports/metrics.xlsx?'), expect.objectContaining({ credentials: 'include' })))
  })
})
