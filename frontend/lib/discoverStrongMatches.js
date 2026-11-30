/** How many directory rows are strong enough to skip an automatic AI search. */
export function strongCount(dirRes) {
  if (dirRes && Object.prototype.hasOwnProperty.call(dirRes, "strong_count")) {
    const count = Number(dirRes.strong_count);
    if (Number.isFinite(count)) return Math.max(0, count);
  }
  const rows = Array.isArray(dirRes?.results) ? dirRes.results : [];
  return rows.filter((row) => row && row.strong === true).length;
}

/** Keep API order inside each group. Non-directory rows stay in `related` only if passed in. */
export function splitStrongRelated(rows) {
  const strong = [];
  const related = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    if (row && row.strong === true) strong.push(row);
    else related.push(row);
  }
  return { strong, related };
}
