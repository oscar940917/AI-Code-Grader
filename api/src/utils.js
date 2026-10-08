// utils.js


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

export default {
  getT_YYYYMMDD_hhmmss,
  getT_YYYYMMDD_hhmm,
  getT_YYYYMMDD,
  getT_hhmm,
};