// app (HTTP service)
import cookieParser from 'cookie-parser';
import express from 'express';
import fs from 'fs';
import path from 'path';

import CONFIG from '../config.js';
import {softAuth} from './auth.js';


// app new, JSON
const app = express();
app.use(express.json());
app.use(cookieParser());

// 原本組員的 public 網頁
app.use(express.static(path.join(CONFIG.PATH_ROOT, 'public')));

// 新增：提供我們的 frontend 網頁
app.use('/frontend', (req, res, next) => {
  let page;
  try { page = decodeURIComponent(req.path).split('/').pop(); }
  catch { return res.sendStatus(400); }
  const publicPages = ['Login Interface.html', 'register.html', 'auth.html', 'home.html'];
  if (!page.toLowerCase().endsWith('.html') || publicPages.includes(page)) return next();
  softAuth(req, res, (err) => {
    if (err) return next(err);
    if (!req.authed || !req.user) return res.redirect('/frontend/Login%20Interface.html');
    const r = req.user.role;
    const teacher = page.startsWith('teacher_') || page === 'question_create.html';
    const student = page.startsWith('student_') || ['index.html','exam.html','exam_entry.html'].includes(page);
    if ((teacher && r !== 'admin') || (student && r !== 'member') || (page === 'ta_dashboard.html' && r !== 'ta') || (r === 'ta' && !['ta_dashboard.html','profile.html'].includes(page))) return res.status(403).send('Forbidden');
    next();
  });
});
app.use('/frontend', express.static(
  path.resolve(CONFIG.PATH_ROOT, '../frontend')
));

/*  // multi site using
app.use(cors({
  // origin: 'http://localhost:5173',
  credentials: true
}));
*/

/**
 * Register Routes | a recursive async function
 * @param {string} cPath fully path which point to routing file/folder currently
 * @param {string} rPath relativity path which start from CONFIG.PART_for ROUTES point to routing files, rPath w/o '/' at start
 * @returns {Promise<void>}
 */
async function registerRoutes(cPath, rPath = '') {
  if (!fs.existsSync(cPath)) return;
  const items = fs.readdirSync(cPath, { withFileTypes: true });

  for (const item of items) {
    if (item.isDirectory()) {
      // const routeName = item.name;
      // const dirURL = `${rPath}/${routeName}`;
      await registerRoutes(
        path.join(cPath, item.name),
        `${rPath}/${item.name}`
      );
    } else {  // is file type
      try {
        if (!item.name.endsWith('.js')) continue;
        const routeName = path.basename(item.name, '.js');
        const routePath = `${rPath}/${routeName}`;
        const fileURL = `${CONFIG.URL_ROUTES}${routePath}.js`;
        // console.log(`[APP]Route joining \`${routePath}\`...`);

        const module = await import(fileURL);

        // hang route
        app.use(routePath, module.default);

        // log
        console.log(`[APP]Route joined: \`${routePath}\``);
        // module.route_info in routes (add-on build-able)
      } catch (e) { console.error(e); }
    }
  }
};

// routes
await registerRoutes(CONFIG.PATH_ROUTES);

// errors
app.use((err, req, res, next) => {
  console.error("❌[APP]:", err.stack);

  res.status(500).json({
    error: 'Internal Server Error',
    message: 'Unknown Error Occurred, Please Contact The Admin'
  });
});

/**
 * app start
 */
function begin() {
  app.listen(CONFIG.PORT, () => {
    console.log(`[APP]🟢Service Started, http://localhost:${CONFIG.PORT}`);
  });
};


export default {
  app,
  begin
};


