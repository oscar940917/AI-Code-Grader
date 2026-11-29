(async () => {
  const res = await fetch('/api/v1/ping', {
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
  alert(JSON.stringify(data, null, 2));
  console.log(data);
})();