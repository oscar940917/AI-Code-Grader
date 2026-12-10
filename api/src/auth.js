import express from 'express';
import jwt from 'jsonwebtoken';

import Users, {Roles} from './users.js';

// Database role is authoritative; only a TA may use student mode.
function activeUser(user, claims) {
  const accountRole = user.role;
  const role = accountRole === Roles.TA && claims.active_role === Roles.Member
    ? Roles.Member : accountRole;
  const sessionUser = {
    uuid: user.uuid,
    username: user.username,
    role,
    account_role: accountRole,
    email: user.email,
    created_at: user.created_at,
  };
  // keep internal DB id hidden from JSON responses
  Object.defineProperty(sessionUser, '_id', {
    value: user._id,
    enumerable: false,
  });
  return Object.freeze(sessionUser);
}

/**
 * auth | JWT verify | for Router
 * @param {ExpressRequest}      req   - Request
 * @param {ExpressResponse}     res   - Response
 * @param {ExpressNextFunction} next  - Next callback route
 * @returns {Promise<void>}
 */
export async function auth(req, res, next) {
  const token = req.cookies?.token;
  if (!token) return res.status(401).json({ error: 'Login first' });

  try {
    const decode = jwt.verify(token, process.env.JWT_SECRET);
    if (!decode?.user_uuid) {
      return res.status(403).json({ error: 'Token invalid' });
    }

    const user = await Users.getUser_by_uuid(decode.user_uuid);
    req.user = activeUser(user, decode);
    req.tokenExpiresAt = decode.exp;

    next();
  } catch(e) {
    // invalid/expired
    if (e.name === 'JsonWebTokenError' || e.name === 'TokenExpiredError') {
      return res.status(403).json({ error: 'Token invalid' });
    }
    // throw Error
    next(e);
  }
};


/**
 * softAuth | JWT verify(soft) | for Router
 * this method will NOT reject(401) immediately
 * req.authed<bool>
 * @param {ExpressRequest} req       - Request
 * @param {ExpressResponse} res      - Response
 * @param {ExpressNextFunction} next - Next callback route
 * @returns {Promise<void>} - return void
 */
export async function softAuth(req, res, next) {
  const token = req.cookies?.token;
  if (!token) {
    req.authed = false;
    req.user = null;
    return next();
  }

  try {
    const decode = jwt.verify(token, process.env.JWT_SECRET);
    if (!decode?.user_uuid) {
      req.authed = false;
      req.user = null;
      return next();
    }
    const user = await Users.getUser_by_uuid(decode.user_uuid);

    if (!user) {
      req.authed = false;
      req.user = null;
      return next();
    }

    req.user = activeUser(user, decode);
    req.tokenExpiresAt = decode.exp;
    req.authed = true;
    next();
  } catch(e) {
    // invalid/expired
    if (e.name === 'JsonWebTokenError' || e.name === 'TokenExpiredError') {
      req.authed = false;
      req.user = null;
      return next();
    }
    next(e);
  }
};

/**
 * checkRole | check whether the role matches | for Router
 * @param {keyof typeof Users.Roles} requiredRole - role
 * @returns {(req: any, res: any, next: any) => void}
 */
export function checkRole(requiredRole) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthorized: Missing user token' });
    }
    if (req.user?.role !== requiredRole) {
      return res.status(403).json({ error: 'Forbidden: You dont have permission'});
    }
    next();
  };
};

/**
 * checkRole | check whether the role matches | for Router
 * req.roleAuthed<bool>
 * @param {keyof typeof Roles} requiredRole - role
 * @returns {(req: any, res: any, next: any) => void}
 */
export function softCheckRole(requiredRole) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthorized: Missing user session' });
    }
    if (req.user?.role !== requiredRole) {
      req.roleAuthed = false;
      // return res.status(403).json({});
    } else {
      req.roleAuthed = true;
    }
    next();
  };
};

export default {
  auth,
  softAuth,
  checkRole,
  softCheckRole,
};
