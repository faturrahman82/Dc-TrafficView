import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const state = vi.hoisted(() => ({
  sources: [
    { id: 'windows-laptop', name: 'Laptop Windows', status: 'terbaru', osName: 'Windows 11', hostname: 'MAUL-PC', diskMount: 'C:\\' },
    { id: 'debian-vm', name: 'VM Debian', status: 'terputus', osName: 'Debian GNU/Linux', osVersion: '13', hostname: 'debian-old', diskMount: '/' },
    { id: 'ubuntu-web', name: 'Ubuntu Server Web', status: 'terbaru', osName: 'Ubuntu 22.04.5 LTS', hostname: 'server-web', diskMount: '/' },
    { id: 'ubuntu-db', name: 'Ubuntu Server Database', status: 'terbaru', osName: 'Ubuntu 22.04.5 LTS', hostname: 'server-db-baru', diskMount: '/' },
  ],
  racks: [
    { sourceId: 'windows-laptop', sourceName: 'Laptop Windows', rackName: 'Rack Laptop', location: 'Lab', security: { checkedAt: new Date().toISOString(), checks: [{ key: 'firewall', state: 'active', detail: 'Windows Firewall semua profil' }] } },
    { sourceId: 'debian-vm', sourceName: 'VM Debian', rackName: 'Rack Debian', location: '', security: null },
    { sourceId: 'ubuntu-web', sourceName: 'Ubuntu Server Web', rackName: 'Rack Ubuntu Web', location: 'Virtual Lab', security: { checkedAt: new Date().toISOString(), checks: [{ key: 'sshPasswordAuth', state: 'passwordEnabled', detail: 'PasswordAuthentication: yes' }] } },
    { sourceId: 'ubuntu-db', sourceName: 'Ubuntu Server Database', rackName: 'Rack Ubuntu DB', location: '', security: null },
  ],
  loading: false,
  error: '',
  updateRack: vi.fn(),
}))

vi.mock('../context/MonitorContext', () => ({ useMonitor: () => state }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { role: 'Administrator' } }) }))

import RackDashboard from './RackDashboard'

describe('logical rack dashboard', () => {
  it('shows one logical rack per registered source, operating systems, and reported security checks', () => {
    render(<RackDashboard />)
    expect(screen.getByText('4 rack logis')).toBeInTheDocument()
    expect(screen.getAllByText('Ubuntu 22.04.5 LTS')).toHaveLength(2)
    expect(screen.getByText('Windows 11')).toBeInTheDocument()
    expect(screen.getByText('Password aktif')).toHaveClass('attention')
    expect(screen.getAllByText('Belum ada snapshot')).toHaveLength(2)
    expect(screen.getByText(/bukan denah fisik/)).toBeInTheDocument()
  })

  it('lets an administrator update logical rack label and location', async () => {
    const user = userEvent.setup()
    state.updateRack.mockResolvedValue({ sourceId: 'ubuntu-web', rackName: 'Rack Web A', location: 'Virtual Lab' })
    render(<RackDashboard />)
    const securityRegion = screen.getByRole('region', { name: 'Pemeriksaan keamanan Ubuntu Server Web' })
    const card = securityRegion.closest('.rack-card')
    await user.click(within(card).getByRole('button', { name: /Atur label dan lokasi/ }))
    await user.clear(within(card).getByLabelText('Nama rack'))
    await user.type(within(card).getByLabelText('Nama rack'), 'Rack Web A')
    await user.click(within(card).getByRole('button', { name: 'Simpan' }))
    expect(state.updateRack).toHaveBeenCalledWith('ubuntu-web', { rackName: 'Rack Web A', location: 'Virtual Lab' })
  })
})
