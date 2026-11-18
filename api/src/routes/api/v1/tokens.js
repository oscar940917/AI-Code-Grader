// /api/v1/token.js
// login token
import express from 'express';
import jwt from 'jsonwebtoken';

import CONFIG from '../../../../config.js';
import Users from '../../../users.js';
import { auth } from '../../../auth.js';
import { UserError, ErrorsCodes } from '../../../errors.js';


// #TODO Redis to block "logout-token"
// temporarily
// const TOKEN_BLACKLIST = [];
const TOKEN_LIFE_TIME = '1h';
// const TOKEN_UPDATE_THRESHOLD = '10m';

// get JWT_SECRET
// node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

const router = express.Router();

/**
 * token generate
 * @param {ExpressRequest}  req
 * @param {ExpressResponse} res
 * @returns {void}
 */
async function user_login(req, res) {
  try {
    const {
      username,
      password, // plain
    } = req.body;

    const user = await Users.login(username, password);

    // generate the token
    const token = jwt.sign(
      {
        user_id: user.user_id,
        // role: user.role,
      },
      process.env.JWT_SECRET,
      { expiresIn: TOKEN_LIFE_TIME }
    );

    // set cookie
    res.cookie('token', token, {
      httpOnly: true,             // server access only
      secure: !CONFIG.IS_IN_DEV,  // HTTPS only
      sameSite: 'lax',            // anti-CSRF   // VERY important
      maxAge: 3600000     // 1h
    });

    // res
    return res.json({
      message: 'Login successful',
      success: true,
      // expires_in: ,
      user: { user_id: user.user_id, role: user.role, username: user.username }
    });
  } catch (e) {
    console.error(`[APP]❌/api/v1/token:>`, e);
    if (
      e.code == ErrorsCodes.User.PasswordIncorrect
      ||
      e.code == ErrorsCodes.User.UserNotFound
    ) {
      return res.status(401).json({ success: false });
    }
    return res.status(500).end();
  }
};

/**
 * token destroy
 * @param {ExpressRequest}  req
 * @param {ExpressResponse} res
 * @returns {void}
 */
async function user_logout(req, res) {
  try {
    res.clearCookie('token', {
      // must same as what res.cookie done
      httpOnly: true,             // server access only
      secure: !CONFIG.IS_IN_DEV,  // HTTPS only
      sameSite: 'lax',            // anti-CSRF   // VERY important
    });
    return res.json({
      success: true,
      message: "logout successful"
    });
  } catch(e) {
    console.error(`[APP]❌/api/v1/tokens:>`, e);
    return res.status(500).end();
  }
};



// login
router.post('/', user_login);
// logout
router.delete('/', auth, user_logout);


export default router;