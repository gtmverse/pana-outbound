"""Check that live ticket payments are ready: keys, webhook secrets and gateway access.

    python manage.py check_ticket_payments            # config + one read call per gateway
    python manage.py check_ticket_payments --offline  # config only

No money moves. Exits with status 1 when a required check fails.
"""

from django.core.management.base import BaseCommand

from apps.events.services import payments


class Command(BaseCommand):
    help = "Check Stripe and Razorpay setup for event ticket payments."

    def add_arguments(self, parser):
        parser.add_argument("--offline", action="store_true", help="Skip calls to Stripe and Razorpay.")
        parser.add_argument("--api-base", default="", help="Public API origin, to print the webhook URLs.")

    def handle(self, *args, **options):
        checks = payments.check_configuration(call_gateways=not options["offline"])
        failed = False
        for check in checks:
            mark = self.style.SUCCESS("✓") if check["ok"] else self.style.ERROR("✗")
            self.stdout.write(f"{mark} {check['name']}" + (f" — {check['detail']}" if check["detail"] else ""))
            if not check["ok"] and "reachable" in check["name"]:
                failed = True

        base = (options["api_base"] or "https://<api-host>").rstrip("/")
        self.stdout.write("")
        self.stdout.write("Webhook endpoints to register:")
        self.stdout.write(
            f"  Stripe  {base}/api/public/payments/stripe/webhook/\n"
            "          events: checkout.session.completed, checkout.session.async_payment_succeeded,\n"
            "                  checkout.session.async_payment_failed, checkout.session.expired,\n"
            "                  charge.refunded, account.updated (Connect: listen to connected accounts too)"
        )
        self.stdout.write(
            f"  Razorpay {base}/api/public/payments/razorpay/webhook/\n"
            "          events: order.paid, payment.captured, payment.failed, refund.processed"
        )
        if failed:
            raise SystemExit(1)
