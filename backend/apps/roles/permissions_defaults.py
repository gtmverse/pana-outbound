from copy import deepcopy

# ─── Simplified permission template ──────────────────────────────────────────
# Each module only exposes 4 generic actions: read, create, edit, delete.
# event_scoped covers the sub-modules available inside a specific event.

PERMISSION_TEMPLATE = {
    'event': {
        'read':   False,
        'create': False,
        'edit':   False,
        'delete': False,
    },
    'lead': {
        'read':   False,
        'create': False,
        'edit':   False,
        'delete': False,
    },
    'demo': {
        'read':   False,
        'create': False,
        'edit':   False,
        'delete': False,
    },
    'expense': {
        'read':   False,
        'create': False,
        'edit':   False,
        'delete': False,
    },
    'budget': {
        'read':   False,
        'create': False,
        'edit':   False,
        'delete': False,
    },
    'email_campaign': {
        'read':   False,
        'create': False,
        'edit':   False,
        'delete': False,
    },
    'event_scoped': {
        'leads': {
            'read':   False,
            'create': False,
            'edit':   False,
            'delete': False,
        },
        'expenses': {
            'read':   False,
            'create': False,
            'edit':   False,
            'delete': False,
        },
        'tasks': {
            'read':   False,
            'create': False,
            'edit':   False,
            'delete': False,
        },
        'assets': {
            'read':   False,
            'create': False,
            'edit':   False,
            'delete': False,
        },
    },
}


def _normalize(role_name: str) -> str:
    return (role_name or 'viewer').strip().lower().replace(' ', '_')


ROLE_PRESETS = {
    'admin': {
        'event': {'read': True, 'create': True, 'edit': True, 'delete': True},
        'lead': {'read': True, 'create': True, 'edit': True, 'delete': True},
        'demo': {'read': True, 'create': True, 'edit': True, 'delete': True},
        'expense': {'read': True, 'create': True, 'edit': True, 'delete': True},
        'budget': {'read': True, 'create': True, 'edit': True, 'delete': True},
        'email_campaign': {'read': True, 'create': True, 'edit': True, 'delete': True},
        'event_scoped': {
            'leads': {'read': True, 'create': True, 'edit': True, 'delete': True},
            'expenses': {'read': True, 'create': True, 'edit': True, 'delete': True},
            'tasks': {'read': True, 'create': True, 'edit': True, 'delete': True},
            'assets': {'read': True, 'create': True, 'edit': True, 'delete': True},
        },
    },
    'viewer': {
        'event': {'read': True, 'create': False, 'edit': False, 'delete': False},
        'lead': {'read': False, 'create': False, 'edit': False, 'delete': False},
        'demo': {'read': False, 'create': False, 'edit': False, 'delete': False},
        'expense': {'read': False, 'create': False, 'edit': False, 'delete': False},
        'budget': {'read': False, 'create': False, 'edit': False, 'delete': False},
        'event_scoped': {
            'leads': {'read': False, 'create': False, 'edit': False, 'delete': False},
            'expenses': {'read': False, 'create': False, 'edit': False, 'delete': False},
            'tasks': {'read': False, 'create': False, 'edit': False, 'delete': False},
            'assets': {'read': False, 'create': False, 'edit': False, 'delete': False},
        },
    },
    'sales_rep': {
        'event': {'read': True, 'create': False, 'edit': False, 'delete': False},
        'lead': {'read': True, 'create': True, 'edit': True, 'delete': False},
        'demo': {'read': True, 'create': True, 'edit': True, 'delete': False},
        'expense': {'read': True, 'create': True, 'edit': False, 'delete': False},
        'budget': {'read': False, 'create': False, 'edit': False, 'delete': False},
        'event_scoped': {
            'leads': {'read': True, 'create': True, 'edit': True, 'delete': False},
            'expenses': {'read': True, 'create': True, 'edit': False, 'delete': False},
            'tasks': {'read': False, 'create': False, 'edit': False, 'delete': False},
            'assets': {'read': False, 'create': False, 'edit': False, 'delete': False},
        },
    },
    'event_manager': {
        'event': {'read': True, 'create': True, 'edit': True, 'delete': False},
        'lead': {'read': True, 'create': True, 'edit': True, 'delete': False},
        'demo': {'read': True, 'create': True, 'edit': True, 'delete': False},
        'expense': {'read': True, 'create': True, 'edit': True, 'delete': False},
        'budget': {'read': True, 'create': True, 'edit': True, 'delete': False},
        'email_campaign': {'read': True, 'create': True, 'edit': True, 'delete': False},
        'event_scoped': {
            'leads': {'read': True, 'create': True, 'edit': True, 'delete': False},
            'expenses': {'read': True, 'create': True, 'edit': True, 'delete': False},
            'tasks': {'read': True, 'create': True, 'edit': True, 'delete': False},
            'assets': {'read': True, 'create': True, 'edit': True, 'delete': False},
        },
    },
    'finance': {
        'event': {'read': True, 'create': False, 'edit': False, 'delete': False},
        'lead': {'read': False, 'create': False, 'edit': False, 'delete': False},
        'demo': {'read': False, 'create': False, 'edit': False, 'delete': False},
        'expense': {'read': True, 'create': True, 'edit': True, 'delete': True},
        'budget': {'read': True, 'create': True, 'edit': True, 'delete': True},
        'event_scoped': {
            'leads': {'read': False, 'create': False, 'edit': False, 'delete': False},
            'expenses': {'read': True, 'create': True, 'edit': True, 'delete': True},
            'tasks': {'read': False, 'create': False, 'edit': False, 'delete': False},
            'assets': {'read': False, 'create': False, 'edit': False, 'delete': False},
        },
    },
}


def get_default_permissions_for_role(role_name: str) -> dict:
    role = _normalize(role_name)
    return deepcopy(ROLE_PRESETS.get(role, ROLE_PRESETS['viewer']))


def get_permission_template() -> dict:
    return deepcopy(PERMISSION_TEMPLATE)
