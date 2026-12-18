import express from 'express';
import jwt from 'jsonwebtoken';

import Users from '../../../users.js';
import { auth, getAuthCookieOptions } from '../../../auth.js';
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
      return res.status(400).json({
        success: false,
        code: 'INVALID_INPUT',
        message: '請輸入帳號與密碼',
      });
    }
    const user = await Users.login(username.trim(), password);
    const activeRole = user.role === 'ta' ? 'member' : user.role;

    // 產生 JWT (only put external uuid in token, never internal id)
    const token = jwt.sign(
      {
        user_uuid: user.uuid,
        active_role: activeRole
      },
      process.env.JWT_SECRET,
      {
        expiresIn: TOKEN_LIFE_TIME
      }
    );

    // 設定 Cookie（依實際 HTTP/HTTPS 請求動態設定 secure，確保本機 HTTP 與 Cloudflare Tunnel HTTPS 皆可用）
    res.cookie('token', token, getAuthCookieOptions(req, { maxAge: 3600000 }));

    return res.json({
      message: 'Login successful',
      success: true,
      user: {
        uuid: user.uuid,
        role: activeRole,
        account_role: user.role,
        username: user.username
      }
    });

  } catch (e) {
    if (
      e?.code === ErrorsCodes.User.PasswordIncorrect ||
      e?.code === ErrorsCodes.User.UserNotFound ||
      e?.code === ErrorsCodes.User.LoginIncorrect
    ) {
      return res.status(401).json({
        success: false,
        code: 'INVALID_CREDENTIALS',
        message: '帳號或密碼錯誤',
      });
    }

    console.error('[APP] Login error:', e?.message || e);

    return res.status(500).json({
      success: false,
      code: 'LOGIN_FAILED',
      message: '登入失敗，請稍後再試',
    });
  }
}

// 登出
async function user_logout(req, res) {
  try {
    // 即使 JWT 過期，也允許清除 Cookie
    res.clearCookie('token', getAuthCookieOptions(req));

    return res.json({
      success: true,
      message: 'logout successful'
    });

  } catch (e) {
    console.error('[APP] Logout error:', e?.message || e);

    return res.status(500).json({
      success: false,
      message: '登出失敗'
    });
  }
}

// Switch mode without extending the original session lifetime.
function user_switchRole(req, res) {
  const targetRole = req.body?.role;
  const allowedTargets = [Users.Roles.Member, Users.Roles.TA];

  // only real TA accounts can flip between TA and student (member) mode
  if (req.user.account_role !== Users.Roles.TA || !allowedTargets.includes(targetRole)) {
    return res.status(403).json({
      success: false,
      message: '沒有切換身分的權限',
    });
  }

  // keep the exact original expiration time so switching roles cant extend the session
  const remainingMs = req.tokenExpiresAt * 1000 - Date.now();
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return res.status(401).json({
      success: false,
      message: '登入已過期',
    });
  }

  const token = jwt.sign(
    {
      user_uuid: req.user.uuid,
      active_role: targetRole,
      exp: req.tokenExpiresAt,
    },
    process.env.JWT_SECRET
  );

  res.cookie('token', token, getAuthCookieOptions(req, { maxAge: remainingMs }));

  return res.status(200).json({
    success: true,
    user: {
      uuid: req.user.uuid,
      username: req.user.username,
      role: targetRole,
      account_role: Users.Roles.TA,
    },
  });
}

router.post('/role', auth, user_switchRole);

// Login
router.post('/', user_login);

// Logout：不再要求有效 JWT
router.delete('/', user_logout);

export default router;
