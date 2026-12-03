"""OpenAI call for the reply agent: classify an inbound reply and draft an answer."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from apps.outbound.services.ai import AIError, _parse

__all__ = ["AIError", "ReplyDecision", "classify_and_draft"]

Intent = Literal[
    "interested",
    "meeting",
    "question",
    "objection",
    "referral",
    "not_interested",
    "unsubscribe",
    "out_of_office",
    "auto_reply",
    "other",
]


class ReplyDecision(BaseModel):
    intent: Intent
    confidence: int = Field(description="0-100: how sure you are about the intent.")
    summary: str = Field(description="One short sentence describing what the prospect said.")
    return_date: str | None = Field(
        default=None,
        description="For out_of_office: the ISO date (YYYY-MM-DD) they are back, if stated.",
    )
    referral_name: str = ""
    referral_email: str = ""
    reply_body: str = Field(
        default="",
        description="Plain-text answer to send. Empty for not_interested, unsubscribe, out_of_office, auto_reply.",
    )


SYSTEM = """You are the reply agent for a B2B outbound email campaign. A prospect replied to a cold email.
Classify the reply and, when an answer is appropriate, write it.

Intents:
- interested: positive, wants to learn more, asks for info or next steps.
- meeting: wants a call/demo, or proposes or accepts a specific time.
- question: asks a specific question without clear interest yet.
- objection: pushes back (price, timing, already has a tool) but has not said no outright.
- referral: points to someone else at their company.
- not_interested: declines.
- unsubscribe: asks to be removed or to stop emails.
- out_of_office: automatic away message.
- auto_reply: any other automatic message (ticket confirmations, mailbox notices).
- other: anything else.

Writing the reply (reply_body):
- Plain text, 2-5 short sentences, no subject line, no signature block beyond a first name if the sender's name is given.
- Match the seller's tone. Sound like a person, not a marketing email.
- Use ONLY the facts in the seller profile. Never invent features, customers, numbers, prices, discounts or availability.
  If they ask something the profile does not answer, say you'll confirm and suggest a short call.
- interested / question / meeting: if a booking link is given, include it once. If the prospect proposed a specific
  time, accept it and say a calendar invite will follow (do not include the booking link then).
- objection / referral: write a polite, low-pressure answer (it will be reviewed by a human before sending).
- not_interested / unsubscribe / out_of_office / auto_reply: reply_body must be empty.
- Write in the same language the prospect used."""


def classify_and_draft(
    *,
    profile: dict,
    booking_url: str,
    sender_name: str,
    prospect: dict,
    thread: list[dict],
    reply_subject: str,
    reply_text: str,
) -> ReplyDecision:
    from apps.outbound.services import sandbox

    if sandbox.ai_enabled():
        return sandbox.classify_reply(
            reply_text=reply_text, booking_url=booking_url, prospect=prospect, sender_name=sender_name
        )
    lines = [
        "<seller_profile>",
        *(f"{k}: {v}" for k, v in profile.items() if v),
        "</seller_profile>",
        f"<booking_link>{booking_url or 'none'}</booking_link>",
        f"<sender_name>{sender_name or ''}</sender_name>",
        "<prospect>",
        *(f"{k}: {v}" for k, v in prospect.items() if v),
        "</prospect>",
        "<thread_so_far>",
    ]
    for msg in thread[-8:]:
        lines.append(f"[{msg['direction']}] {msg.get('subject') or ''}\n{(msg.get('body') or '')[:2000]}")
        lines.append("---")
    lines += [
        "</thread_so_far>",
        "<new_reply>",
        f"Subject: {reply_subject}",
        reply_text[:6000],
        "</new_reply>",
    ]
    decision = _parse(
        ReplyDecision,
        system=SYSTEM,
        prompt="\n".join(lines),
        effort="low",
        max_tokens=4000,
    )
    decision.confidence = max(0, min(100, int(decision.confidence or 0)))
    return decision
