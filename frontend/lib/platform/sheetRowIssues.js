/** Group bulk-sync row_errors and row_warnings for one spreadsheet row. */
export function issuesForRow(index, errors = [], warnings = [], rowId = null) {
  const pick = (rows) =>
    (Array.isArray(rows) ? rows : [])
      .filter((row) => {
        if (!row) return false;
        if (rowId && row.row_id) return String(row.row_id) === String(rowId);
        return row.index === index;
      })
      .map((row) => row.message)
      .filter(Boolean);
  return { errors: pick(errors), warnings: pick(warnings) };
}

export function stampRowIssues(rows, creates = [], updates = []) {
  return (Array.isArray(rows) ? rows : []).map((item) => {
    const source = item && item.action === "create" ? creates : updates;
    const row = source[item && item.index];
    if (!row || !row.id) return item;
    return { ...item, row_id: row.id };
  });
}
