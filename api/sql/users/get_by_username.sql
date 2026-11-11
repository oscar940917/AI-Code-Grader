SELECT
  u.id AS user_id,
  u.username,
  u.password_hash,
  u.email,
  u.created_at,
  r.id AS role_id,
  r.name AS role
FROM users u
LEFT JOIN roles r ON u.role_id = r.id
WHERE u.username = ?;
