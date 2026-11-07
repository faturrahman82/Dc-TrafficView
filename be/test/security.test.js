import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeSecuritySnapshot } from '../src/security.js'

test('normalizes real security checks while preserving unknown states', () => {
  const checkedAt = new Date('2026-11-03T12:00:00.000Z')
  const result = normalizeSecuritySnapshot({
    checkedAt: checkedAt.toISOString(),
    checks: [
      { key: 'firewall', state: 'active', detail: 'UFW active' },
      { key: 'endpointProtection', state: 'unknown', detail: 'Tidak tersedia pada OS ini' },
    ],
  }, checkedAt.getTime())

  assert.equal(result.checkedAt.toISOString(), checkedAt.toISOString())
  assert.deepEqual(result.checks[1], { key: 'endpointProtection', state: 'unknown', detail: 'Tidak tersedia pada OS ini' })
})

test('rejects duplicate, fabricated status, and malformed security checks', () => {
  const checkedAt = '2026-11-03T12:00:00.000Z'
  assert.throws(() => normalizeSecuritySnapshot({ checkedAt, checks: [
    { key: 'firewall', state: 'active' }, { key: 'firewall', state: 'inactive' },
  ] }, Date.parse(checkedAt)), /tidak boleh berulang/)
  assert.throws(() => normalizeSecuritySnapshot({ checkedAt, checks: [{ key: 'firewall', state: 'secure' }] }, Date.parse(checkedAt)), /tidak valid/)
  assert.throws(() => normalizeSecuritySnapshot({ checkedAt: 'bad', checks: [] }), /waktu ISO/)
})
