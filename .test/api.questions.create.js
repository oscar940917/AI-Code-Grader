(async ()=>{
  const res = await fetch('/api/v1/questions', {
    method: "POST",
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({"title": "Write a \"N10\" code","description": "Write a C++ function \`void n10(int n)\` that prints numbers from 1 to n using for, while, do..while loops separately.\nUse a space between each number in a loop.\nUse line break between each loop's output.","grades": {"score": 100,"conditions": {"and": [{"score": 30,"conditions": {"ai_judge": "Using for loop"}},{"score": 30,"conditions": {"ai_judge": "Using while loop"}},{"score": 30,"conditions": {"ai_judge": "Using do..while loop"}},{"score": 10,"conditions": {"test_passed": 0}}]}},"cases": [{"input": "10","output": "1 2 3 4 5 6 7 8 9 10\n1 2 3 4 5 6 7 8 9 10\n1 2 3 4 5 6 7 8 9 10"},{"input": "1","output": "1\n1\n1"},{"input": "3","output": "1 2 3\n1 2 3\n1 2 3"}]}),
    credentials: 'include'
  });
  const data = await res.json();
  if (data.success) {
    alert(JSON.stringify(data, null, 2));
    console.log(data);
  } else alert('failure');
})();