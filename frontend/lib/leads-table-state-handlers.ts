export function toggleLeadsColumnState(
  prevVisibility: Record<string, boolean>,
  prevOrder: string[],
  columnId: string,
  checked: boolean,
) {
  const checkedBool = checked === true;
  const nextVisibility = {
    ...prevVisibility,
    [columnId]: checkedBool,
  };

  const baseOrder = Array.isArray(prevOrder) ? [...prevOrder] : [];
  const nextOrder = checkedBool
    ? baseOrder.includes(columnId)
      ? baseOrder
      : [...baseOrder, columnId]
    : baseOrder.filter((id) => id !== columnId);

  return { nextVisibility, nextOrder };
}

export function buildDefaultLeadsColumnState(columns: any[]) {
  const visibility = columns.reduce((acc, col) => {
    acc[col.id] = !!col.defaultVisible || !!col.alwaysVisible;
    return acc;
  }, {} as Record<string, boolean>);
  const order = columns.map((c) => c.id).filter((id) => visibility[id]);
  return { visibility, order };
}

export function buildAllVisibleLeadsColumnState(columns: any[]) {
  const visibility = columns.reduce((acc, col) => {
    acc[col.id] = true;
    return acc;
  }, {} as Record<string, boolean>);
  const order = columns.map((c) => c.id);
  return { visibility, order };
}

export function buildRequiredOnlyLeadsColumnState(columns: any[]) {
  const visibility = columns.reduce((acc, col) => {
    acc[col.id] = !!col.alwaysVisible;
    return acc;
  }, {} as Record<string, boolean>);
  const order = columns.map((c) => c.id).filter((id) => visibility[id]);
  return { visibility, order };
}
