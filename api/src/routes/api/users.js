// /routes/api/users.js
// using auth route in middle, order is important
import express from 'express';
import jwt from 'jsonwebtoken';

import CONFIG from '../../../config.js';
import Users from '../../users.js';
import { auth } from '../../auth.js';


// #TODO Redis to block "logout-token"
// temporarily
const TOKEN_BLACKLIST = [];
const TOKEN_LIFE_TIME = '1h';
const TOKEN_UPDATE_THRESHOLD = '10m';

const router = express.Router();

/**
 * @typedef {Object} User   - User
 * @property {string} id    - ID
 * @property {string} name  - User Name
 * @property {string} email - e-Mail
 */

// get JWT_SECRET
// node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

// async function token_update() {};



/**
 * /api/login {POST}
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<any>}
 */
async function login(req, res) {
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
      success: true,
      user: { id: user.id, role: user.role, username: user.username }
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
  } catch (e) {
    console.error(e);
    if (e == "password or account wrong")
      return res.status(401).json({ success: false });
    return res.status(500).end();
  }
};

/**
 * /api/logout {POST}
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<any>}
 */
function logout(req, res) {
  res.clearCookie('token', {
    // need same as what res.cookie done
    httpOnly: true,
    secure: !CONFIG.IS_IN_DEV, // HTTPS only
    sameSite: 'lax',           // anti-CSRF   // VERY important
  });
  return res.json({
    success: true,
    message: "logout successful"
  });
};

/**
 * /api/profile {GET}
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<any>}
 */
function profile(req, res) {
  // #TODO nothing here just now
  return res.status(200).json({
    user: {
      id: req.user.id,
      username: req.user.username,
      role: req.user.role,
    }
  });
};




// #### #### #### #### #### #### #### ####
// @WARNING ORDER IMPORTANT ! !
//
//  > below these NO auth < @ATTENTION ! ! !
//
// @WARNING w/o auth here ! !
// #### #### #### #### #### #### #### ####

// login
router.post('/login', login);





// #### #### #### #### #### #### #### ####
//
//
//  > all below are auth-required <
//
//
// #### #### #### #### #### #### #### ####

router.use(auth);
// after this, all routes has been authed
// do sth here, like router.get(...)...

// logout
router.post('/logout', logout);
// return user profile
router.get('/profile', profile);
// return user's info
router.get('/:id', (req, res) => {
  ; // #TODO
});

export default router;