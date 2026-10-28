# README | HOW TO USE

## API V1

### Users | Login/Logout

#### 1. API login

using api URL '/api/v1/tokens' with method "POST"

this is a sample to login:

```js
async function login() {
  try {
    // fetch (send request then get response)
    const res = await fetch('/api/v1/tokens', {
      // using POST method
      method: 'POST',

      // for JSON
      headers: {
        'Content-Type': 'application/json'
      },

      // send data (w/o HTTPS is dangers)
      body: JSON.stringify({
        username: 'example',
        password: 'example',
        // role: 'user'
      }),

      // carrying HttpOnly Cookie (the token)
      credentials: 'include'
    });

    if (!res.ok) throw new Error(`HTTP error code:${req.status}`);
    const data = res.json();
    console.log(data);
    // what you want is data
    // data = {success<bool>, user<obj>, ...}
  } catch (e) {
    console.error(e);
  }
};
```

+ cookie{token} this is a HTTP-only data, anyone CAN NOT access except of the server request
+ user{id, role, username}
+ success\<bool>
+ message\<string>

#### 2. API logout

using api URL '/api/v1/tokens' with method "DELETE"

this function will clear token from cookies

this is a sample to login:

sample

```js
async function logout() {
  try {
    const res = await fetch('/api/v1/tokens', {
      method: 'DELETE',
      credentials: 'include'  // w/ cookies
    });
    if (!res.ok) throw new Error(`HTTP error code:${res.status}`);
    const data = await res.json();
    if (data.success) {
      alert('Logout successful!');
      window.location.href = '/login';
    }
  } catch(e) { console.error(e); }
};
```

+ success\<bool>
+ message\<string>

#### 3. Login Status Testing

It is a testing function for check easily whether auth successful.

this is a sample:

```js
async function ping() {
  try {
    const res = await fetch('/api/v1/ping', {
      method: 'GET',
      credentials: 'include'  // w/ cookies
    });
    const data = await res.json();
    console.log(data);
    // data.pong='pong'
    // case 'authed': message='test done (w/ auth)'
    // case 'unauthed': message='done test (w/o auth)'
  } catch(e) {console.error(e);}
};
```

#### 4. API create User

in building

#### 5. API edit User

in building

### Questions | Data

#### 1. API create Question

these belows MUST in `req.body`

<!-- + filename    {string} (options?) -->
+ title       {string}
+ description {string}
+ cases       {[{input, output}...]}
+ grades      {score, conditions:{t:[T]}}T

this is a sample:

```js
async function createQuestion(title, description, cases, grades) {
  try {
    const data_q = {
      title,
      description,
      cases,
      grades
    };

    const res = await fetch('/api/v1/questions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      credentials: 'include',  // w/ cookies
      body: JSON.stringify(data_q),
    });
    if (!res.ok) throw new Error(`HTTP error code:${res.status}`);
    const data = await res.json();
    // what you want is data
    // data = { id, success }
    console.log(data);

    return data?.id;
  } catch(e) {console.error(e);}
};
```

#### 2. API get Question

this is a sample:

```js
// create
async function getQuestion(id) {
  try {
    // fetch
    const res = await fetch(`/api/v1/questions/${id}`, {
      method: 'GET',
      credentials: 'include'  // w/ cookies
    });
    if (!res.ok) throw new Error(`HTTP error code:${res.status}`);
    const data = await res.json();
    // what you want is data
    // data = { title, description, cases, grades }
    console.log(data);
  } catch(e) {console.error(e);}
};
```

##### 2.1. Question Grading Setting

> [!WARNING]
> THIS FUNCTION IS IN EXPERIMENTAL

```json
T{
  score,
  conditions:[{typeT:TT}]
}
```

score 分數

conditions:

| Conditions | Accept type | Descriptions |
| :-- | :-- | :-- |
| or | [\<T>] | pick ONE the Maximum score |
| and | [\<T>] | SUM all score, will NOT over .score |
| not | \<T> | condition MUST NOT match |
| | | |
| ai_judge | \<string> | determine by AI |
| regex | \<string> | using Regex |
| test_passed | \<number> | require passed numbers of cases, =0 meaning all |

#### 3. API edit Question

in building

### Submissions | Submitted by users

#### 1. API create Submissions

this is a sample:

```js
async function submitCode(code, question_id, language) {
  const res = await fetch('/api/v1/submissions', {
    method: "POST",
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      question_id,
      language,
      code,
    }),
    credentials: 'include'
  });
  const data = await res.json();
  if (data.success) {
    alert(JSON.stringify(data, null, 2));
    console.log(data);
  } else alert('failure');
};
```

response

{ id, success: true }
Header('Location', `/api/v1/submissions/${id}`)

#### 2. API get Submissions

this is a sample:

```js
async function getSubmission(id) {
  
  const res = await fetch(`/api/v1/submissions/${id}`, {
    method: "GET",
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include'
  });
  const data = await res.json();
  if (data.success) {
    alert(JSON.stringify(data, null, 2));
    console.log(data);
  } else alert('failure');
}
```

response: {success, data: {code, create_at, language, question_id, user_id}}

### 3. API edit Submissions

in building
