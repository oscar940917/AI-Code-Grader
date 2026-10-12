// /routes/api/textbooks.js
import express from 'express';

import CONFIG from '../../../config.js';
// import Users from '../../users.js';
import { auth, checkRole } from '../../auth.js';

const router = express.Router();


// get textbooks' data
router.get('/:id', (req, res) => {
  const id = req.params.id;
  // fetch from DB => res
  // 教材
});


export default router;