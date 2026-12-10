// /api/v1/users.js
// users
import express from 'express';
// import jwt from 'jsonwebtoken';
import { z } from 'zod';

import CONFIG from '../../../../config.js';
import Users from '../../../users.js';
import { auth, checkRole } from '../../../auth.js';
import { UserError } from '../../../errors.js';
import { isValidUUID } from '../../../utils.js';

// Validation schema for user registration payload
const user_signup_schema = z.object({
  username: z.string()
    .trim()
    .min(3, 'username must be at least 3 characters')
    .max(32, 'username must be at most 32 characters')
    .regex(/^[a-zA-Z0-9._-]+$/, 'username may only contain letters, numbers, dots, underscores, and hyphens'),
  password: z.string()
    .min(8, 'password must be at least 8 characters')
    .max(72, 'password must be at most 72 characters'),
  email: z.string()
    .trim()
    .email('invalid email address')
    .max(128, 'email must be at most 128 characters'),
});

// schema for updating email
const user_email_schema = z.object({
  email: z.string()
    .trim()
    .email('invalid email address')
    .max(128, 'email must be at most 128 characters'),
});

// schema for changing password
const user_password_schema = z.object({
  current_password: z.string()
    .min(1, 'current_password is required')
    .max(128, 'current_password is too long'),
  new_password: z.string()
    .min(8, 'new_password must be at least 8 characters')
    .max(72, 'new_password must be at most 72 characters'),
});

// schema for admin creating staff accounts (teacher / TA)
const staff_create_schema = user_signup_schema.extend({
  role: z.enum([Users.Roles.Admin, Users.Roles.TA]),
});

const router = express.Router();

// bcrypt silently cuts off inputs over 72 bytes, so check password + pepper byte length here
function isWithinBcryptLimit(password) {
  const pepper = process.env.PASSWORD_PEPPER ?? '';
  return Buffer.byteLength(password + pepper) <= 72;
}

// shared error responder so route handlers stay clean
function handleUserRouteError(e, res, label = '/api/v1/users') {
  if (e instanceof z.ZodError) {
    return res.status(400).json({
      success: false,
      error: 'Invalid request payload',
      message: e.issues?.[0]?.message ?? 'Invalid request payload',
      details: e.issues ?? e.errors,
    });
  }
  if (e instanceof UserError) {
    return res.status(e.statusCode).json({
      success: false,
      code: e.code,
      message: e.message,
    });
  }
  console.error(`[APP]❌${label}:>`, e);
  return res.status(500).json({
    success: false,
    error: 'Internal Server Error',
  });
}

async function user_getProfile(req, res) {
  try {
    let targetUuid = req.user?.uuid;
    if (req.params?.uuid !== undefined) {
      if (!isValidUUID(req.params.uuid)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid user UUID',
        });
      }
      targetUuid = req.params.uuid;
    }

    // permissions check
    if (
      (targetUuid !== req.user?.uuid)
      &&
      // who can see others | default: admin
      (req.user.role != Users.Roles.Admin)
    ) {
      return res.status(403).json({
        success: false,
        message: 'No Permissions'
      });
    }

    // get profile (internal id is non-enumerable so never leaked)
    const data = targetUuid === req.user.uuid ? req.user : await Users.getUser_by_uuid(targetUuid);

    return res.status(200).json(data);
  } catch (e) {
    return handleUserRouteError(e, res, `/api/v1/users/${req.params?.uuid ?? ''}`);
  }
};

/**
 * Get current logged-in user info (GET /api/v1/users/me)
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 */
function user_getMe(req, res) {
  return res.status(200).json({
    success: true,
    data: req.user,
  });
};

/**
 * Update current user's email (PATCH /api/v1/users/me)
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function user_updateMe(req, res) {
  try {
    const data = user_email_schema.parse(req.body);
    await Users.updateEmail(req.user._id, data.email);
    return res.status(200).json({
      success: true,
      message: 'Email updated',
    });
  } catch (e) {
    return handleUserRouteError(e, res, '/api/v1/users/me');
  }
};

/**
 * Change current user's password (POST /api/v1/users/password)
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function user_changePassword(req, res) {
  try {
    const data = user_password_schema.parse(req.body);
    if (!isWithinBcryptLimit(data.new_password)) {
      return res.status(400).json({
        success: false,
        message: '密碼超過 bcrypt 長度限制',
      });
    }

    // double check old password before letting them swap it
    try {
      await Users.login(req.user.username, data.current_password);
    } catch {
      return res.status(403).json({
        success: false,
        message: '目前密碼不正確',
      });
    }

    await Users.updatePassword(req.user._id, data.new_password);

    // clear auth cookie so user has to log back in with the new password
    res.clearCookie('token', {
      httpOnly: true,
      secure: !CONFIG.IS_IN_DEV,
      sameSite: 'lax',
      path: '/',
    });

    return res.status(200).json({
      success: true,
      message: 'Password updated',
    });
  } catch (e) {
    return handleUserRouteError(e, res, '/api/v1/users/password');
  }
};

/**
 * List staff accounts (GET /api/v1/users/staff) - Admin only
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function user_listStaff(req, res) {
  try {
    const rows = await Users.listStaff();
    return res.status(200).json({
      success: true,
      data: rows,
    });
  } catch (e) {
    return handleUserRouteError(e, res, '/api/v1/users/staff');
  }
};

/**
 * List student accounts (GET /api/v1/users/students) - Admin only
 * Used by teacher grade management UI to pick students by UUID.
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function user_listStudents(req, res) {
  try {
    const rows = await Users.listStudents();
    return res.status(200).json({
      success: true,
      data: rows,
    });
  } catch (e) {
    return handleUserRouteError(e, res, '/api/v1/users/students');
  }
};

/**
 * Create a new staff account (POST /api/v1/users/staff) - Admin only
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function user_createStaff(req, res) {
  try {
    const data = staff_create_schema.parse(req.body);
    if (!isWithinBcryptLimit(data.password)) {
      return res.status(400).json({
        success: false,
        message: '密碼超過 bcrypt 長度限制',
      });
    }

    const user = await Users.createStaff(data.username, data.password, data.email, data.role);
    return res.status(201)
      .location(`/api/v1/users/${user.uuid}`)
      .json({
        success: true,
        uuid: user.uuid,
        data: user,
      });
  } catch (e) {
    return handleUserRouteError(e, res, '/api/v1/users/staff');
  }
};

/**
 * Register a new user account (POST /api/v1/users)
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function user_signup(req, res) {
  try {
    // Validate incoming registration fields
    const data = user_signup_schema.parse(req.body);
    if (!isWithinBcryptLimit(data.password)) {
      return res.status(400).json({
        success: false,
        message: '密碼超過 bcrypt 長度限制',
      });
    }

    // Create the account with default member role
    const user = await Users.create(data.username, data.password, data.email);

    // Return 201 Created with Location header pointing to the created resource UUID
    return res.status(201)
      .location(`/api/v1/users/${user.uuid}`)
      .json({
        success: true,
        message: 'User registered successfully',
        uuid: user.uuid,
        data: user,
      });
  } catch (e) {
    return handleUserRouteError(e, res, '/api/v1/users');
  }
};

/**
 * Edit a user's profile email by UUID (PATCH /api/v1/users/:uuid)
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function user_editProfile(req, res) {
  try {
    const targetUuid = req.params?.uuid;
    if (!isValidUUID(targetUuid)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid user UUID',
      });
    }

    // only self or admin can edit this user
    if (targetUuid !== req.user?.uuid && req.user?.role !== Users.Roles.Admin) {
      return res.status(403).json({
        success: false,
        message: 'No Permissions',
      });
    }

    const data = user_email_schema.parse(req.body);
    const targetUser = await Users.getUser_by_uuid(targetUuid);
    await Users.updateEmail(targetUser._id, data.email);
    const updated = await Users.getUser_by_uuid(targetUuid);

    return res.status(200).json({
      success: true,
      data: updated,
    });
  } catch (e) {
    return handleUserRouteError(e, res, `/api/v1/users/${req.params?.uuid}`);
  }
};



// ==== ==== NONE auth ==== ====
// signin
router.post('/', user_signup);

// ==== ==== WITH auth ==== ====
// auth to all
router.use(auth);

// account self & staff routes (moved here from accounts.js, must sit before /:uuid)
router.route('/me')
  .get(user_getMe)
  .patch(user_updateMe);
router.post('/password', user_changePassword);
router.route('/staff')
  .get(checkRole(Users.Roles.Admin), user_listStaff)
  .post(checkRole(Users.Roles.Admin), user_createStaff);
router.get('/students', checkRole(Users.Roles.Admin), user_listStudents);

// profile
router.get('/', user_getProfile);
router.route('/:uuid')
  .get(user_getProfile)
  .patch(user_editProfile);
// edit profile
// router.put('/:uuid', user_editProfile);
// delete
// router.delete('/:uuid', user_delete);


export default router;
