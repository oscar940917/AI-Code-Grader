(async () => {
  const res = await fetch('/api/v1/jobs', {
    method: "POST",
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: "GRADE_CODES",
      question_id: 0
    }),
    credentials: 'include'
  });
  const data = await res.json();
  alert(JSON.stringify(data, null, 2));
  console.log(data);
})();