import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { api, jsonBody } from '../lib/api'

const AuthCtx = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    api('/api/auth/me')
      .then(async ({ user: current }) => {
        if (!active) return
        setUser(current)
        const { users: list } = await api('/api/users')
        if (active) setUsers(list)
      })
      .catch((e) => { if (active && e.status !== 401) setError(e.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  async function login(username, password) {
    try {
      const { user: current } = await api('/api/auth/login', { method: 'POST', body: jsonBody({ username, password }) })
      setUser(current)
      setError('')
      try {
        const { users: list } = await api('/api/users')
        setUsers(list)
      } catch (e) {
        setUsers([])
        setError(e.message)
      }
      return { ok: true }
    } catch (e) { return { ok: false, message: e.message } }
  }

  async function logout() {
    try { await api('/api/auth/logout', { method: 'POST' }) } catch (e) {
      setError(e.message)
    } finally {
      setUser(null)
      setUsers([])
    }
  }

  async function saveUser(data) {
    const editing = Boolean(data.id)
    const payload = { ...data }
    delete payload.id
    delete payload.primary
    try {
      const path = editing ? '/api/users/' + data.id : '/api/users'
      const result = await api(path, { method: editing ? 'PUT' : 'POST', body: jsonBody(payload) })
      const next = result.user
      setUsers((list) => editing ? list.map((u) => u.id === next.id ? next : u) : [...list, next])
      if (user?.id === next.id) setUser(next)
      return { ok: true }
    } catch (e) { return { ok: false, message: e.message } }
  }

  async function deleteUser(id) {
    try {
      await api('/api/users/' + id, { method: 'DELETE' })
      setUsers((list) => list.filter((u) => u.id !== id))
      return { ok: true }
    } catch (e) { return { ok: false, message: e.message } }
  }

  const value = useMemo(() => ({
    user, users, loading, error, login, logout, saveUser, deleteUser,
    canEdit: user?.role === 'Administrator',
  }), [user, users, loading, error])
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>
}

export const useAuth = () => useContext(AuthCtx)
