// /api/v1/users.js
// users
import express from 'express';
// import jwt from 'jsonwebtoken';

import CONFIG from '../../../../config.js';
import Users from '../../../users.js';
import { auth } from '../../../auth.js';

const router = express.Router();



async function user_getProfile(req, res) {
  const id = Number.parseInt(req.params?.id ?? req.user?.id);

  // permissions check
  if (
    (id != req.user?.id)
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
  const data = req.user;

  return res.status(200).json(data);
};

async function user_signup(req, res) {};

async function user_editProfile(req, res) {};



// ==== ==== NONE auth ==== ====
// signin
// router.post('/', user_signup);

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