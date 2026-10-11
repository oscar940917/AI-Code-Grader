// /routes/api/users.js
// using auth route in middle, order is important
import cookieParser from 'cookie-parser';
import express from 'express';
import jwt from 'jsonwebtoken';

import CONFIG from '../../../config.js';
import Users from '../../users.js';


// #TODO Redis to block "logout-token"
// temporarily
const TOKEN_BLACKLIST = [];
const TOKEN_LIFE_TIME = '1h';
const TOKEN_UPDATE_THRESHOLD = '10m';

const router = express.Router();
router.use(express.json());
router.use(cookieParser());

/**
 * @typedef {Object} User   - User
 * @property {string} id    - ID
 * @property {string} name  - User Name
 * @property {string} email - e-Mail
 */

// get JWT_SECRET
// node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

// async function token_update() {};





// #### #### #### #### #### #### #### ####
// @WARNING ORDER IMPORTANT ! !
//
//  > below these NO auth < @ATTENTION ! ! !
//
// @WARNING w/o auth here ! !
// #### #### #### #### #### #### #### ####

/**
 * login
 * using post to avoid private data leak
 */
router.post('/login', async (req, res) => {
  try {
    const {
      username,
      password, // plain
    } = req.body;

    const user = await Users.login(username, password);

    // generate the token
    const token = jwt.sign(
      {
        user_id: user.id,
        role: user.role,
      },
      process.env.JWT_SECRET,
      { expiresIn: TOKEN_LIFE_TIME }
    );

    // set cookie
    res.cookie('token', token, {
      httpOnly: true,
      secure: !CONFIG.IS_IN_DEV, // HTTPS only
      sameSite: 'lax',           // anti-CSRF   // VERY important
      maxAge: 3600000     // 1h
    });

    // res
    return res.json({
      message: 'Login successful',
      user: { role: user.role }
    });

    /*
      @README
      HOW to use token?
      ```
      fetch('/api/users/*', {
        method,
        credentials: 'include' // carrying HttpOnly Cookie (the token)
      })
      .then(res => res.json())
      .then(data => console.log(data));
      ```
    */
  } catch(e) {
    res.status(500).end();
  }
});






// #### #### #### #### #### #### #### ####
//
//
//  > all below are auth-required <
//
//
// #### #### #### #### #### #### #### ####

/**
 * auth | JWT verify
 * @param {import('express').Request} req       - Request
 * @param {import('express').Response} res      - Response
 * @param {import('express').NextFunction} next - Next callback route
 * @returns {void | import('express').Response} - return response if error occurred else void
 */
async function auth(req, res, next) {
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
router.use(auth);
// after this, all routes has been authed

// do sth here, like router.get(...)...

// return user profile
router.get('/profile', (req, res) => {
  res.status(200).json({
    user: {
      id: req.user.id,
      username: req.user.username,
      role: req.user.role,
    }
  });
});

// return user's info
router.get('/:id', (req, res) => {
  ;
});

export default router;