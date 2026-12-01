// /api/ping
import express from 'express';

import CONFIG from '../../../../config.js';
import { auth, softAuth, checkRole } from '../../../auth.js';

const router = express.Router();


router.get('/', softAuth, (req, res) => {
  if (req.authed) {
    res.json({
      message: 'Pong! with authed',
      pong: 'pong'
    });
  } else {
    res.json({
      message: 'Pong! WITH OUT authed',
      pong: 'pong'
    });
  }
});

export default router;