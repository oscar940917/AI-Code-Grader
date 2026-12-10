(async (uuid) => {
  const res = await fetch(`/api/v1/submissions/${uuid}`, {
    method: "GET",
    headers: { 'Content-Type': 'application/json' },
    // body: JSON.stringify({
    //   question_uuid: '...',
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
})('00000000-0000-4000-8000-000000000000'); // @UUID