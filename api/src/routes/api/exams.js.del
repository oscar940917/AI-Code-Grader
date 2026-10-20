// /api/exams
import express from 'express';
import { randomUUID } from 'crypto';

import CONFIG from '../../../config.js';
import { auth, softAuth, checkRole } from '../../auth.js';

const router = express.Router();

//
async function getExam_by_id(req, res) {};


router.get('/:id', softAuth, getExam_by_id);

export default router;