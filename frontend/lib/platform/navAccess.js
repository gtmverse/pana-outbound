export const ROLE_RANK = { viewer: 1, editor: 2, admin: 3 };

export function canAccess(role, minRole) {
  if (!minRole) return true;
  return (ROLE_RANK[role] || 0) >= (ROLE_RANK[minRole] || 99);
}
