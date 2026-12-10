import express from 'express';
import jwt from 'jsonwebtoken';

import CONFIG from '../../../../config.js';
import Users from '../../../users.js';
import { auth } from '../../../auth.js';
import { ErrorsCodes } from '../../../errors.js';

const TOKEN_LIFE_TIME = '1h';
const router = express.Router();

// 登入
async function user_login(req, res) {
  try {
    const { username, password } = req.body ?? {};
    if (typeof username !== 'string' || !username.trim() ||
        typeof password !== 'string' || !password ||
        username.length > 32 || password.length > 128) {
      return res.status(400).json({ success: false, message: '請輸入帳號與密碼' });
    }
    const user = await Users.login(username.trim(), password);
    const activeRole = user.role === 'ta' ? 'member' : user.role;

    // 產生 JWT
    const token = jwt.sign(
      {
        user_id: user.user_id,
        active_role: activeRole
      },
      process.env.JWT_SECRET,
      {
        expiresIn: TOKEN_LIFE_TIME
      }
    );

    // 設定 Cookie
    res.cookie('token', token, {
      httpOnly: true,
      secure: !CONFIG.IS_IN_DEV,
      sameSite: 'lax',
      path: '/',
      maxAge: 3600000
    });

    return res.json({
      message: 'Login successful',
      success: true,
      user: {
        user_id: user.user_id,
        role: activeRole,
        account_role: user.role,
        username: user.username
      }
    });

  } catch (e) {
    console.error('[APP] Login error:', e);

    if (
      e.code === ErrorsCodes.User.PasswordIncorrect ||
      e.code === ErrorsCodes.User.UserNotFound
    ) {
      return res.status(401).json({
        success: false,
        message: '帳號或密碼錯誤'
      });
    }

    return res.status(500).json({
      success: false,
      message: '登入失敗，請稍後再試'
    });
  }
}

// 登出
async function user_logout(req, res) {
  try {
    // 即使 JWT 過期，也允許清除 Cookie
    res.clearCookie('token', {
      httpOnly: true,
      secure: !CONFIG.IS_IN_DEV,
      sameSite: 'lax',
      path: '/'
    });

    return res.json({
      success: true,
      message: 'logout successful'
    });

  } catch (e) {
    console.error('[APP] Logout error:', e);

    return res.status(500).json({
      success: false,
      message: '登出失敗'
    });
  }
}

// Switch mode without extending the original session lifetime.
router.post('/role', auth, (req, res) => {
  const target = req.body?.role;
  if (req.user.account_role !== 'ta' || !['member', 'ta'].includes(target)) {
    return res.status(403).json({ success: false, message: '沒有切換身分的權限' });
  }
  const remaining = req.tokenExpiresAt * 1000 - Date.now();
  if (!Number.isFinite(remaining) || remaining <= 0) {
    return res.status(401).json({ success: false, message: '登入已過期' });
  }
  const token = jwt.sign({ user_id: req.user.user_id, active_role: target,
    exp: req.tokenExpiresAt }, process.env.JWT_SECRET);
  res.cookie('token', token, { httpOnly: true, secure: !CONFIG.IS_IN_DEV,
    sameSite: 'lax', path: '/', maxAge: remaining });
  res.json({ success: true, user: { user_id: req.user.user_id,
    username: req.user.username, role: target, account_role: 'ta' } });
});

// Login
router.post('/', user_login);

// Logout：不再要求有效 JWT
router.delete('/', user_logout);

export default router;
