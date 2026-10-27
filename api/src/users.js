import bcrypt from 'bcrypt';
// #TODO SQL import lib
const DB_users = [
  {
    id: 1,
    username: "admin",
    password_hash: "$2b$10$EDiGwAK8Y80r3fT3ooSQvuclFs1AYc/B7Cq6XTOdYkiVM4eDx1aLe",
    email: 'no@cmmm.com',
    role: "Admin",
  },
  {
    id: 2,
    username: "user",
    password_hash: "$2b$10$EDiGwAK8Y80r3fT3ooSQvuclFs1AYc/B7Cq6XTOdYkiVM4eDx1aLe",
    email: 'no@cmmm.com',
    role: "User",
  }
];

// #TODO add TIME_STAMP "create_at"

// get raw pwd_hash
// node -e "import bcrypt from 'bcrypt';console.log(await bcrypt.hash("admin"+PEPPER, 10))"

import CONFIG from '../config.js';
import { UserError, ErrorsCodes } from './errors.js';

const SALT_ROUNDS = 10;
const USERNAME_BLACKLIST_INCLUDES = Object.freeze([
  "admin",
  "_del"
]);

// enum Roles
export const Roles = Object.freeze({
  Admin: "Admin",
  Member: "Member",
});


/**
 * @typedef {Object} User   - User
 * @property {string} id    - ID
 * @property {string} name  - User Name
 * @property {keyof typeof Roles} role
 * @property {string} email - e-Mail
 */

class User {
  constructor(id, username, role, email = "test@test.com") {
    this.id = id;
    this.username = username;
    this.role = role;
    this.email = email; // test #TODO

    Object.freeze(this);
  };
};

/**
 * login | use for login
 * @param {string} username - User Name
 * @param {string} password - plain User Password
 * @returns {Promise<User>}
 */
export async function login(username, password) {
  // const hash = await bcrypt.hash((password + process.env.PASSWORD_PEPPER), SALT_ROUNDS);
  const pwd_pepper = password + process.env.PASSWORD_PEPPER;

  // #TODO must get it from DB
  const db_user = DB_users.find(user => user.username == username);
  if (!db_user) {
    // User Not Found
    throw new UserError(ErrorsCodes.User.UserNotFound, 'User not found', 404);
  }
  const pwd_hash = db_user.password_hash;

  const allowed = await bcrypt.compare(pwd_pepper, pwd_hash);
  if (!allowed) {
    throw new UserError(ErrorsCodes.User.PasswordIncorrect, 'pwd incorrect', 401);
  }
  return new User(db_user.id, username, db_user.role);
};

/**
 * create | use for create account
 * @param {string} username - User Name
 * @param {string} password - plain User Password
 * @param {string} role     - User Role
 * @returns {Promise<User>}
 */
export async function create(username, password, role) {
  // verify the username whether avail
  USERNAME_BLACKLIST_INCLUDES.forEach(banWorld => {
    if (username.includes(banWorld))
      throw new UserError(ErrorsCodes.User.IllegalUsername, 'illegal username', 400);
  });

  const password_hash = await bcrypt.hash((password + process.env.PASSWORD_PEPPER), SALT_ROUNDS);

  // DB INSERT
  const id = await (async (username, password_hash, role) => {
    let max_id = 0;
    DB_users.forEach(user => {
      if (user.username == username) throw new UserError(ErrorsCodes.User.UsernameExists, 'username already exists', 409); // sim DB conflict
      if (max_id < user.id) max_id = user.id;
    });
    DB_users.push({
      id: max_id + 1,
      username,
      password_hash,
      role
    });
    return max_id + 1;
  })(username, password_hash, role).catch(e => {
    if (e.code != ErrorsCodes.User.UsernameExists)
      console.error(`❌[APP]ERROR: ${e}`);
    throw e;
  });

  // return new User;
  return new User(id, username, role);
};

/**
 * getUser_by_id | get User by id
 * this function WILL NOT auth/verify whether login
 * @param {number} user_id  - User ID
 * @returns {Promise<User>}
 */
export async function getUser_by_id(user_id) {
  // #TODO DB
  const user = DB_users.find(user => user.id == user_id);

  // if not found
  if (!user) throw new UserError(ErrorsCodes.User.UserNotFound, 'unknown user', 404);
  // #TODO change "unknown" to null, and fix summary

  // return user
  return new User(user.id, user.username, user.role);
};

export default {
  // enum
  Roles,
  // list
  USERNAME_BLACKLIST_INCLUDES,

  // functions
  login,
  create,
  getUser_by_id,
};