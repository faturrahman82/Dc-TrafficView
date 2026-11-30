import { useLayoutEffect } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { LayoutGrid, Gauge, Settings, LogOut, ChevronRight, Activity, Boxes, CircleAlert, List, FileBarChart } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useMonitor } from '../context/MonitorContext'

const MENU = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutGrid },
  { to: '/resources', label: 'Resources', icon: Gauge },
  { to: '/alerts', label: 'Alerts', icon: CircleAlert },
  { to: '/events', label: 'Events', icon: List },
  { to: '/reports', label: 'Reports', icon: FileBarChart },
  { to: '/rack', label: 'Rack & Keamanan', icon: Boxes },
  { to: '/konfigurasi', label: 'Konfigurasi', icon: Settings },
]

export function Logo() {
  return (
    <div className="logo">
      <div className="logo-mark"><Activity size={23} /></div>
      <div><div className="logo-name">DC-TrafficView</div><div className="logo-sub">INFRASTRUCTURE MONITOR</div></div>
    </div>
  )
}

const initials = (name = '') => name.split(' ').filter(Boolean).slice(0, 2).map((word) => word[0]).join('').toUpperCase() || 'U'

function Sidebar() {
  const { user, logout } = useAuth()
  const { alerts = [] } = useMonitor()
  return (
    <aside className="sidebar">
      <Logo />
      <div className="sidebar-section">OBSERVABILITY</div>
      <nav>
        {MENU.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} aria-label={label} title={label} className={({ isActive }) => 'nav ' + (isActive ? 'active' : '')}>
            <Icon size={18} strokeWidth={1.8} /><span>{label}</span>{to === '/alerts' && alerts.length > 0 && <small className="nav-count">{alerts.length}</small>}<ChevronRight size={15} className="chev" />
          </NavLink>
        ))}
      </nav>
      <div className="profile">
        <div className="avatar">{initials(user?.name)}</div>
        <div className="profile-text"><strong title={user?.name}>{user?.name}</strong><span>{user?.role}</span></div>
        <button className="icon-btn" onClick={() => logout()} title="Keluar" aria-label="Keluar"><LogOut size={18} /></button>
      </div>
    </aside>
  )
}

function Topbar() {
  const { sources, socketConnected } = useMonitor()
  const location = useLocation()
  const online = sources.filter((source) => source.status === 'terbaru').length
  const currentPage = MENU.find((item) => item.to === location.pathname || location.pathname.startsWith(item.to + '/'))
  return (
    <header className="topbar">
      <div className="topbar-title"><span className="topbar-kicker">INFRASTRUCTURE</span><strong>{currentPage?.label || 'Dashboard'}</strong></div>
      <div className="top-right">
        <span className={'connection-chip ' + (socketConnected ? 'connected' : 'disconnected')}><i />{socketConnected ? 'Live connection' : 'Reconnecting'}</span>
        <span className="node-count"><b>{online}</b> / {sources.length} sumber aktif</span>
      </div>
    </header>
  )
}

function Banner() {
  const { error, sources } = useMonitor()
  const down = sources.filter((source) => ['terputus', 'offline'].includes(source.status))
  if (error) return <div className="banner banner-red" role="alert"><strong>Koneksi backend bermasalah.</strong> {error}</div>
  if (down.length) return <div className="banner banner-amber"><strong>{down.map((item) => item.name).join(', ')} perlu diperiksa.</strong> Nilai terakhir tetap ditampilkan.</div>
  return null
}

export default function Layout() {
  const location = useLocation()
  // Pindah halaman selalu mulai dari atas; pergantian tab (?tab=) tidak ikut menggulung ulang.
  useLayoutEffect(() => { window.scrollTo(0, 0) }, [location.pathname])
  return (
    <div className="shell">
      <Sidebar />
      <div className="main">
        <Topbar />
        <Banner />
        <main className="content" key={location.pathname}><Outlet /></main>
        <footer className="app-footer">DC-TrafficView <span>·</span> Interval mengikuti collector dan penyedia API</footer>
      </div>
    </div>
  )
}
