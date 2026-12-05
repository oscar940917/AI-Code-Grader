
import express from 'express';
import jwt from 'jsonwebtoken';

import CONFIG from '../../../../config.js';
import Users from '../../../users.js';
import { ErrorsCodes } from '../../../errors.js';

const TOKEN_LIFE_TIME = '1h';
const router = express.Router();

// 登入
async function user_login(req, res) {
  try {
    const { username, password, role } = req.body;

    const expected = {
      student: 'member',
      teacher: 'admin',
      ta: 'ta'
    }[role];

    if (
      !expected ||
      typeof username !== 'string' ||
      typeof password !== 'string' ||
      username.length > 32 ||
      password.length > 128
    ) {
      return res.status(400).json({
        success: false,
        message: '請選擇身分並輸入帳密'
      });
    }

    const user = await Users.login(username, password);

    // 驗證登入身分
    if (user.role !== expected) {
      return res.status(403).json({
        success: false,
        message: '帳號身分與登入選項不符'
      });
    }

    // 產生 JWT
    const token = jwt.sign(
      {
        user_id: user.user_id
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
        role: user.role,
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

// Login
router.post('/', user_login);

// Logout：不再要求有效 JWT
router.delete('/', user_logout);

export default router;
