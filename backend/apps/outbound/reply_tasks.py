"""Celery tasks for the reply agent."""

from __future__ import annotations

from celery import shared_task


@shared_task(name="apps.outbound.reply_tasks.triage_reply", time_limit=300, soft_time_limit=270)
def triage_reply(reply_id: str) -> dict:
    from apps.outbound.services.reply_agent import triage_reply as run

    triage = run(reply_id)
    if not triage:
        return {"status": "not_found"}
    return {"status": "ok", "intent": triage.intent, "action": triage.action}


@shared_task(name="apps.outbound.reply_tasks.resume_out_of_office")
def resume_out_of_office() -> dict:
    from apps.outbound.services.reply_agent import resume_out_of_office as run

    return run()
