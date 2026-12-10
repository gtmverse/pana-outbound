from copy import deepcopy

# ─── Workspace roles ─────────────────────────────────────────────────────────
# Three fixed roles. Every area exposes the same four actions:
# read, create, edit, delete.
#
#   admin   everything, including mailboxes, plan & credits, members, deleting data
#   member  runs outbound day to day: segments, prospects, replies, meetings,
#           pausing the team. No billing, mailboxes, agent settings or members.
#   viewer  sees everything, changes nothing
#
# The legacy keys ('event', 'lead', 'demo', 'email_campaign', 'event_scoped')
# still guard the older lead/meeting/template endpoints, so each role sets them
# to match its outbound access.

ROLES = ("admin", "member", "viewer")

ROLE_LABELS = {"admin": "Admin", "member": "Member", "viewer": "Viewer"}

ROLE_DESCRIPTIONS = {
    "admin": "Full access, including mailboxes, plan & credits, agent settings and members.",
    "member": "Runs outbound day to day: segments, prospects, replies and meetings.",
    "viewer": "Can see everything, but can't change anything.",
}

# Roles from the events product, mapped onto the new ones.
LEGACY_ROLE_MAP = {
    "event_manager": "member",
    "sales_rep": "member",
    "finance": "viewer",
}

# Outbound areas, in the order the permissions screen shows them.
AREAS = {
    "segments": "Segments, targeting and the agent team (create, pause, resume)",
    "prospects": "Prospects and companies",
    "replies": "Replies and sending emails",
    "meetings": "Meetings",
    "agent": "Agent behaviour and company profile",
    "mailboxes": "Mailboxes and sending domains",
    "billing": "Plan and credits",
    "members": "Members and invitations",
}

ACTIONS = ("read", "create", "edit", "delete")
LEGACY_MODULES = ("event", "lead", "demo", "email_campaign")
LEGACY_SCOPED = ("leads", "tasks", "assets")


def _perm(read=False, create=False, edit=False, delete=False) -> dict:
    return {"read": read, "create": create, "edit": edit, "delete": delete}


ALL = _perm(True, True, True, True)
WORK = _perm(True, True, True, False)  # everything except delete
READ = _perm(True)
NONE = _perm()


def _role(areas: dict, legacy: dict) -> dict:
    perms = {area: deepcopy(areas.get(area, NONE)) for area in AREAS}
    for module in LEGACY_MODULES:
        perms[module] = deepcopy(legacy)
    perms["event_scoped"] = {m: deepcopy(legacy) for m in LEGACY_SCOPED}
    return perms


ROLE_PRESETS = {
    "admin": _role({area: ALL for area in AREAS}, ALL),
    "member": _role(
        {
            "segments": WORK,
            "prospects": WORK,
            "replies": WORK,
            "meetings": WORK,
            "agent": READ,
            "mailboxes": READ,
            "billing": READ,
            "members": READ,
        },
        WORK,
    ),
    "viewer": _role({area: READ for area in AREAS}, READ),
}

PERMISSION_TEMPLATE = _role({}, NONE)


def normalize_role(role_name: str) -> str:
    """The new role a stored role name means (legacy names included)."""
    role = (role_name or "viewer").strip().lower().replace(" ", "_")
    role = LEGACY_ROLE_MAP.get(role, role)
    return role if role in ROLE_PRESETS else "viewer"


# Kept for older imports.
_normalize = normalize_role


def get_default_permissions_for_role(role_name: str) -> dict:
    return deepcopy(ROLE_PRESETS[normalize_role(role_name)])


def get_permission_template() -> dict:
    return deepcopy(PERMISSION_TEMPLATE)
