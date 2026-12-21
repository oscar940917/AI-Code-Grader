import express from 'express';
import jwt from 'jsonwebtoken';

import Users, {Roles} from './users.js';

/**
 * Determine whether the incoming request arrived over HTTPS (directly or via trusted reverse proxy
 * such as Cloudflare Tunnel / ngrok). Allows local HTTP dev/test to retain auth cookies cleanly
 * even when NODE_ENV=production.
 * @param {ExpressRequest} req
 * @returns {boolean}
 */
export function isHttpsRequest(req) {
  if (!req) return false;
  if (req.secure === true) return true;
  const forwardedProto = typeof req.get === 'function'
    ? req.get('x-forwarded-proto')
    : req.headers?.['x-forwarded-proto'];
  if (typeof forwardedProto === 'string') {
    const firstProto = forwardedProto.split(',')[0].trim().toLowerCase();
    if (firstProto === 'https') return true;
  }
  return false;
}

/**
 * Consistent cookie options for setting and clearing the HttpOnly JWT auth cookie
 * across both HTTPS (Cloudflare Tunnel / TLS) and local HTTP environments.
 * @param {ExpressRequest} req
 * @param {Object} [extra={}]
 * @returns {Object}
 */
export function getAuthCookieOptions(req, extra = {}) {
  return {
    httpOnly: true,
    secure: isHttpsRequest(req),
    sameSite: 'lax',
    path: '/',
    ...extra,
  };
}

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
    const allowed = Array.isArray(requiredRole)
      ? requiredRole.includes(req.user?.role)
      : req.user?.role === requiredRole;
    if (!allowed) {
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
  isHttpsRequest,
  getAuthCookieOptions,
};
