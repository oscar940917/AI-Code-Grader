// /api/v1/jobs.js
// async jobs | type REQUIRED
import express from 'express';
// import { z } from 'zod';
// import jwt from 'jsonwebtoken';

import CONFIG from '../../../../config.js';
import Users from '../../../users.js';
import { auth } from '../../../auth.js';
// import { UserError, ErrorsCodes } from '../../../errors.js';

const router = express.Router();

export default router;