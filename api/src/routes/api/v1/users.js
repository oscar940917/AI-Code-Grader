// /api/v1/users.js
// users
import express from 'express';
// import jwt from 'jsonwebtoken';
import { z } from 'zod';

import CONFIG from '../../../../config.js';
import Users from '../../../users.js';
import { auth } from '../../../auth.js';
import { UserError } from '../../../errors.js';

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

const router = express.Router();



async function user_getProfile(req, res) {
  const id = Number.parseInt(req.params?.id ?? req.user?.user_id);

  // permissions check
  if (
    (id != req.user?.user_id)
    &&
    // who can see others | default: admin
    (req.user.role != Users.Roles.Admin)
  ) {
    return res.status(403).json({
      success: false,
      message: 'No Permissions'
    });
  }

  // get profile
  const data = id === req.user.user_id ? req.user : await Users.getUser_by_id(id);

  return res.status(200).json(data);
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
    if(Buffer.byteLength(data.password+process.env.PASSWORD_PEPPER)>72) return res.status(400).json({message:"密碼超過 bcrypt 長度限制"});

    // Create the account with default member role
    const user = await Users.create(data.username, data.password, data.email);

    // Return 201 Created with Location header pointing to the created resource
    return res.status(201)
      .location(`/api/v1/users/${user.user_id}`)
      .json({
        success: true,
        message: 'User registered successfully',
        id: user.user_id,
        data: user,
      });
  } catch (e) {
    if (e instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        error: 'Invalid request payload',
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
    console.error(`[APP]❌/api/v1/users:>`, e);
    return res.status(500).json({
      success: false,
      error: 'Internal Server Error',
    });
  }
};

async function user_editProfile(req, res) {};



// ==== ==== NONE auth ==== ====
// signin
router.post('/', user_signup);

// ==== ==== WITH auth ==== ====
// auth to all
router.use(auth);
// profile
router.get('/', user_getProfile);
router.get('/:id', user_getProfile);
// edit profile
// router.put('/:id', user_editProfile);
// router.patch('/:id', user_editProfile);
// delete
// router.delete('/:id', user_delete);


export default router;
