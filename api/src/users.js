import jwt from 'jsonwebtoken';
import bcrypt from 'bcrypt';
// #TODO SQL import lib
const DB_users = [
  {
    username: "",
    password_hash: "",
    role: "",
  }
];

// #TODO Redis to block "logout-token"
// temporarily
const TOKEN_BLACKLIST = [];

import CONFIG from '../config.js';

const TOKEN_LIFE_TIME = '1h';
const TOKEN_UPDATE_THRESHOLD = '10m';

class User {
  #password_hash;
  constructor() {};
};

async function login(username, password) {
  // const hash = await bcrypt.hash((password + process.env.PASSWORD_PEPPER), 10);
  const psw_pepper = password + process.env.PASSWORD_PEPPER;

  const pwd_hash = await (async () => {
    DB_users.forEach(item => {
      if (item.username == username) return item.password_hash;
    });
    throw "unknown user";
  })();

  const is = await bcrypt.compare(psw_pepper, pwd_hash);
  // return user
};

async function auth() {};

async function create() {};

async function token_update() {};

// node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

export default {
  // functions
  login,
  auth,
  token_update,
};