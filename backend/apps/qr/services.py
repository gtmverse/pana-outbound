from apps.leads.models import Lead, Person
from apps.leads.serializers.lead_serializer import LeadCreateSerializer
from apps.leads.services.lead_status_service import get_default_status_slug
from apps.leads.services.person_merge import get_or_create_person_by_email


def create_lead_from_qr_email(qr, email: str) -> Lead:
    """Create or update a lead from gated QR email capture (no authenticated user)."""
    email = (email or "").strip().lower()
    if not email:
        raise ValueError("Email is required")

    event = qr.event
    workspace_id = str(event.workspace_id)
    display = email.split("@")[0] or "Guest"

    person, _ = get_or_create_person_by_email(
        email,
        defaults={
            "full_name": display,
            "current_company": "",
            "current_title": "",
        },
    )

    from apps.leads.services.lead_dedup import find_duplicate_lead
    from apps.leads.services.lead_recapture import recapture_lead

    from apps.events.services.activation_attendance import apply_activation_to_lead

    existing = find_duplicate_lead(
        workspace_id,
        person_id=person.id,
        email=email,
        event_id=str(event.id),
    )
    if existing:
        lead = recapture_lead(
            existing,
            incoming_data={
                "email": email,
                "event": event,
                "event_name": event.name or "",
                "event_date": event.start_date,
                "source": "qr",
            },
            user=None,
            source="qr",
        )
        apply_activation_to_lead(
            lead,
            activation=getattr(qr, "activation", None),
            qr=None,  # scan linked by process_gate_submit
        )
        return lead

    data = {
        "email": email,
        "person": str(person.id),
        "event": str(event.id),
        "first_name": display,
        "last_name": "",
        "display_name": display,
        "source": "qr",
        "event_name": event.name or "",
        "event_date": event.start_date,
        "event_channel": "",
        "status": get_default_status_slug(workspace_id),
    }

    serializer = LeadCreateSerializer(
        data=data,
        context={"workspace_id": workspace_id},
    )
    serializer.is_valid(raise_exception=True)
    lead = serializer.save(
        workspace_id=workspace_id,
        workspace_assignment_source="explicit",
        capture_activation_id=getattr(qr, "activation_id", None),
    )
    try:
        from apps.leads.models.activity import LeadActivity
        from apps.leads.services.lead_event_attendance import log_lead_event_attendance

        LeadActivity.objects.create(
            lead=lead,
            user=None,
            action="lead_created",
            details="Lead created via qr",
        )
        log_lead_event_attendance(lead, user=None)
    except Exception as e:
        print(f"Failed to log QR lead creation: {e}")
    if getattr(qr, "activation_id", None):
        apply_activation_to_lead(
            lead,
            activation=getattr(qr, "activation", None),
            qr=None,
        )
    return lead
