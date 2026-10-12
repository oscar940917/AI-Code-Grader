import express from 'express';

import CONFIG from '../../../config.js';

const router = express.Router();


router.get('/', (req, res) => res.json({
  message: 'test done',
  pong: 'pong'
}));

export default router;