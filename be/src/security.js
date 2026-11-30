const MAX_FUTURE_MS = 2 * 60 * 1000
const allowedKeys = new Set(['firewall', 'remoteAccess', 'endpointProtection', 'securityUpdates', 'sshRootLogin', 'sshPasswordAuth'])
const allowedStates = new Set(['active', 'inactive', 'restricted', 'passwordEnabled', 'available', 'none', 'unknown'])

export function normalizeSecuritySnapshot(input, now = Date.now()) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Snapshot keamanan harus berupa objek.')
  const checkedAtMs = Date.parse(input.checkedAt)
  if (!Number.isFinite(checkedAtMs) || checkedAtMs > now + MAX_FUTURE_MS) throw new Error('checkedAt harus berupa waktu ISO yang valid.')
  if (!Array.isArray(input.checks) || input.checks.length > allowedKeys.size) throw new Error('checks harus berupa daftar pemeriksaan yang valid.')

  const seen = new Set()
  const checks = input.checks.map((check) => {
    if (!check || typeof check !== 'object' || Array.isArray(check) || !allowedKeys.has(check.key) || !allowedStates.has(check.state)) {
      throw new Error('Kunci atau status pemeriksaan keamanan tidak valid.')
    }
    if (seen.has(check.key)) throw new Error('Kunci pemeriksaan keamanan tidak boleh berulang.')
    seen.add(check.key)
    const detail = check.detail == null ? '' : check.detail
    if (typeof detail !== 'string' || detail.length > 240) throw new Error('Detail pemeriksaan keamanan maksimal 240 karakter.')
    return { key: check.key, state: check.state, detail: detail.trim() }
  })

  return { checkedAt: new Date(checkedAtMs), checks }
}
