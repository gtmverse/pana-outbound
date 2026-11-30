from django.contrib import admin

from apps.linkedin_campaigns.models import (
    LinkedInConnection,
    LinkedInSequence,
    LinkedInSequenceStep,
    LinkedInSequenceEnrollment,
    LinkedInSendLog,
    LinkedInUnsubscribe,
)

admin.site.register(LinkedInConnection)
admin.site.register(LinkedInSequence)
admin.site.register(LinkedInSequenceStep)
admin.site.register(LinkedInSequenceEnrollment)
admin.site.register(LinkedInSendLog)
admin.site.register(LinkedInUnsubscribe)
