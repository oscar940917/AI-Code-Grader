// /routes/api/questions.js
import express from 'express';

import CONFIG from '../../../config.js';
// import Users from '../../users.js';
import { auth, checkRole } from '../../auth.js';
import { Roles } from '../../users.js';

const router = express.Router();

/**
 * @typedef {Object} Question
 * @property {string} id    - ID
 * @property {string} tittle
 * @property {string} description
 */


// get questions' data
router.get('/:id', (req, res) => {  //auth,
  const id = req.params.id;
});

router.post('/admin/create', checkRole(Roles.Admin), (req, res) => {
  try {
    const {
      tittle,
      description,
    } = req.body;
    ; // database
    const data = {
      id: 0,
      tittle: '',
      description: '',
    };
  } catch (e) {
    return res.status(500).end();
  }
});

router.post('/admin/edit', checkRole(Roles.Admin), (req, res) => {
  const {
    //
  } = req.body;
  ;
});

router.post('/admin/delete', checkRole(Roles.Admin), (req, res) => {
  const {
    //
  } = req.body;
  ;
});


export default router;