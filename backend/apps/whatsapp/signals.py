from django.dispatch import Signal

# Fired after a lead successfully submits a registration form
form_submitted = Signal()

# Fired when an EventInvitation.status changes to 'accepted' via WhatsApp webhook
rsvp_accepted = Signal()

# Fired when an EventInvitation.status changes to 'declined' via WhatsApp webhook
rsvp_declined = Signal()
