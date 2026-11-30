# Olai lifecycle emails: staging verification

Keep both HubSpot workflows **off** throughout. Form submissions still land in
portal 244735924, but no email is sent.

## 1. Deploy and configure (staging)

1. Merge `nawin/hubspotchange` into `dev-stage` and let staging deploy.
2. `python manage.py migrate olai_lifecycle`
3. Env vars on the web service, worker and beat:
   - `OLAI_LIFECYCLE_EMAILS_ENABLED=true`
   - `HUBSPOT_PANA_PRIVATE_APP_TOKEN=<token>` (scopes `forms`, `crm.objects.contacts.read`)
   - `OLAI_LIFECYCLE_CUTOFF=<ISO time>` (see the cutoff note below)
   - `OLAI_LIFECYCLE_ALLOW_BACKDATE=true` (**staging only**)
4. Worker and beat must be running. Beat runs `olai-lifecycle-emails` every
   10 minutes; check the beat log for `apps.olai_lifecycle.tasks.process_lifecycle_emails`.

**Cutoff note:** a user is in scope only if `created_at >= OLAI_LIFECYCLE_CUTOFF`.
Backdating a test user by 25h moves `created_at` 25h into the past, so set the
cutoff earlier than that, for example 3 days before the test. The report command
prints an error if a backdated user falls before the cutoff.

## 2. Report command

```bash
python manage.py olai_lifecycle_report <email> --check-hubspot
python manage.py olai_lifecycle_report <email> --backdate-hours 25
```

It prints eligibility, signals (with event ids) and send rows. `--check-hubspot`
reads, without writing, whether each dispatched row has a matching form submission. It
uses the same submissions endpoint as timeout reconciliation, so a `FOUND`
also proves that endpoint works with the real token. It also prints the
contact's `hs_email_optout`.

## 3. Scenarios

| # | Steps | Expected |
|---|---|---|
| A | New Olai signup (no consent field) → card → Stripe test payment or trial → land in the app | `welcome status=submitted`; report shows `FOUND`; one submission on the welcome form |
| B | New signup, stop at card or payment step → `--backdate-hours 25` → wait for the next sweep | `incomplete_signup status=submitted`, resume `onboarding` or `payment`; one submission on the reminder form |
| C | Repeat A/B checks after refreshing the app, waiting for 2+ sweeps, replaying the Stripe webhook from the Stripe dashboard | Still one row per type, `attempts=1`, one submission per form |
| D | User from B finishes payment and opens the app | Reminder row stays `submitted`; a `welcome` row becomes `submitted`; one submission on each form |
| E | In HubSpot, unsubscribe a test contact from all email, then run A and B for that email | Both rows `suppressed`, reason `hubspot_unsubscribed`; no new submissions |
| F | From the reminder user's account, open `https://olai.pana.space/login?next=%2Fonboarding` on another device or in a private window | After sign-in, lands on the card step (or payment step if the card step was done) |
| G | `--check-hubspot` on any submitted row | `FOUND` (real reconciliation endpoint works) |

Note for E: also check that the contact's subscription status in HubSpot is
unchanged after the tests. Submissions send no consent options.

## 4. What to share back

The `olai_lifecycle_report --check-hubspot` output for each test email, plus a
screenshot of each form's submissions list in HubSpot.
