import bcrypt from 'bcrypt';
import DB from './db.js';

import CONFIG from '../config.js';
import { UserError, ErrorsCodes } from './errors.js';

// get raw pwd_hash
// node -e "import bcrypt from 'bcrypt';console.log(await bcrypt.hash("admin"+PEPPER, 10))"

const SALT_ROUNDS = 10;
const USERNAME_BLACKLIST_INCLUDES = Object.freeze([
  "admin",
  "_del"
]);

// enum Roles
export const Roles = Object.freeze({
  Admin: "admin",
  Member: "member",
  TA: "ta",
});


/**
 * @typedef {Object} User       - User
 * @property {Number} id        - ID
 * @property {string} username  - User Name
 * @property {string} role      - Role Name
 * @property {Number} role_id   - Role id
 * @property {string} email     - e-mail
 * @property {Date|string} created_at - Time
 */

class User {
  /**
   * User Instance
   * @param {User} [u={}] - user
   */
  constructor(u = {}) {
    this.user_id = u.user_id;
    this.username = u.username;
    this.role = u.role;
    this.role_id = u.role_id;
    this.email = u.email;
    this.created_at = u.created_at;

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
  // const password_hash = await bcrypt.hash((password + process.env.PASSWORD_PEPPER), SALT_ROUNDS);
  const [rows] = await DB.query(DB.STMT.users.get_by_username, [username]);
  if (!rows.length) {
    // User Not Found
    throw new UserError(ErrorsCodes.User.UserNotFound, 'User Not Found', 404);
  }
  const user = rows[0];
  const is_pwd_correct = await bcrypt.compare((password + process.env.PASSWORD_PEPPER), user.password_hash);
  if (!is_pwd_correct) {
    // Password Incorrect
    throw new UserError(ErrorsCodes.User.PasswordIncorrect, 'Account or Password Incorrect', 401);
  }
  return new User(user);
};

/**
 * create | use for create account
 * @param {string} username - User Name
 * @param {string} password - plain User Password
 * @param {string} email    - e-mail
 * @returns {Promise<User>}
 */
export async function create(username, password, email) {
  // verify the username whether avail
  const normalizedUsername = username.toLowerCase();
  USERNAME_BLACKLIST_INCLUDES.forEach(banWorld => {
    if (normalizedUsername.includes(banWorld))
      throw new UserError(ErrorsCodes.User.IllegalUsername, 'illegal username', 400);
  });

  const password_hash = await bcrypt.hash((password + process.env.PASSWORD_PEPPER), SALT_ROUNDS);

  // DB INSERT
  try {
    const [result] = await DB.query(DB.STMT.users.create, [username, password_hash, email]);
    if (!result?.insertId) {
      // User Name conflict
      throw new UserError(ErrorsCodes.User.UsernameExists, 'Username Already Exists', 409);
    }
    // Fetch the newly created user with role info
    // return new User;
    return await getUser_by_id(result.insertId);
  } catch(e) {
    // Handle MySQL duplicate key constraint errors for unique username or email
    if (e.code === 'ER_DUP_ENTRY') {
      if (e.sqlMessage?.toLowerCase().includes('email')) {
        throw new UserError(ErrorsCodes.User.EmailExists, 'Email Already Exists', 409);
      }
      throw new UserError(ErrorsCodes.User.UsernameExists, 'Username Already Exists', 409);
    }
    if (
      e.code != ErrorsCodes.User.UsernameExists
      &&
      e.code != ErrorsCodes.User.EmailExists
    ) {
      console.error(`[APP]❌/users:> `, e);
    }
    throw e;
  }
};

/**
 * getUser_by_id | get User by id
 * this function WILL NOT auth/verify whether login
 * @param {number} user_id  - User ID
 * @returns {Promise<User>}
 */
export async function getUser_by_id(user_id) {
  const [rows] = await DB.query(DB.STMT.users.get_by_id, [user_id]);
  // if not found
  if (!rows?.length) throw new UserError(ErrorsCodes.User.UserNotFound, 'unknown user', 404);
  const user = rows[0];

  // return user
  // return new User(user.id, user.username, user.role);
  return new User(user);
  // #TODO change unknown by null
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
