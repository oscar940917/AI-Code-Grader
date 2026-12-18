// app (HTTP service)
import cookieParser from 'cookie-parser';
import express from 'express';
import fs from 'fs';
import path from 'path';

import CONFIG from '../config.js';
import { auth, softAuth } from './auth.js';
import { Roles } from './users.js';


// app new, JSON (5mb limit to support rich HTML question descriptions and batch JSON imports)
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '5mb' }));
app.use(cookieParser());

// 原本組員的 public 網頁 (moved to /public so it wont hijack root /)
app.use('/public', express.static(path.join(CONFIG.PATH_ROOT, 'public')));

// frontend static assets served from root /assets so nested pages (/teacher/*, /student/exam/*) never break
const frontendRoot = path.resolve(CONFIG.PATH_ROOT, '../frontend');
app.use('/assets', express.static(path.join(frontendRoot, 'assets')));

// Clean URL page table: maps root-relative route -> { file, roles (null = public) }
const ALL_ROLES = Object.freeze([Roles.Admin, Roles.Member, Roles.TA]);
const TEACHER_AND_STUDENT = Object.freeze([Roles.Admin, Roles.Member]);
const ADMIN_ONLY = Object.freeze([Roles.Admin]);
const MEMBER_ONLY = Object.freeze([Roles.Member]);
const TA_ONLY = Object.freeze([Roles.TA]);

const PAGE_ROUTES = Object.freeze({
  // public & shared pages
  '/': { file: 'pages/landing.html', roles: null },
  '/login': { file: 'pages/auth/Login Interface.html', roles: null },
  '/register': { file: 'pages/auth/register.html', roles: null },
  '/home': { file: 'pages/legacy/home.html', roles: null },
  '/auth': { file: 'pages/legacy/auth.html', roles: null },
  '/profile': { file: 'pages/auth/profile.html', roles: ALL_ROLES },
  '/questions': { file: 'pages/student/question.html', roles: TEACHER_AND_STUDENT },
  '/exam/statistics': { file: 'pages/exam/exam_statistics.html', roles: TEACHER_AND_STUDENT },

  // teacher pages (/teacher/* & /teacher/exam/* & /teacher/questions/*)
  '/teacher/dashboard': { file: 'pages/teacher/teacher_dashboard.html', roles: ADMIN_ONLY },
  '/teacher/accounts': { file: 'pages/teacher/teacher_accounts.html', roles: ADMIN_ONLY },
  '/teacher/ai_lab': { file: 'pages/teacher/teacher_ai_lab.html', roles: ADMIN_ONLY },
  '/teacher/ai/review': { file: 'pages/teacher/teacher_ai_review.html', roles: ADMIN_ONLY },
  '/teacher/grades': { file: 'pages/teacher/teacher_analytics.html', roles: ADMIN_ONLY },
  '/teacher/exam/create': { file: 'pages/teacher/teacher_create_exam.html', roles: ADMIN_ONLY },
  '/teacher/exam/management': { file: 'pages/teacher/teacher_exam_management.html', roles: ADMIN_ONLY },
  '/teacher/expert/review': { file: 'pages/teacher/teacher_expert_review.html', roles: ADMIN_ONLY },
  '/teacher/grade/manage': { file: 'pages/teacher/teacher_grade_management.html', roles: ADMIN_ONLY },
  '/teacher/grading': { file: 'pages/teacher/teacher_grading.html', roles: ADMIN_ONLY },
  '/teacher/material_upload': { file: 'pages/teacher/teacher_material_upload.html', roles: ADMIN_ONLY },
  '/teacher/questions': { file: 'pages/teacher/teacher_practice.html', roles: ADMIN_ONLY },
  '/teacher/questions/create': { file: 'pages/teacher/question_create.html', roles: ADMIN_ONLY },
  '/teacher/questions/edit': { file: 'pages/teacher/question_edit.html', roles: ADMIN_ONLY },
  '/teacher/submissions': { file: 'pages/teacher/teacher_submissions.html', roles: ADMIN_ONLY },
  '/teacher/portal': { file: 'pages/legacy/teacher_portal.html', roles: ADMIN_ONLY },
  '/teacher/materials': { file: 'pages/legacy/teacher_materials.html', roles: ADMIN_ONLY },
  '/teacher/grading_select': { file: 'pages/legacy/teacher_grading_select.html', roles: ADMIN_ONLY },

  // student pages (/student/* & /student/exam/*)
  '/student/dashboard': { file: 'pages/student/student_dashboard.html', roles: MEMBER_ONLY },
  '/student/materials': { file: 'pages/student/student_materials.html', roles: MEMBER_ONLY },
  '/student/submissions': { file: 'pages/student/student_submissions.html', roles: MEMBER_ONLY },
  '/student/grades': { file: 'pages/student/student_grades.html', roles: MEMBER_ONLY },
  '/student/exam': { file: 'pages/student/student_exam_list.html', examFile: 'pages/exam/index.html', roles: MEMBER_ONLY },
  '/student/exam/entry': { file: 'pages/exam/exam_entry.html', roles: MEMBER_ONLY },
  '/student/exam/practice': { file: 'pages/exam/exam.html', roles: MEMBER_ONLY },

  // TA pages (/ta/*)
  '/ta/dashboard': { file: 'pages/ta/ta_dashboard.html', roles: TA_ONLY },
});

// serve Clean URL HTML pages directly on GET/HEAD with role guards (no /frontend prefix)
// handles root '/' as public landing page and strips trailing slashes (e.g. /teacher/grades/)
app.use((req, res, next) => {
  if (!['GET', 'HEAD'].includes(req.method)) return next();

  // strip trailing slash so /teacher/dashboard/ still matches /teacher/dashboard
  const cleanPath = req.path.length > 1 ? req.path.replace(/\/+$/, '') : req.path;
  if (!Object.hasOwn(PAGE_ROUTES, cleanPath)) {
    return next();
  }

  const route = PAGE_ROUTES[cleanPath];
  if (!route.roles) {
    return res.sendFile(route.file, { root: frontendRoot });
  }

  // protect role-specific pages with softAuth
  softAuth(req, res, (err) => {
    if (err) return next(err);
    if (!req.authed || !req.user) {
      const targetUrl = typeof req.originalUrl === 'string' && req.originalUrl.startsWith('/') && !req.originalUrl.startsWith('//')
        ? req.originalUrl
        : '';
      const loginUrl = targetUrl && targetUrl !== '/login'
        ? `/login?next=${encodeURIComponent(targetUrl)}`
        : '/login';
      return res.redirect(loginUrl);
    }
    if (!route.roles.includes(req.user.role)) {
      return res.status(403).send('Forbidden');
    }
    const hasExamQuery = typeof req.query?.exam === 'string' && req.query.exam.trim().length > 0;
    const targetFile = (route.examFile && hasExamQuery) ? route.examFile : route.file;
    return res.sendFile(targetFile, { root: frontendRoot });
  });
});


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

// proxy /api/grading/* to internal FastAPI (chatgpt-service) so browser clients never hit :8000 directly
const FASTAPI_BASE_URL = (process.env.FASTAPI_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
const FASTAPI_ORIGIN = new URL(FASTAPI_BASE_URL).origin;
const GRADING_PROXY_TIMEOUT_MS = Math.max(5000, Number(process.env.AI_TIMEOUT_MS) || 60000) + 5000;

app.use('/api/grading', auth, async (req, res) => {
  try {
    const targetUrl = new URL(req.originalUrl, FASTAPI_BASE_URL);
    if (targetUrl.origin !== FASTAPI_ORIGIN || !targetUrl.pathname.startsWith('/api/grading')) {
      return res.status(400).json({ detail: 'Invalid grading target path' });
    }

    const hasBody = !['GET', 'HEAD'].includes(req.method.toUpperCase());
    const upstreamRes = await fetch(targetUrl, {
      method: req.method,
      headers: {
        Accept: req.get('accept') || 'application/json',
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
      },
      body: hasBody ? JSON.stringify(req.body ?? {}) : undefined,
      signal: AbortSignal.timeout(GRADING_PROXY_TIMEOUT_MS),
    });

    const contentType = upstreamRes.headers.get('content-type');
    if (contentType) {
      res.setHeader('Content-Type', contentType);
    }
    const bodyBuffer = Buffer.from(await upstreamRes.arrayBuffer());
    return res.status(upstreamRes.status).send(bodyBuffer);
  } catch (err) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    console.error('[APP] /api/grading proxy error:', err?.message || err);
    return res.status(isTimeout ? 504 : 502).json({
      detail: isTimeout ? 'ChatGPT 評分服務逾時' : '無法連線至 ChatGPT 評分服務',
    });
  }
});

// errors
app.use((err, req, res, next) => {
  if (err?.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400 && 'body' in err)) {
    return res.status(400).json({
      success: false,
      code: 'INVALID_JSON',
      message: '請求內容格式錯誤，請確認 JSON 格式正確',
    });
  }
  if (err?.type === 'entity.too.large' || err?.status === 413) {
    return res.status(413).json({
      success: false,
      code: 'PAYLOAD_TOO_LARGE',
      message: '上傳資料大小超過限制',
    });
  }
  console.error("❌[APP]:", err.stack || err);

  return res.status(500).json({
    success: false,
    code: 'SERVER_ERROR',
    message: '系統發生未預期錯誤，請稍後再試',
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
