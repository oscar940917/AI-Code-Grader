// /api/ping
import express from 'express';

import CONFIG from '../../../../config.js';
import { auth, softAuth, checkRole } from '../../../auth.js';

const router = express.Router();


router.get('/', softAuth, (req, res) => {
  if (req.authed) {
    res.json({
      message: 'test done(w/ auth)',
      pong: 'pong'
    });
  } else {
    res.json({
      message: 'done test (w/o auth)',
      pong: 'pong'
    });
  }
});

export default router;