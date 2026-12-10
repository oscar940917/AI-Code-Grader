(async (question_uuid) => {
  const res = await fetch('/api/v1/jobs', {
    method: "POST",
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: "GRADE_CODES",
      question_uuid
    }),
    credentials: 'include'
  });
  const data = await res.json();
  alert(JSON.stringify(data, null, 2));
  console.log(data);
})('00000000-0000-4000-8000-000000000000'); // @UUID