import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { MonitorProvider } from './context/MonitorContext'
import Layout from './components/Layout'

const ResourceDetail = lazy(() => import('./pages/ResourceDetail'))
const Login = lazy(() => import('./pages/Login'))
const Ringkasan = lazy(() => import('./pages/Ringkasan'))
const BebanServer = lazy(() => import('./pages/BebanServer'))
const Konfigurasi = lazy(() => import('./pages/Konfigurasi'))
const RackDashboard = lazy(() => import('./pages/RackDashboard'))
const Alerts = lazy(() => import('./pages/Alerts'))
const Events = lazy(() => import('./pages/Events'))
const Reports = lazy(() => import('./pages/Reports'))

function Guarded() {
  const { user, loading } = useAuth()
  if (loading) return <div className="auth-loading" role="status">Memeriksa sesi masuk…</div>
  if (!user) return <Navigate to="/login" replace />
  return (
    <MonitorProvider>
      <Layout />
    </MonitorProvider>
  )
}

function Routing() {
  const { user, loading } = useAuth()
  if (loading) return <div className="auth-loading" role="status">Menghubungkan dashboard…</div>
  return <Suspense fallback={<div className="auth-loading" role="status">Memuat halaman…</div>}>
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/dashboard" replace /> : <Login />} />
      <Route element={<Guarded />}>
        <Route path="/dashboard" element={<Ringkasan />} />
        <Route path="/ringkasan" element={<Navigate to="/dashboard" replace />} />
        <Route path="/grafik-metrik" element={<Navigate to="/resources/windows-laptop?tab=history" replace />} />
        <Route path="/grafik-traffic" element={<Navigate to="/resources/windows-laptop?tab=history" replace />} />
        <Route path="/resources" element={<BebanServer />} />
        <Route path="/resources/:id" element={<ResourceDetail />} />
        <Route path="/beban-server" element={<Navigate to="/resources" replace />} />
        <Route path="/alerts" element={<Alerts />} />
        <Route path="/events" element={<Events />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/proxmox" element={<Navigate to="/resources/proxmox-home" replace />} />
        <Route path="/vps-teman" element={<Navigate to="/resources/hmps-vps" replace />} />
        <Route path="/riwayat" element={<Navigate to="/resources/windows-laptop?tab=history" replace />} />
        <Route path="/detail-sumber" element={<Navigate to="/resources" replace />} />
        <Route path="/rack" element={<RackDashboard />} />
        <Route path="/konfigurasi" element={<Konfigurasi />} />
      </Route>
      <Route path="*" element={<Navigate to={user ? '/dashboard' : '/login'} replace />} />
    </Routes>
  </Suspense>
}

export default function App() {
  return (
    <AuthProvider>
      <Routing />
    </AuthProvider>
  )
}
