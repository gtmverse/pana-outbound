# Lead identity and duplicates

Applies to Pana Outbound and Olai (one backend).

## The rule

A lead is identified by **Name + Company** within a workspace. The name is
the **Display Name**, or **First + Last Name** when there is no display name.
Both parts are compared trimmed, with repeated spaces collapsed, ignoring
case, so `John Smith / ABC Technologies`, `john smith / abc technologies` and
` JOHN  SMITH /  ABC TECHNOLOGIES ` are one lead — while John Smith and
John Doe at ABC are two leads.

- **Email is optional** and is **not** the identity. Two leads with a
  different Name + Company stay two leads even when they share an email.
- **Company is required** on manual create, CSV import and card/badge scans
  (trimmed; blank or whitespace is rejected). First Name is required too
  (CSV and scans fall back to the first word of Full Name).
- An edit cannot clear a company the lead has, or rename a lead onto another
  lead's Name + Company.

Code: `apps/leads/services/lead_dedup.py` (`lead_identity_name`,
`lead_identity_key`, `find_duplicate_lead`, `find_lead_by_identity`).

## What a match does

A capture that matches an existing lead **recaptures** it (no new row):

- Lead id, notes, tags, activities and event history are kept; a
  `lead_recaptured` activity is logged.
- Empty fields are filled; an empty email is filled. A *different* email goes
  to `additional_emails` — the lead's primary email is never replaced.
- Name / Company spelled differently (case, spaces) keep the stored
  spelling.
- A match at another event moves the lead to that event and records both in
  the event history (unchanged behaviour). A lead at the same event is
  preferred when several exist.

### Second check (manual create and CSV import)

When no lead has the Name + Company but **a lead already has the email**
(its own email or its person's), manual create (`POST /leads/`, including the
AI-notetaker dialog) creates nothing and changes nothing: it returns that lead
with `duplicate: "email"` and the app opens it. CSV import skips such a row
the same way (see below). A Name + Company match still wins (it recaptures).
Scans and forms do not use this check.

Captures **without** a Name + Company (QR email gate, a public form with
no company field) fall back to the old match: email, then person.

## Person and email uniqueness

`Person.primary_email` stays unique (`unique_person_primary_email`).

- New lead, email nobody holds → new person with that email.
- Email held by a person with the **same first name** → that person is reused
  (same human, e.g. at a new company); their name/company are not changed.
- Email held by a person with **another first name** → the new lead gets its
  own email-less person; the email is stored on the lead only. Example: John @
  ABC and David @ XYZ both give `john@gmail.com` → two leads, John's person
  keeps the email, David's person has none, both leads show the email.
- An email found later (recapture, CSV, enrichment) is attached to the lead's
  person only if the person has no email and nobody else holds it.
- Persons are never merged by these flows: a merge deletes the other person's
  workspace contacts (lifecycle, CRM stage, owner). Use
  `merge_duplicate_persons` deliberately.

Code: `apps/leads/services/person_identity.py`.

## CSV import

- Rows need First Name (or Full Name) and Company; Email is optional.
- Rows sharing Name (Full Name, else First + Last) + Company **within the
  file** make one lead — the
  later rows update it (`created_count` 1, `recaptured_count` for the rest).
- A row whose Name + Company matches no lead, but whose email is already on a
  lead (in the workspace, or a row earlier in the file), is **skipped**: no
  lead is created and that lead is not changed. Skipped rows are returned in
  `duplicate_email_rows` (`row`, `email`, `existing_lead_id`,
  `existing_lead`) and listed in the import result.
- Optional "Find missing emails": after the import commits, each lead still
  without an email gets a background lookup (`enrich_lead_email_async`,
  Apollo People Match with first name + company, email only). The import never
  waits for it. Each lookup is a Lead Enrich charged to the workspace's
  product credit balance (`CREDIT_RATES["lead_enrich"]`, 3 credits). The
  mapping step shows the per-lead cost, an "up to" estimate (rows whose mapped
  Email cell is blank × cost, from the preview's `empty_counts`) and the
  current balance. The result step polls
  `POST bulk-import/enrichment-status/` (`lead_ids` = the import's
  `enrichment_lead_ids`, `since` = `enrichment_started_at`) and shows progress
  and the net credits consumed (debits minus refunds on those leads since the
  import).

## Enrichment

Manual **Enrich** works without an email: Apollo is sent first name, company,
and last name / title / LinkedIn / website domain when known. A found email
updates the **same** lead (and its person, per the rules above). Enrichment
fills Display / First / Last Name and Company only when empty — it never
renames the identity. A lead with a Name + Company is never merged into
another lead because enrichment found a shared email.

**Bulk Enrich** (select leads → Enrich (N)): `POST leads/bulk-enrich/` with
`lead_ids` (max 500) queues the same full enrichment per lead in the
background (`enrich_lead_async`). Leads lacking an email, LinkedIn URL and
name + company are skipped. `GET leads/bulk-enrich/` returns the per-lead
product credit cost (the phone-reveal rate when the workspace reveals phones).
The dialog polls `POST leads/bulk-enrich/status/` (`lead_ids`, `since` =
`started_at`) for progress and net credits consumed.

## Lists and campaigns

The lead list shows one lead per Name + Company (falling back to email
for leads without both). Email sequences enrol one lead per email address;
broadcast campaigns already send once per address.

## Database

There is **no unique constraint** on Name + Company: existing data already
has leads sharing one (created while email was the key), the name falls back
to First + Last Name and is compared after whitespace normalisation, and bulk
import inserts in one batch. Instead:

- indexes on `(workspace, lower(trim(display_name)))` and
  `(workspace, lower(trim(first_name)))` back the lookup (migrations
  `leads.0063` and `leads.0062`);
- manual create and scans take a Postgres advisory lock per identity for the
  transaction, so concurrent creates of one identity make one lead.

Existing shared identities are **not** merged automatically. Review them with:

```
python manage.py audit_lead_identity_duplicates            # list
python manage.py audit_lead_identity_duplicates --summary  # counts
```

## CRM

CRM push already skips leads without an email (`skipped_no_email`); email-less
leads are created in Pana/Olai and pushed once an email is found. CRM sync
(HubSpot, Zoho, Attio, Salesforce, Dynamics, Pipedrive) still matches its own
records by CRM id / email and is unchanged.
