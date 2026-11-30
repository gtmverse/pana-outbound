/** GET /users/ payload shape (MeSerializer). */
export type MeProfileResponse = {
  user?: { id?: string | number } | null;
};

/** Stable user id from getMe() — never use top-level `me.id` (undefined). */
export function getMeUserId(
  me: MeProfileResponse | null | undefined,
): string | null {
  const id = me?.user?.id;
  if (id == null || id === "") return null;
  return String(id);
}
