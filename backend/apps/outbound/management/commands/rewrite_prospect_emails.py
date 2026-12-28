"""Have Quill write personal emails for prospects already in a sequence.

    python manage.py rewrite_prospect_emails --dry-run       # who would be rewritten
    python manage.py rewrite_prospect_emails [--workspace <id>] [--limit N] [--force]

Only active enrollments are touched, and only the steps not sent yet: Quill is
shown what the person already received so the follow-ups stay consistent.
Each rewrite is charged like a new prospect's emails (one AI personalisation).
Skips people who already have personal emails unless --force.
"""

from __future__ import annotations

import re
from collections import Counter
from html import unescape

from django.core.management.base import BaseCommand

from apps.email_campaigns.models import EmailSendLog, EnrollmentStatus, SendLogStatus, SequenceEnrollment
from apps.email_campaigns.services.template_render import render_email_content, step_content_for_lead
from apps.outbound.models import ApolloPersonCache, AutopilotCampaign, CampaignLead, CompanyProfile
from apps.outbound.services import autopilot, credits
from apps.outbound.services.campaign_builder import profile_payload


def _text(html: str) -> str:
    text = re.sub(r"</p>\s*<p[^>]*>", "\n\n", html or "")
    text = re.sub(r"<br\s*/?>", "\n", text)
    return unescape(re.sub(r"<[^>]+>", "", text)).strip()


def _facts(cl: CampaignLead, profile: dict) -> dict:
    row = ApolloPersonCache.objects.filter(apollo_id=cl.apollo_person_id).first() if cl.apollo_person_id else None
    lead = cl.lead
    if row and isinstance(row.data, dict):
        facts = autopilot.prospect_facts(row.data)
        org = row.data.get("organization") or {}
    else:
        facts = {
            "name": " ".join(x for x in (lead.first_name, lead.last_name) if x),
            "title": lead.job_title,
            "company": lead.company,
        }
        org = {}
    return autopilot.with_research(
        facts, getattr(lead, "account", None), profile, org=org, campaign=cl.campaign, lead=lead
    )


def _has_personal_emails(lead, sequence_id) -> bool:
    emails = ((lead.raw_payload or {}).get("outbound") or {}).get("emails") or {}
    return emails.get("sequence_id") == str(sequence_id) and bool(emails.get("steps"))


class Command(BaseCommand):
    help = "Write personal emails (unsent steps only) for prospects already enrolled by autopilot."

    def add_arguments(self, parser):
        parser.add_argument("--workspace", help="Only this workspace id.")
        parser.add_argument("--limit", type=int, default=0, help="Stop after this many prospects.")
        parser.add_argument("--force", action="store_true", help="Rewrite people who already have personal emails.")
        parser.add_argument("--dry-run", action="store_true", help="List who would be rewritten; no AI, no credits.")

    def handle(self, *args, **opts):
        counts: Counter = Counter()
        campaigns = AutopilotCampaign.objects.exclude(email_sequence=None).select_related("email_sequence")
        if opts.get("workspace"):
            campaigns = campaigns.filter(workspace_id=opts["workspace"])

        for campaign in campaigns:
            profile = profile_payload(CompanyProfile.objects.filter(workspace_id=campaign.workspace_id).first())
            steps = list(campaign.email_sequence.steps.order_by("step_order"))
            if not steps:
                continue
            rows = CampaignLead.objects.filter(campaign=campaign, lead__isnull=False).select_related("lead")
            for cl in rows:
                if opts["limit"] and counts["rewritten"] + counts["would_rewrite"] >= opts["limit"]:
                    break
                lead = cl.lead
                enrollment = SequenceEnrollment.objects.filter(
                    lead=lead, sequence=campaign.email_sequence, status=EnrollmentStatus.ACTIVE
                ).first()
                if enrollment is None:
                    counts["not_active"] += 1
                    continue
                if not opts["force"] and _has_personal_emails(lead, campaign.email_sequence_id):
                    counts["already_personal"] += 1
                    continue
                sent_orders = set(
                    EmailSendLog.objects.filter(
                        sequence_enrollment=enrollment, status=SendLogStatus.SENT, sequence_step__isnull=False
                    ).values_list("sequence_step__step_order", flat=True)
                )
                sent_steps = [s for s in steps if s.step_order in sent_orders]
                if len(sent_steps) >= len(steps):
                    counts["nothing_left"] += 1
                    continue
                name = " ".join(x for x in (lead.first_name, lead.last_name) if x) or lead.email
                if opts["dry_run"]:
                    counts["would_rewrite"] += 1
                    self.stdout.write(f"  would rewrite {name}: {len(steps) - len(sent_steps)} email(s)")
                    continue

                sent = []
                for step in sent_steps:
                    subj, body = step_content_for_lead(step, lead)
                    subj, body = render_email_content(
                        subject=subj, body_html=body, lead=lead, workspace=campaign.workspace,
                        email_template=step.email_template, mailbox=enrollment.sender_connection,
                    )
                    sent.append({"subject": subj, "body": _text(body)})

                try:
                    res = credits.reserve(
                        campaign.workspace_id, credits.ACTION_AI_PERSONALIZE, campaign=campaign,
                        reference=f"rewrite:{lead.id}",
                    )
                except credits.InsufficientCredits:
                    self.stderr.write("Out of credits; stopping.")
                    counts["stopped_no_credits"] += 1
                    break
                try:
                    opener, written = autopilot._write_emails(campaign, profile, _facts(cl, profile), sent=sent)
                except Exception as exc:  # keep going; this person keeps the shared emails
                    credits.release(res)
                    counts["failed"] += 1
                    self.stderr.write(f"  failed for {name}: {exc}")
                    continue
                autopilot._add_spend(campaign, cl, credits.confirm(res))

                payload = dict(lead.raw_payload or {})
                outbound = dict(payload.get("outbound") or {})
                if written:
                    outbound["emails"] = written
                if not sent_steps and opener:
                    outbound["opener"] = opener  # step 1 not sent yet, so the opener can change
                payload["outbound"] = outbound
                lead.raw_payload = payload
                lead.save(update_fields=["raw_payload", "updated_at"])
                cl.personalization = {**(cl.personalization or {}), "opener": outbound.get("opener", ""),
                                      **({"emails": written} if written else {})}
                cl.save(update_fields=["personalization", "credits_spent", "updated_at"])
                counts["rewritten"] += 1
                first = (written.get("steps") or {}).get(str(steps[len(sent_steps)].step_order), {})
                self.stdout.write(f"  rewrote {name} ({len(written.get('steps') or {})} email(s)): {first.get('subject', '')}")

        self.stdout.write("Done: " + ", ".join(f"{k} {v}" for k, v in sorted(counts.items())) if counts else "Done: nothing to do")
