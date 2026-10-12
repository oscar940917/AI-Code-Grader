# README

## how to use

### Login/Logout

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
    const res = await fetch('/api/users/logout/', {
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
