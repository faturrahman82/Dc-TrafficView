export async function recordAudit(pool, actor, action, target = '', detail = null) {
  try {
    await pool.execute(
      'INSERT INTO audit_log (actor_user_id, actor_username, action, target, detail) VALUES (?, ?, ?, ?, ?)',
      [actor?.id ?? null, String(actor?.username || 'sistem').slice(0, 80), String(action).slice(0, 60), String(target).slice(0, 120), detail == null ? null : JSON.stringify(detail)],
    )
  } catch (error) {
    console.error('Audit log gagal disimpan:', error.message)
  }
}

export async function listAudit(pool, limit = 100) {
  const [rows] = await pool.execute(
    'SELECT id, actor_user_id, actor_username, action, target, detail, created_at FROM audit_log ORDER BY created_at DESC, id DESC LIMIT ?',
    [String(limit)],
  )
  return rows.map((row) => ({
    id: Number(row.id),
    actorUserId: row.actor_user_id == null ? null : Number(row.actor_user_id),
    actor: row.actor_username,
    action: row.action,
    target: row.target,
    detail: typeof row.detail === 'string' ? JSON.parse(row.detail) : row.detail ?? null,
    createdAt: new Date(`${String(row.created_at).replace(' ', 'T')}Z`).toISOString(),
  }))
}
