// /routes/api/questions.js
import cookieParser from 'cookie-parser';
import express from 'express';

import CONFIG from '../../../config.js';
// import Users from '../../users.js';
import { auth, checkRole } from '../../auth.js';

const router = express.Router();
router.use(express.json());
router.use(cookieParser());

/**
 * @typedef {Object} Question
 * @property {string} id    - ID
 * @property {string} tittle
 * @property {string} description
 */


// get questions' data
router.get('/:id', (req, res) => {
  const id = req.params.id;
});


export default router;