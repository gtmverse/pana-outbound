"""Shared helpers for note-mention notification handlers."""


def format_mentioned_names(users) -> str:
    """Name the mentioned users for shared-channel copy.

    In-app notifications are per-recipient, so "mentioned you" reads correctly
    there. Slack/Teams post once into a shared channel, where "you" would point
    at whoever happens to be reading — those titles name the users instead.
    """
    names = []
    for user in users:
        name = (user.name or user.email or '').strip()
        if name:
            names.append(name)

    if not names:
        return 'someone'
    if len(names) == 1:
        return names[0]
    if len(names) == 2:
        return f'{names[0]} and {names[1]}'
    return f'{", ".join(names[:-1])} and {names[-1]}'
