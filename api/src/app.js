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
// Frontend source folders are organized by role; retain existing public URLs.
const frontendRoot = path.resolve(CONFIG.PATH_ROOT, '../frontend');
const frontendAliases = Object.freeze({
    "auth.html": "pages/legacy/auth.html",
    "exam.html": "pages/exam/exam.html",
    "exam_entry.html": "pages/exam/exam_entry.html",
    "exam_statistics.html": "pages/exam/exam_statistics.html",
    "home.html": "pages/legacy/home.html",
    "index.html": "pages/exam/index.html",
    "Login Interface.html": "pages/auth/Login Interface.html",
    "materials.js": "assets/js/common/materials.js",
    "navigation.css": "assets/css/common/navigation.css",
    "navigation.js": "assets/js/common/navigation.js",
    "portal.css": "assets/css/common/portal.css",
    "portal.js": "assets/js/common/portal.js",
    "profile.html": "pages/auth/profile.html",
    "question.html": "pages/student/question.html",
    "question_create.html": "pages/teacher/question_create.html",
    "register.html": "pages/auth/register.html",
    "shared.js": "assets/js/common/shared.js",
    "student_dashboard.html": "pages/student/student_dashboard.html",
    "student_materials.html": "pages/student/student_materials.html",
    "student_results.html": "pages/student/student_results.html",
    "ta_dashboard.html": "pages/ta/ta_dashboard.html",
    "teacher_accounts.html": "pages/teacher/teacher_accounts.html",
    "teacher_ai_lab.html": "pages/teacher/teacher_ai_lab.html",
    "teacher_analytics.html": "pages/teacher/teacher_analytics.html",
    "teacher_create_exam.html": "pages/teacher/teacher_create_exam.html",
    "teacher_dashboard.html": "pages/teacher/teacher_dashboard.html",
    "teacher_exam_management.html": "pages/teacher/teacher_exam_management.html",
    "teacher_exam_view.css": "assets/css/common/teacher_exam_view.css",
    "teacher_expert_review.html": "pages/teacher/teacher_expert_review.html",
    "teacher_grade_management.html": "pages/teacher/teacher_grade_management.html",
    "teacher_grading.html": "pages/teacher/teacher_grading.html",
    "teacher_grading_select.html": "pages/legacy/teacher_grading_select.html",
    "teacher_materials.html": "pages/legacy/teacher_materials.html",
    "teacher_material_table.js": "assets/js/common/teacher_material_table.js",
    "teacher_material_upload.html": "pages/teacher/teacher_material_upload.html",
    "teacher_portal.html": "pages/legacy/teacher_portal.html",
    "teacher_practice.html": "pages/teacher/teacher_practice.html",
    "teacher_submissions.html": "pages/teacher/teacher_submissions.html",
    "theme.css": "assets/css/common/theme.css",
    "theme.js": "assets/js/common/theme.js"
});
const frontendPages = new Map(Object.entries(frontendAliases)
    .filter(([name]) => name.endsWith('.html'))
    .map(([name, target]) => [target, name]));

app.use('/frontend', (req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method)) return next();
    let requested;
    try {
        requested = decodeURIComponent(req.path).replace(/^\/+/, '');
    } catch {
        return res.sendStatus(400);
    }
    const canonical = frontendPages.get(requested);
    if (canonical) {
        const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
        return res.redirect('/frontend/' + encodeURIComponent(canonical) + query);
    }
    if (Object.hasOwn(frontendAliases, requested)) {
        return res.sendFile(frontendAliases[requested], { root: frontendRoot });
    }
    next();
});
app.use('/frontend/assets', express.static(path.join(frontendRoot, 'assets')));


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
