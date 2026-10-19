# README

## how to use

### Users | Login/Logout

#### 1. API login request

this function will sent a login request(payload is need)

sample

```js
fetch('/api/users/login', {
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
})
.then(res => res.json())
.then(data => console.log(data)); // what you want is data
.catch((e)=>{});
```

#### 2. API login response

+ cookie{token} this is a HTTP-only data, anyone CAN NOT access except of the server request
+ user{id, role, username}
+ success\<bool>

sample

```js
async function login() {
  try {
    const res = await fetch('/api/users/login', {...});
    if (!res.ok) throw new Error(`HTTP error code:${req.status}`);
    const data = await res.json();
    // what you want is data
    console.log(data);
    // data {user{id, role, username}}
  } catch(e) { console.error(e); };
};
```

#### 3. API logout

this function will clear token from cookies

+ response{success\<bool>, message\<string>}

sample

```js
async function logout() {
  try {
    const res = await fetch('/api/users/logout', {
      method: 'POST',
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

/*
(async () => {
  const res = await fetch('/api/users/logout', {method: 'POST'});
  const data = res.json();
  console.log(data);  // {message: "logout successful", success: true}
})();
*/
```

#### 4. Login Status Testing

It is a testing function for check easily whether auth successful.

sample

```js
async function ping() {
  try {
    const res = await fetch('/api/ping', {
      method: 'GET',
      credentials: 'include'  // w/ cookies
    });
    const data = await res.json();
    console.log(data);
    // data.pong='pong'
    // case 'authed': message='test done'
    // case 'unauthed': message='done test (w/o auth)'
  } catch(e) {console.error(e);}
};
```

### Questions | Data

#### 1. API get Question

sample

```js
// data {question}
async function getQuestion(id) {
  try {
    const res = await fetch(`/api/q/${id}`, {method: 'GET'});
    const data = await res.json();
    // what you want is data
    console.log(data);

    return data.question;
  } catch(e) {console.error(e);}
};
```

#### 2. API create Question

these belows should be in `req.body`

+ filename    {string} (options?)
+ tittle      {string}
+ description {string}
+ cases       {[{input, output}...]}

response

+ changes     {number}
+ id          {number|undefined}  // return undefined when a conflict occurs

sample

```js
// create
async function createQuestion(tittle, description, cases, filename = null) {
  try {
    const data_q = {
      tittle,
      description,
      cases,
      filename
    };
    const res = await fetch('/api/q/create', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(data_q),
    });
    // what you want is data
    const data = res.json();
    console.log(data);
  } catch(e) {console.error(e);}
};

// call
await createQuestion(
  "Example Question1",
  "write a code for...",
  [{input: "", output: "hello"}]
);
```
