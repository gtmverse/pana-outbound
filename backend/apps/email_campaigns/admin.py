from django.contrib import admin

from apps.email_campaigns.models import (
    EmailCampaign,
    EmailReply,
    EmailSendLog,
    EmailSequence,
    EmailUnsubscribe,
    MailboxConnection,
    SequenceEnrollment,
    SequenceStep,
)

admin.site.register(MailboxConnection)
admin.site.register(EmailCampaign)
admin.site.register(EmailSequence)
admin.site.register(SequenceStep)
admin.site.register(SequenceEnrollment)
admin.site.register(EmailSendLog)
admin.site.register(EmailUnsubscribe)
admin.site.register(EmailReply)
