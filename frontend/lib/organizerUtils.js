/**
 * Event organizer / invited_users may be string emails or objects from the API.
 */
export function organizerEntriesToEmails(organizer) {
  if (!organizer) return [];
  if (!Array.isArray(organizer)) return [];
  return organizer
    .map((entry) => {
      if (entry == null) return "";
      if (typeof entry === "string") return entry.trim();
      if (typeof entry === "object") {
        const o = entry;
        return String(
          o.email ?? o.user_email ?? o.username ?? "",
        ).trim();
      }
      return "";
    })
    .filter(Boolean);
}

export function organizerToCommaSeparated(organizer) {
  return organizerEntriesToEmails(organizer).join(", ");
}

/** Organizer may be string emails or objects { name, email, user_id, avatar_url, ... } */
export function normalizeOrganizerEntry(entry) {
  if (entry == null) {
    return {
      title: "Member",
      subtitle: "",
      avatarName: "",
      avatarEmail: "",
      avatarSrc: "",
    };
  }
  if (typeof entry === "string") {
    const email = entry.trim();
    const local = email.includes("@") ? email.split("@")[0] : email;
    return {
      title: local || "Member",
      subtitle: email,
      avatarName: "",
      avatarEmail: email,
      avatarSrc: "",
    };
  }
  if (typeof entry === "object") {
    const o = entry;
    const email = String(o.email ?? o.user_email ?? "").trim();
    const name = String(o.name ?? o.user_name ?? "").trim();
    const subtitle = email;
    const fromEmail =
      email && email.includes("@") ? email.split("@")[0] : email;
    const title = name || fromEmail || "Member";
    const avatarSrc = String(
      o.avatar_url ?? o.user_avatar_url ?? o.avatar ?? o.profile_photo ?? "",
    ).trim();
    return {
      title,
      subtitle,
      avatarName: name,
      avatarEmail: email,
      avatarSrc,
    };
  }
  return {
    title: "Member",
    subtitle: "",
    avatarName: "",
    avatarEmail: "",
    avatarSrc: "",
  };
}

/** Resolve organizer entry with workspace member profile (name + avatar). */
export function resolveOrganizerProfile(entry, membersByEmail) {
  const normalized = normalizeOrganizerEntry(entry);
  const emailKey = normalized.avatarEmail?.toLowerCase();
  const member = emailKey ? membersByEmail?.get(emailKey) : null;

  if (!member) {
    return {
      ...normalized,
      displayName: normalized.avatarName || normalized.title,
    };
  }

  const memberName = String(member.user_name ?? member.name ?? "").trim();
  const memberEmail = String(member.user_email ?? member.email ?? "").trim();
  const memberAvatar = String(
    member.user_avatar_url ?? member.avatar_url ?? "",
  ).trim();

  return {
    title: memberName || normalized.title,
    subtitle: memberEmail || normalized.subtitle,
    avatarName: memberName || normalized.avatarName,
    avatarEmail: memberEmail || normalized.avatarEmail,
    avatarSrc: memberAvatar || normalized.avatarSrc,
    displayName: memberName || normalized.title,
  };
}

export function buildMembersByEmail(members) {
  const map = new Map();
  if (!Array.isArray(members)) return map;
  for (const member of members) {
    const email = String(member.user_email ?? member.email ?? "")
      .trim()
      .toLowerCase();
    if (email) map.set(email, member);
  }
  return map;
}

export function buildMembersByName(members) {
  const map = new Map();
  if (!Array.isArray(members)) return map;
  for (const member of members) {
    const name = String(member.user_name ?? member.name ?? "")
      .trim()
      .toLowerCase();
    if (name && !map.has(name)) {
      map.set(name, member);
    }
  }
  return map;
}

/** Resolve activity actor avatar/name from API payload + workspace members. */
export function resolveActivityActor(activity, membersByEmail, membersByName) {
  const name = String(activity?.created_by ?? "").trim();
  const email = String(activity?.created_by_email ?? "")
    .trim()
    .toLowerCase();
  let avatarSrc = String(activity?.created_by_avatar_url ?? "").trim();
  let avatarEmail = String(activity?.created_by_email ?? "").trim();
  let avatarName = name;

  const member =
    (email && membersByEmail?.get(email)) ||
    (name && membersByName?.get(name.toLowerCase())) ||
    null;

  if (member) {
    avatarName =
      String(member.user_name ?? member.name ?? "").trim() || avatarName;
    avatarEmail =
      String(member.user_email ?? member.email ?? "").trim() || avatarEmail;
    avatarSrc =
      String(member.user_avatar_url ?? member.avatar_url ?? "").trim() ||
      avatarSrc;
  }

  return {
    displayName: avatarName || name,
    avatarName,
    avatarEmail,
    avatarSrc,
  };
}
