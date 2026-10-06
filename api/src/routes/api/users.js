import express from 'express';

import CONFIG from '../../../config.js';

const router = express.Router();


router.post('/login', (req, res) => {
  /*
  {
    username,
    password,
  }
  */
  res.json({
    message: 'test done'
  });
});

router.post('auth');

export default router;