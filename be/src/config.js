import 'dotenv/config'

const proxmoxNames = ['PVE_API_BASE_URL', 'PVE_TOKEN_ID', 'PVE_TOKEN_SECRET']
const configuredProxmoxValues = proxmoxNames.map((name) => process.env[name]?.trim() || '')
const hasProxmoxConfig = configuredProxmoxValues.some(Boolean)
if (hasProxmoxConfig && configuredProxmoxValues.some((value) => !value)) {
  throw new Error('Isi PVE_API_BASE_URL, PVE_TOKEN_ID, dan PVE_TOKEN_SECRET bersama-sama untuk mengaktifkan Proxmox.')
}
const proxmox = hasProxmoxConfig ? {
  baseUrl: configuredProxmoxValues[0],
  tokenId: configuredProxmoxValues[1],
  tokenSecret: configuredProxmoxValues[2],
  nodeName: process.env.PVE_NODE_NAME?.trim() || 'home',
} : null

const required = (name) => {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`Variabel ${name} belum diatur. Salin .env.example menjadi .env dan isi nilainya.`)
  return value
}

export const config = {
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '0.0.0.0',
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'dctrafficview',
  },
  sessionSecret: required('SESSION_SECRET'),
  admin: {
    username: required('ADMIN_USERNAME'),
    password: required('ADMIN_PASSWORD'),
    name: process.env.ADMIN_NAME || 'Administrator',
    email: process.env.ADMIN_EMAIL || '',
  },
  agentTokens: {
    'windows-laptop': required('AGENT_TOKEN_WINDOWS'),
    'debian-vm': required('AGENT_TOKEN_DEBIAN'),
    'ubuntu-web': required('AGENT_TOKEN_UBUNTU_WEB'),
    'ubuntu-db': required('AGENT_TOKEN_UBUNTU_DB'),
  },
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  proxmox,
  hmon: process.env.HMON_API_KEY?.trim() ? { baseUrl: process.env.HMON_API_BASE_URL?.trim() || 'https://himatif-encoder.com/api/monitor/v1', apiKey: process.env.HMON_API_KEY.trim() } : null,
}

if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) {
  throw new Error('PORT harus berupa angka antara 1 sampai 65535.')
}
if (!/^[A-Za-z0-9_]+$/.test(config.db.database)) throw new Error('DB_NAME hanya boleh berisi huruf, angka, dan garis bawah.')
if (config.sessionSecret.length < 32 || /replace|change-me/i.test(config.sessionSecret)) throw new Error('SESSION_SECRET harus berupa rahasia acak minimal 32 karakter.')
if (config.admin.password.length < 12 || /replace|change-me/i.test(config.admin.password)) throw new Error('ADMIN_PASSWORD harus berupa kata sandi privat minimal 12 karakter.')
for (const [source, token] of Object.entries(config.agentTokens)) {
  if (token.length < 24 || token.toLowerCase().includes('change-me')) {
    throw new Error(`Token agen ${source} harus diganti dengan nilai acak minimal 24 karakter.`)
  }
}
