import path from 'path';


// Path
export const PATH_ROOT = path.resolve(import.meta.dirname);
export const PATH_LOG = path.resolve(PATH_ROOT, ".logs");
export const PATH_SANDBOX = path.resolve(PATH_ROOT, "sandbox");

// Port
export const PORT = 3000;

export default {
  // Path
  PATH_ROOT,
  PATH_LOG,
  PATH_SANDBOX,

  // Port
  PORT,
};