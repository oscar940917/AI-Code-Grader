INSERT INTO jobs (uuid, type, handler_id)
SELECT ?, jt.id, ?
FROM job_types jt
WHERE jt.name = ?;
