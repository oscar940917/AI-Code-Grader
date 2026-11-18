(async (uuid) => {
  const res = await fetch(`/api/v1/jobs/${uuid}`, {
    method: "GET",
    headers: { 'Content-Type': 'application/json' },
    // body: JSON.stringify({
    //   type: "COMPILE_CODE",
    //   question_id: 0
    // }),
    credentials: 'include'
  });
  const data = await res.json();
  alert(JSON.stringify(data, null, 2));
  console.log(data);
})('uuid'); // @UUID