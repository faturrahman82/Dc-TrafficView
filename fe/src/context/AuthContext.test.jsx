import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const { apiMock } = vi.hoisted(() => ({ apiMock: vi.fn() }))
vi.mock('../lib/api', () => ({ api: apiMock, jsonBody: (value) => JSON.stringify(value) }))

import { AuthProvider, useAuth } from './AuthContext'
import Login from '../pages/Login'

function AuthProbe() {
  const { user } = useAuth()
  return <output>{user?.username || 'signed-out'}</output>
}

describe('dashboard login', () => {
  beforeEach(() => {
    apiMock.mockReset()
    apiMock.mockImplementation(async (path) => {
      if (path === '/api/auth/me') throw Object.assign(new Error('not logged in'), { status: 401 })
      if (path === '/api/users') return { users: [] }
      throw new Error('unexpected API request: ' + path)
    })
  })

  it('establishes the server session and navigable authenticated state after login', async () => {
    const account = { id: 1, username: 'admin', name: 'Administrator', role: 'Administrator', status: 'Aktif' }
    apiMock.mockImplementation(async (path) => {
      if (path === '/api/auth/me') throw Object.assign(new Error('not logged in'), { status: 401 })
      if (path === '/api/auth/login') return { user: account }
      if (path === '/api/users') return { users: [account] }
      throw new Error('unexpected API request: ' + path)
    })
    render(<MemoryRouter><AuthProvider><Login /><AuthProbe /></AuthProvider></MemoryRouter>)
    fireEvent.change(await screen.findByPlaceholderText('Masukkan nama pengguna'), { target: { value: 'admin' } })
    fireEvent.change(screen.getByPlaceholderText('Masukkan kata sandi'), { target: { value: 'long-test-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Masuk', exact: true }))
    await waitFor(() => expect(screen.getByText('admin')).toBeInTheDocument())
    expect(apiMock).toHaveBeenCalledWith('/api/auth/login', expect.objectContaining({ method: 'POST' }))
  })

  it('shows a rejected login message and clears the password field', async () => {
    apiMock.mockImplementation(async (path) => {
      if (path === '/api/auth/me') throw Object.assign(new Error('not logged in'), { status: 401 })
      if (path === '/api/auth/login') throw Object.assign(new Error('Nama pengguna atau kata sandi salah.'), { status: 401 })
      if (path === '/api/users') return { users: [] }
      throw new Error('unexpected API request: ' + path)
    })
    render(<MemoryRouter><AuthProvider><Login /></AuthProvider></MemoryRouter>)
    fireEvent.change(await screen.findByPlaceholderText('Masukkan nama pengguna'), { target: { value: 'admin' } })
    const password = screen.getByPlaceholderText('Masukkan kata sandi')
    fireEvent.change(password, { target: { value: 'wrong-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Masuk', exact: true }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Nama pengguna atau kata sandi salah.')
    expect(screen.getByPlaceholderText('Masukkan kata sandi')).toHaveValue('')
  })
})
