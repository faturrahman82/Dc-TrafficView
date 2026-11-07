export async function pruneOldSamples(pool) {
  const [result] = await pool.query('DELETE FROM metric_samples WHERE sampled_at < UTC_TIMESTAMP(3) - INTERVAL 30 DAY')
  const [security] = await pool.query('DELETE FROM security_snapshots WHERE checked_at < UTC_TIMESTAMP(3) - INTERVAL 30 DAY')
  const [events] = await pool.query('DELETE FROM alert_events WHERE occurred_at < UTC_TIMESTAMP(3) - INTERVAL 30 DAY')
  return result.affectedRows + security.affectedRows + events.affectedRows
}
