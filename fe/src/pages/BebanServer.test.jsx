import { describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { fleet } from '../test/fleet'
vi.mock('../context/MonitorContext', () => ({ useMonitor: () => ({ sources: fleet, level: () => 'normal', loading: false }) }))
import BebanServer from './BebanServer'

describe('unified Resources', () => {
  it('includes all eight sources and filters provider and state', () => {
    render(<MemoryRouter><BebanServer /></MemoryRouter>)
    expect(screen.getByText('8 / 8 sumber')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Proxmox home' })[0]).toHaveAttribute('href', '/resources/proxmox-home')
    fireEvent.change(screen.getByLabelText('Penyedia'), { target: { value: 'proxmox' } })
    expect(screen.getByText('3 / 8 sumber')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'berhenti' } })
    expect(screen.getByText('1 / 8 sumber')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'hermes-agent' })).toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'not-found' } })
    expect(screen.getByText('Tidak ada sumber yang cocok dengan filter.')).toBeInTheDocument()
  })
})
