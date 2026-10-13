import express from 'express';
import jwt from 'jsonwebtoken';

import Users from './users.js';

/**
 * auth | JWT verify | for Router
 * @param {import('express').Request} req       - Request
 * @param {import('express').Response} res      - Response
 * @param {import('express').NextFunction} next - Next callback route
 * @returns {void | import('express').Response} - return response if error occurred else void
 */
export async function auth(req, res, next) {
  const token = req.cookies.token;
  if (!token) return res.status(401).json({ error: 'Login first' });

  try {
    const decode = jwt.verify(token, process.env.JWT_SECRET);

    const user = await Users.getUser_by_id(decode.user_id);
    req.user = user;

    next();
  } catch(e) {  // invalid/expired
    return res.status(403).json({ error: 'Token invalid' });
  }
};


/**
 * softAuth | JWT verify | for Router
 * @param {ExpressRequest} req       - Request
 * @param {ExpressResponse} res      - Response
 * @param {ExpressNextFunction} next - Next callback route
 * @returns {void} - return void
 */
export async function softAuth(req, res, next) {
  const token = req.cookies?.token;
  if (!token) {
    req.authed = false;
    req.user = null;
    return next();
  }
    // return res.status(401).json({ error: 'Login first' });

  try {
    const decode = jwt.verify(token, process.env.JWT_SECRET);

    const user = await Users.getUser_by_id(decode.user_id);
    req.user = user;
    req.authed = true;

    next();
  } catch(e) {  // invalid/expired
    req.authed = false;
    req.user = null;
    next();
    // return res.status(403).json({ error: 'Token invalid' });
  }
};

/**
 * checkRole | check whether the role matches | for Router
 * @param {Users.Roles} requiredRole role
 * @returns {Promise<any>}
 */
export async function checkRole(requiredRole) {
  return (req, res, next) => {
    if (req.user?.role !== requiredRole) {
      return res.status(403).json({ error: 'Forbidden: You dont have permission'});
    }
    next();
  };
};

export default {
  auth,
  softAuth,
  checkRole,
};