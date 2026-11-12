SELECT
  j.id,
  j.uuid,
  j.handler_id,
  j.created_at,
  jt.name as type,
  jst.name as status
FROM jobs j
LEFT JOIN job_types jt ON j.type = jt.id
LEFT JOIN job_statuses jst ON j.status = jst.id
WHERE uuid = ?;
