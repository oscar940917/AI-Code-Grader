UPDATE jobs j
JOIN job_statuses s ON s.name = ?
SET j.status = s.id
WHERE j.uuid = ?;
