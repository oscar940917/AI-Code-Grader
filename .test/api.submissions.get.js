(async () => {
  const res = await fetch('/api/v1/submissions/0', {
    method: "GET",
    headers: { 'Content-Type': 'application/json' },
    // body: JSON.stringify({
    //   question_id: 0,
    //   language: 'c/c++',
    //   code: `"the codes"`,
    // }),
    credentials: 'include'
  });
  const data = await res.json();
  if (data.success) {
    alert(JSON.stringify(data, null, 2));
    console.log(data);
  } else alert('failure');
})();