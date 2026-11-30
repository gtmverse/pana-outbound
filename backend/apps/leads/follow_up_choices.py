"""Shared lead follow-up option slugs and labels."""

from __future__ import annotations

from datetime import timedelta

NEXT_ACTION_CHOICES: tuple[tuple[str, str], ...] = (
    ("email", "Email"),
    ("call", "Call"),
    ("whatsapp", "WhatsApp"),
    ("schedule_demo", "Schedule Demo"),
    ("meeting", "Meeting"),
    ("proposal", "Proposal"),
    ("no_action", "No Action"),
)

PREFERRED_CONTACT_METHOD_CHOICES: tuple[tuple[str, str], ...] = (
    ("email", "Email"),
    ("phone", "Phone"),
    ("whatsapp", "WhatsApp"),
    ("linkedin", "LinkedIn"),
)

FOLLOW_UP_REMINDER_CHOICES: tuple[tuple[str, str], ...] = (
    ("1_day_before", "1 day before"),
    ("1_hour_before", "1 hour before"),
    ("3_days_before", "3 days before"),
    ("none", "None"),
)

NEXT_ACTION_VALUES = frozenset(v for v, _ in NEXT_ACTION_CHOICES)
FOLLOW_UP_REMINDER_VALUES = frozenset(v for v, _ in FOLLOW_UP_REMINDER_CHOICES)

FOLLOW_UP_REMINDER_OFFSETS: dict[str, timedelta] = {
    "1_hour_before": timedelta(hours=1),
    "1_day_before": timedelta(days=1),
    "3_days_before": timedelta(days=3),
}

DETAILED_NEXT_ACTION_MAX_LENGTH = 300
