import { describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fleet } from '../test/fleet'
vi.mock('../context/MonitorContext', () => ({ useMonitor: () => ({ sources: fleet }) }))
vi.mock('../lib/api', () => ({ api: async () => ({ source: { ...fleet[4], details: { node: { temperature: { readings: [{ sensor: 'CPU', celsius: 70 }] } } } } }) }))
vi.mock('../lib/useHistory', () => ({ useHistory: () => ({ history: { 'proxmox-home': [{ t: Date.now(), cpu: 12, ram: 45, disk: 30, temperatureC: 70 }] }, error: '', loading: false }) }))
vi.mock('../components/monitoring', () => ({ ComparisonChart: () => <div>Graph</div>, RangePicker: () => null }))
import ResourceDetail from './ResourceDetail'
describe('unified source detail', () => {
  it('shows Proxmox temperature, stored history and provider detail within Resources', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/resources/proxmox-home']}><Routes><Route path="/resources/:id" element={<ResourceDetail />} /></Routes></MemoryRouter></QueryClientProvider>)
    expect(await screen.findByText('70,0 °C')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Grafik & Riwayat' }))
    expect(screen.getByText('Graph')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Suhu CPU' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Detail Teknis' }))
    expect(screen.getByText('node')).toBeInTheDocument()
  })
})
