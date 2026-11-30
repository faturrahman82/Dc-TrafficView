import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const state = vi.hoisted(() => ({
  sources: [{ id: 'windows-laptop', name: 'Laptop Windows', status: 'terbaru', hostname: 'pc', osName: 'Windows', osVersion: '11', diskMount: 'C:\\' }],
  thresholds: { cpu: { warn: 80, crit: 90 }, ram: { warn: 80, crit: 90 }, disk: { warn: 80, crit: 90 } },
  statusThresholds: { freshMs: 5000, staleMs: 30000 },
  updateThresholds: vi.fn(),
  updateStatusThresholds: vi.fn(async (value) => ({ statusThresholds: value })),
  registerSource: vi.fn(async (source) => ({ source: { ...source }, token: `${source.sourceId}.rahasia-sekali-tampil` })),
}))
const auth = vi.hoisted(() => ({ canEdit: true, users: [], user: { id: 1 } }))

vi.mock('../context/MonitorContext', () => ({ useMonitor: () => state }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('../components/Integrations', () => ({ default: () => null }))
vi.mock('../lib/api', () => ({ api: vi.fn(async () => ({ entries: [{ id: 1, actor: 'admin', action: 'source.create', target: 'ubuntu-app', detail: null, createdAt: '2026-11-06T03:00:00.000Z' }] })) }))

import Konfigurasi from './Konfigurasi'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const renderPage = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Konfigurasi /></QueryClientProvider>)

describe('konfigurasi page', () => {
  it('lets an administrator register a source and shows its token once', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(screen.getByRole('button', { name: /Tambah sumber/ }))
    await user.type(screen.getByLabelText('Nama tampilan'), 'Ubuntu App')
    await user.type(screen.getByLabelText('ID sumber (SOURCE_ID)'), 'ubuntu-app')
    await user.click(screen.getByRole('button', { name: 'Daftarkan sumber' }))
    expect(await screen.findByTestId('new-agent-token')).toHaveTextContent('ubuntu-app.rahasia-sekali-tampil')
    expect(state.registerSource).toHaveBeenCalledWith(expect.objectContaining({ sourceId: 'ubuntu-app', displayName: 'Ubuntu App' }))
    await user.click(screen.getByRole('button', { name: 'Sudah saya simpan' }))
    expect(screen.queryByTestId('new-agent-token')).not.toBeInTheDocument()
  })

  it('rejects an invalid source id before calling the API', async () => {
    state.registerSource.mockClear()
    const user = userEvent.setup()
    renderPage()
    await user.click(screen.getByRole('button', { name: /Tambah sumber/ }))
    await user.type(screen.getByLabelText('Nama tampilan'), 'X')
    await user.type(screen.getByLabelText('ID sumber (SOURCE_ID)'), 'AB')
    await user.click(screen.getByRole('button', { name: 'Daftarkan sumber' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('ID sumber harus')
    expect(state.registerSource).not.toHaveBeenCalled()
  })

  it('saves the K4 status thresholds in milliseconds and validates ordering', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(screen.getByRole('button', { name: 'Ambang' }))
    const fresh = screen.getByLabelText('Batas aktif')
    expect(fresh).toHaveValue(5)
    await user.clear(fresh)
    await user.type(fresh, '10')
    await user.click(screen.getByRole('button', { name: /Simpan ambang status/ }))
    await waitFor(() => expect(state.updateStatusThresholds).toHaveBeenCalledWith({ freshMs: 10000, staleMs: 30000 }))
    await user.clear(fresh)
    await user.type(fresh, '40')
    await user.click(screen.getByRole('button', { name: /Simpan ambang status/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Aktif minimal 1 detik')
  })

  it('shows the audit log tab to administrators', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(screen.getByRole('button', { name: 'Log Aktivitas' }))
    expect(await screen.findByText('source.create')).toBeInTheDocument()
  })
})
