import dotenv from 'dotenv';
import path from 'path';
import url from 'url';

// Load unified root .env for local execution (does not override container-injected env vars)
dotenv.config({ path: path.resolve(import.meta.dirname, '../.env'), quiet: true });

// constant
export const IS_IN_DEV = process.env.NODE_ENV !== 'production';

// Port
export const PORT = 3000;

// Path
export const PATH_ROOT         = path.resolve(import.meta.dirname);
export const PATH_LOG          = path.resolve(PATH_ROOT, ".logs");
export const PATH_ROOT_LOGS    = path.resolve(PATH_ROOT, "../.logs");
export const PATH_SANDBOX_LOGS = path.resolve(PATH_ROOT, "../.logs");
export const PATH_SANDBOX      = path.resolve(PATH_ROOT, "sandbox");
export const PATH_ROUTES  = path.resolve(PATH_ROOT, "src/routes");
export const PATH_SQL       = path.resolve(PATH_ROOT, "sql");
export const PATH_SBM             = path.resolve(PATH_ROOT, '../data/submissions');
export const PATH_MATERIALS       = path.resolve(PATH_ROOT, '../data/materials/files');
export const PATH_QUESTION_ASSETS = path.resolve(PATH_ROOT, '../data/questions/assets');

// URL
export const URL_ROUTES   = url.pathToFileURL(PATH_ROUTES).href;


export default {
  // constant
  IS_IN_DEV,
  // Port
  PORT,

  // Path
  PATH_ROOT,
  PATH_LOG,
  PATH_ROOT_LOGS,
  PATH_SANDBOX_LOGS,
  PATH_SANDBOX,
  PATH_ROUTES,
  PATH_SQL,
  PATH_SBM,
  PATH_MATERIALS,
  PATH_QUESTION_ASSETS,

  // URL
  URL_ROUTES,
};