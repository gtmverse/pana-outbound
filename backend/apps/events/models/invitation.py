import uuid
import secrets
from django.db import models

def generate_invite_token():
    return secrets.token_urlsafe(24)

class EventInvitation(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey('events.Event', on_delete=models.CASCADE, related_name='invitations')
    
    # Public token for URL sharing (safe from enumeration/guessing)
    token = models.CharField(max_length=64, default=generate_invite_token, unique=True, db_index=True)
    
    # Invitee details
    name = models.CharField(max_length=255)
    phone = models.CharField(max_length=50, blank=True)
    email = models.EmailField(blank=True)
    
    # Tracking
    channel = models.CharField(
        max_length=20, 
        choices=[('whatsapp', 'WhatsApp'), ('email', 'Email')],
        default='whatsapp'
    )
    status = models.CharField(
        max_length=20, 
        choices=[
            ('invited', 'Invited'), 
            ('accepted', 'Accepted'),
            ('registered', 'Registered'), 
            ('declined', 'Declined')
        ],
        default='invited'
    )
    last_message_id = models.CharField(max_length=255, blank=True, null=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']
        constraints = [
            # ensure_event_invitation_for_lead does get_or_create on (event, phone),
            # and the RSVP webhook resolves an invite by last_message_id — both rely
            # on there being exactly one row per person per event. Blank phones are
            # excluded so email-channel invites can still share the empty string.
            models.UniqueConstraint(
                fields=['event', 'phone'],
                condition=~models.Q(phone=''),
                name='unique_event_invitation_event_phone',
            ),
        ]

    def __str__(self):
        return f"{self.name} - {self.event.name} ({self.status})"
