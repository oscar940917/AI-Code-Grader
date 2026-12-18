import bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';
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
 * @typedef {Object} User            - User
 * @property {string} uuid           - Public UUID exposed to API clients
 * @property {string} username       - User Name
 * @property {string} role           - Role Name
 * @property {string} email          - e-mail
 * @property {Date|string} created_at - Time
 */

class User {
  /**
   * User Instance
   * @param {Object} [u={}] - user row from DB
   */
  constructor(u = {}) {
    this.uuid = u.uuid;
    this.username = u.username;
    this.role = u.role;
    this.email = u.email;
    this.created_at = u.created_at;

    // stash internal integer PK as non-enumerable so JSON.stringify never leaks it
    Object.defineProperty(this, '_id', {
      value: u.user_id ?? u.id,
      enumerable: false,
    });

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
  const [rows] = await DB.query(DB.STMT.users.get_by_username, [username]);
  if (!rows.length) {
    // User Not Found (use 401 and unified message to avoid leaking account existence)
    throw new UserError(ErrorsCodes.User.UserNotFound, '帳號或密碼錯誤', 401);
  }
  const user = rows[0];
  if (typeof user.password_hash !== 'string' || !user.password_hash) {
    throw new UserError(ErrorsCodes.User.PasswordIncorrect, '帳號或密碼錯誤', 401);
  }
  let is_pwd_correct = false;
  try {
    is_pwd_correct = await bcrypt.compare(
      `${password}${process.env.PASSWORD_PEPPER ?? ''}`,
      user.password_hash
    );
  } catch {
    throw new UserError(ErrorsCodes.User.PasswordIncorrect, '帳號或密碼錯誤', 401);
  }
  if (!is_pwd_correct) {
    // Password Incorrect
    throw new UserError(ErrorsCodes.User.PasswordIncorrect, '帳號或密碼錯誤', 401);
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

  const userUuid = randomUUID();
  const password_hash = await bcrypt.hash((password + process.env.PASSWORD_PEPPER), SALT_ROUNDS);

  // DB INSERT
  try {
    const [result] = await DB.query(DB.STMT.users.create, [userUuid, username, password_hash, email]);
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
 * getUser_by_id | get User by internal id (DAL internal only)
 * this function WILL NOT auth/verify whether login
 * @param {number} user_id  - Internal User ID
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

/**
 * getUser_by_uuid | get User by external UUID
 * @param {string} user_uuid - External User UUID
 * @returns {Promise<User>}
 */
export async function getUser_by_uuid(user_uuid) {
  const [rows] = await DB.query(DB.STMT.users.get_by_uuid, [user_uuid]);
  if (!rows?.length) throw new UserError(ErrorsCodes.User.UserNotFound, 'unknown user', 404);
  return new User(rows[0]);
};

/**
 * resolveIdByUuid | convert external user UUID to internal DB id (returns null if missing)
 * @param {string} user_uuid - External User UUID
 * @returns {Promise<number|null>}
 */
export async function resolveIdByUuid(user_uuid) {
  const [rows] = await DB.query(DB.STMT.users.resolve_id_by_uuid, [user_uuid]);
  return rows.length ? rows[0].id : null;
};

/**
 * updateEmail | update user's email address
 * @param {number} user_id - Internal User ID
 * @param {string} email   - new email
 * @returns {Promise<void>}
 */
export async function updateEmail(user_id, email) {
  try {
    await DB.query(DB.STMT.users.update_email, [email, user_id]);
  } catch (e) {
    // handle dup email constraint nicely
    if (e.code === 'ER_DUP_ENTRY') {
      throw new UserError(ErrorsCodes.User.EmailExists, 'Email Already Exists', 409);
    }
    throw e;
  }
};

/**
 * updatePassword | hash and save a new password for user
 * @param {number} user_id      - Internal User ID
 * @param {string} new_password - plain new password
 * @returns {Promise<void>}
 */
export async function updatePassword(user_id, new_password) {
  const password_hash = await bcrypt.hash((new_password + process.env.PASSWORD_PEPPER), SALT_ROUNDS);
  await DB.query(DB.STMT.users.update_password, [password_hash, user_id]);
};

/**
 * listStaff | grab all teacher (admin) and TA accounts (public UUID fields only)
 * @returns {Promise<Array<Object>>}
 */
export async function listStaff() {
  const [rows] = await DB.query(DB.STMT.users.list_staff);
  return rows;
};

/**
 * listStudents | grab all student (member) accounts (public UUID fields only)
 * @returns {Promise<Array<Object>>}
 */
export async function listStudents() {
  const [rows] = await DB.query(DB.STMT.users.list_students);
  return rows;
};

/**
 * createStaff | admin creates a new admin or ta account
 * @param {string} username - User Name
 * @param {string} password - plain User Password
 * @param {string} email    - e-mail
 * @param {string} role     - 'admin' or 'ta'
 * @returns {Promise<User>}
 */
export async function createStaff(username, password, email, role) {
  const userUuid = randomUUID();
  const password_hash = await bcrypt.hash((password + process.env.PASSWORD_PEPPER), SALT_ROUNDS);

  try {
    const [result] = await DB.query(DB.STMT.users.create_with_role, [
      userUuid,
      username,
      password_hash,
      email,
      role,
    ]);
    if (!result?.affectedRows || !result?.insertId) {
      throw new UserError(ErrorsCodes.User.IllegalUsername, 'Role not found in database', 400);
    }
    return await getUser_by_id(result.insertId);
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') {
      if (e.sqlMessage?.toLowerCase().includes('email')) {
        throw new UserError(ErrorsCodes.User.EmailExists, 'Email Already Exists', 409);
      }
      throw new UserError(ErrorsCodes.User.UsernameExists, 'Username Already Exists', 409);
    }
    throw e;
  }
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
  getUser_by_uuid,
  resolveIdByUuid,
  updateEmail,
  updatePassword,
  listStaff,
  listStudents,
  createStaff,
};
