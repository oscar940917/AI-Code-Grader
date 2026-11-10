SELECT
  u.id AS user_id,
  u.username,
  u.email,
  u.created_at,
  r.id AS role_id,
  r.name AS role
FROM users u
LEFT JOIN roles r ON u.role_id = r.id
WHERE u.username = ? AND u.password_hash = ?;
