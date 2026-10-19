// /api/users.js
import express from 'express';
// import jwt from 'jsonwebtoken';

import CONFIG from '../../../../config.js';
import Users from '../../../users.js';
import { auth } from '../../../auth.js';

const router = express.Router();



async function user_getProfile(req, res) {
  const id = Number.parseInt(req.params?.id ?? req.user?.id);

  // permissions check
};

async function user_signin(req, res) {};

async function user_editProfile() {};


// profile
router.get('/', auth, user_getProfile);
router.get('/:id', auth, user_getProfile);
// signin
// router.post('/', auth, user_signin);
// edit profile
// router.put('/:id', auth, user_editProfile);
// router.patch('/:id', auth, user_editProfile);


export default router;