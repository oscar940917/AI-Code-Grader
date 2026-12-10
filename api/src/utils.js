// utils.js



// Time | Date

// returns (String) YYYYMMDD
export function getT_YYYYMMDD(now = new Date()) {
  const YYYY = now.getFullYear();
  // getMonth() is zero-based
  const MM = String(now.getMonth() + 1).padStart(2, '0');
  const DD = String(now.getDate()).padStart(2, '0');
  // const hh = String(now.getHours()).padStart(2, '0');
  // const mm = String(now.getMinutes()).padStart(2, '0');

  return `${YYYY}${MM}${DD}`;
}

// returns (String) hhmm
export function getT_hhmm(now = new Date()) {
  const YYYY = now.getFullYear();
  // getMonth() is zero-based
  // const MM = String(now.getMonth() + 1).padStart(2, '0');
  // const DD = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');

  return `${hh}${mm}`;
}


// returns (String) YYYYMMDD-hhmm
export function getT_YYYYMMDD_hhmm(now = new Date()) {
  const YYYY = now.getFullYear();
  // getMonth() is zero-based
  const MM = String(now.getMonth() + 1).padStart(2, '0');
  const DD = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');

  return `${YYYY}${MM}${DD}-${hh}${mm}`;
}

// returns (String) YYYYMMDD-hhmmss
export function getT_YYYYMMDD_hhmmss(now = new Date()) {
  const YYYY = now.getFullYear();
  // getMonth() is zero-based
  const MM = String(now.getMonth() + 1).padStart(2, '0');
  const DD = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getMinutes()).padStart(2, '0');

  return `${YYYY}${MM}${DD}-${hh}${mm}${ss}`;
}

// returns (String) YYYYMMDD-hhmmss-mls
export function getT_YYYYMMDD_hhmmss_mls(now = new Date()) {
  const YYYY = now.getFullYear();
  // getMonth() is zero-based
  const MM = String(now.getMonth() + 1    ).padStart(2, '0');
  const DD = String(now.getDate()         ).padStart(2, '0');
  const hh = String(now.getHours()        ).padStart(2, '0');
  const mm = String(now.getMinutes()      ).padStart(2, '0');
  const ss = String(now.getMinutes()      ).padStart(2, '0');
  const ms = String(now.getMilliseconds() ).padStart(3, '0');

  return `${YYYY}${MM}${DD}-${hh}${mm}${ss}-${ms}`;
}


// Filter

/**
 * get the allowed filename
 * only allow English alphabet and numbers, '.', '_' and '-',
 * maximum length default is 36
 * @param {string} filename File Name
 * @param {number} [max=36] Maximum Length output
 * @returns {string} new filename
 */
export function getFilename(filename, max = 36) {
  // \u4e00-\u9fa5 - Basic Chinese word // NOT using
  // a-zA-Z0-9     - English alphabet
  // _\-\.         -
  // [^...]        - not
  // g             - global
  const str = filename?.replaceAll(/[^a-zA-Z0-9_\-]/g, '')?.toLowerCase() ?? '';
  if (str.length > max)
    return str.slice(0, max);
  else
    return str;
};


/**
 * cleanSQL
 * @param {string} rawSQL SQL CMD
 * @returns {string} SQL CMD w/o comment
 */
export function cleanSQL(rawSQL) {
  const regex = /("(?:[^"\\]|\\.)*")|('(?:[^'\\]|\\.)*')|(\/\*[\s\S]*?\*\/)|(--.*$)/gm;
  // "(^[",\], \*...)" | .."->' | /*...*/ | --...

  return rawSQL.replace(regex, (
    match, doubleString, singleString, blockComment, lineComment
  ) => {
    if (doubleString || singleString) return match;
    else return '';
  }).trim();
};


/**
 * cleanCPP
 * @param {string} rawCPP CPP code
 * @returns {string} CPP code w/o comment
 */
export function cleanCPP(rawCPP) {
  const regex = /("(?:[^"\\]|\\.)*")|('(?:[^'\\]|\\.)*')|(\/\*[\s\S]*?\*\/)|(\/\/.*$)/gm;
  // "(^[",\], \*...)" | .."->' | /*...*/ | //...

  return rawCPP.replace(regex, (
    match, doubleString, singleString, blockComment, lineComment
  ) => {
    if (doubleString || singleString) return match;
    else return '';
  }).trim();
};

// standard RFC 4122 UUID format check for API route params
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * isValidUUID
 * @param {any} value candidate string
 * @returns {boolean}
 */
export function isValidUUID(value) {
  return typeof value === 'string' && UUID_REGEX.test(value);
};

export default {
  // Time | Date
  getT_YYYYMMDD_hhmmss_mls,
  getT_YYYYMMDD_hhmmss,
  getT_YYYYMMDD_hhmm,
  getT_YYYYMMDD,
  getT_hhmm,

  // Filter
  getFilename,
  cleanSQL,
  cleanCPP,
  isValidUUID,
};