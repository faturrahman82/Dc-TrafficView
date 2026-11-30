import { randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'

export const EXTERNAL_SOURCES = [
  { id: 'proxmox-home', name: 'Proxmox home', provider: 'proxmox', deviceType: 'host', parentId: null },
  { id: 'proxmox-lxc-101', name: 'ubuntu-server', provider: 'proxmox', deviceType: 'container', parentId: 'proxmox-home' },
  { id: 'proxmox-lxc-103', name: 'hermes-agent', provider: 'proxmox', deviceType: 'container', parentId: 'proxmox-home' },
  { id: 'hmps-vps', name: 'VPS HMPS', provider: 'hmon', deviceType: 'vps', parentId: null },
]

export async function registerSource(pool, source) {
  await pool.execute(`INSERT INTO monitored_sources (source_id, display_name, source_kind, provider, device_type, parent_source_id, disk_mount)
    VALUES (?, ?, 'linux', ?, ?, ?, '/') ON DUPLICATE KEY UPDATE provider = VALUES(provider), device_type = VALUES(device_type), parent_source_id = VALUES(parent_source_id)`,
    [source.id, source.name, source.provider, source.deviceType, source.parentId])
}

export const SOURCE_ID_PATTERN = /^[a-z0-9-]{3,64}$/

export async function createAgentSource(pool, { sourceId, displayName, diskMount = '/', kind = 'linux', actorUserId = null }) {
  if (!SOURCE_ID_PATTERN.test(sourceId)) throw Object.assign(new Error('ID sumber harus 3-64 karakter huruf kecil, angka, atau tanda hubung.'), { code: 'VALIDATION' })
  if (!displayName || displayName.length > 120) throw Object.assign(new Error('Nama sumber wajib diisi (maksimal 120 karakter).'), { code: 'VALIDATION' })
  if (!['linux', 'windows'].includes(kind) || !diskMount || diskMount.length > 255) throw Object.assign(new Error('Jenis sumber atau titik disk tidak valid.'), { code: 'VALIDATION' })
  const token = `${sourceId}.${randomBytes(24).toString('base64url')}`
  const hash = await bcrypt.hash(token.slice(sourceId.length + 1), 10)
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    await connection.execute(
      `INSERT INTO monitored_sources (source_id, display_name, source_kind, provider, device_type, disk_mount) VALUES (?, ?, ?, 'collector', 'host', ?)`,
      [sourceId, displayName, kind, diskMount],
    )
    await connection.execute('INSERT INTO agent_sources (source_id, token_hash, created_by) VALUES (?, ?, ?)', [sourceId, hash, actorUserId])
    await connection.commit()
  } catch (error) {
    await connection.rollback().catch(() => {})
    if (error.code === 'ER_DUP_ENTRY') throw Object.assign(new Error('ID sumber sudah dipakai.'), { code: 'DUPLICATE' })
    throw error
  } finally { connection.release() }
  return { sourceId, displayName, diskMount, kind, token }
}

export async function findDynamicAgentSource(pool, token) {
  if (typeof token !== 'string') return null
  const dot = token.indexOf('.')
  if (dot < 3) return null
  const sourceId = token.slice(0, dot)
  if (!SOURCE_ID_PATTERN.test(sourceId)) return null
  const [rows] = await pool.execute('SELECT token_hash FROM agent_sources WHERE source_id = ?', [sourceId])
  if (!rows.length) return null
  return (await bcrypt.compare(token.slice(dot + 1), rows[0].token_hash)) ? sourceId : null
}

export async function registerExternalSources(pool) {
  for (const source of EXTERNAL_SOURCES) await registerSource(pool, source)
}
