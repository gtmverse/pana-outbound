# Pana Olai Pricing — Implementation Plan

Source: *Pana Olai Pricing Plan — final* (Nov 2026 draft). Plans: Free, Starter ₹99, Pro ₹499, Team ₹999, Enterprise (custom).

**Bottom line:** most of the billing system is already built. The code already has a plan catalog, an AI credits ledger, Stripe and RevenueCat webhooks, gates, top-up packs and an admin override. The main work is:

- updating the catalog to the new plans
- splitting card scans from badge scans
- adding gates to features that have none today

---

## 1. What exists today

| Area | File | Status |
|---|---|---|
| Plan features/limits | [entitlements/catalog.py](../backend/apps/billing/entitlements/catalog.py) | Free, Solo, Lite, Pro, Elite, Host, and Team tiers exist |
| Stripe prices | [stripe-product-catalog.csv](../backend/apps/billing/data/stripe-product-catalog.csv) | `individual_solo` is already ₹99 / $1 monthly and ₹990 / $10 yearly, which **matches Starter in the sheet exactly** |
| Gates | [gates.py](../backend/apps/billing/entitlements/gates.py) | `check_feature` / `check_quota` exist but are used in only 4–5 places |
| Credits | [grants.py](../backend/apps/billing/services/credits/grants.py), [product.py](../backend/apps/billing/services/credits/product.py) | Monthly grant, period expiry and top-ups work (top-ups are USD only) |
| Credit rates | `CREDIT_RATES` in [settings/base.py](../backend/project/settings/base.py) | Card OCR = 1 credit, badge = 2, enrich = 3 |
| Frontend | [olai-frontend/lib/pricingPlans.ts](../olai-frontend/lib/pricingPlans.ts), `settings/plans`, `settings/billing` | Still shows the old Solo / Lite / Pro / Elite / Host plans |

### ⚠️ Two major gaps

1. **Scan logic works the opposite way to the sheet.** Today a business card scan **costs a credit** (`ACTION_LEAD_OCR_CARD`). The sheet makes card scans a **monthly quota** (10 / 100 / unlimited), with credits used only for badge scans and enrichment. Also, `count_badge_scans` in [usage.py](../backend/apps/billing/entitlements/usage.py) counts card and badge scans together.
2. **`PLAN_ENFORCEMENT_MODE` defaults to `'off'`.** New gates without `always_enforce=True` won't block anything in production.

---

## 2. Plan mapping (sheet → code)

| Sheet | Plan tier | Stripe lookup keys |
|---|---|---|
| Free | `free` (exists) | — |
| Starter ₹99 | Reuse `individual_solo` and rename its label to "Starter" | Already exist. Fix the CSV credits from 50 to 100 |
| Pro ₹499 | **New tier `olai_pro`** | `olai_pro_usd_monthly` / `_yearly` (multi-currency USD + INR) |
| Team ₹999 | **New tier `olai_team`** | `olai_team_usd_monthly` / `_yearly` |
| Enterprise | `olai_enterprise` (no self-serve checkout; assigned through the admin override) | — |

**Why new tier ids?**

- Existing `individual_pro` subscribers ($19 / ₹1,499) must keep their current entitlements; they can be grandfathered.
- The existing `team_*` tiers belong to Pana Outbound and inherit `_TEAM_BASE_FEATURES` (campaigns, hosting events). Olai Team must not inherit those, so `olai_team` gets its features defined explicitly.

---

## 3. Backend work (by phase)

### Phase 1 — Catalog and feature keys

Add keys to [entitlements/catalog.py](../backend/apps/billing/entitlements/catalog.py) that match the sheet's rows.

**Features:**

- Cards: `pana_branding_removed`, `custom_card_design`, `branded_qr`, `admin_card_templates`, `bulk_card_creation`
- Email signatures and backgrounds: `email_signature` (`basic` / `custom`), `virtual_background`, `signature_sync`
- Leads and integrations: `lead_capture_form`, `contact_import`, `calendar_sync`, `crm_sync`, `calendly`, `hubspot_meetings`, `zapier_webhooks`
- Analytics and team: `lead_source_analytics`, `team_dashboard`, `shared_contacts`, `pooled_credits`, `credit_topups`
- Support: `priority_support`
- Export can reuse the existing `export` key.

**Limits:**

| Limit | Free | Starter | Pro | Team | Enterprise |
|---|---|---|---|---|---|
| `card_scans_month` | 10 | 100 | unlimited | unlimited | unlimited |
| `ai_credits_month` | 0 | 100 | 200 | 250 per seat | custom |
| `ai_credits_one_time` | 20 | — | — | — | — |

Add the `olai_*` tiers to `PLAN_TIER_RANK`, `PLAN_TIER_ALIASES` and `normalize_plan_tier`.

### Phase 2 — Split card scans from badge scans (the core change)

1. **Add a `UsageCounter(workspace, period_key, key, count)` model.** Counting leads goes wrong when leads are deleted or re-captured; a counter stays accurate.
2. **Change the gating at all three OCR call sites:**
   - `LeadOcrView` in [leads/views.py](../backend/apps/leads/views.py)
   - quick-lead capture in [lead_card_scan_service.py](../backend/apps/leads/services/lead_card_scan_service.py)
   - bulk scan item processing in the same file

   At each site:
   - **Before OCR:** gate on the scan mode the UI sends. For `card`, check the `card_scans_month` quota. For `badge`, check that the workspace has the 2 credits.
   - **After OCR:** if the detected `card_type` is a badge, charge credits. Otherwise, increment the `UsageCounter`.
3. **Stop charging credits for business card OCR.** Set the `lead_ocr_card` rate to 0 or skip the charge.
4. **Enterprise:** badge scans are unlimited and free, controlled by a `badge_scans_free` flag.

### Phase 3 — Credits

1. **Free plan, 20 one-time credits for the first month only:**
   - Grant them at signup with an idempotent key (`free_signup_grant:{ws}`).
   - Expire them at the workspace's `created_at + 30 days`.
   - The current `period_key` uses calendar months, so someone who signs up on the 28th would lose the credits after 3 days. This needs special handling.
2. **Team per seat:** `ai_credits_month = 250 × seats`, pooled across the team. Multiply by seat count in `ensure_period_credit_grant` ([grants.py](../backend/apps/billing/services/credits/grants.py)).
3. **INR credit packs:** the CSV only has USD packs. Add INR packs for Card/UPI users.

### Phase 4 — Stripe / RevenueCat

1. **Prices:** add the new CSV rows and run `python manage.py seed_stripe_catalog`.
2. **7-day trial:** today `STRIPE_TRIAL_DAYS` is a single global setting and the frontend always sends `skip_trial=true`.
   - Add a `trial_days` column to the CSV and have `create_checkout_session` ([stripe_service.py](../backend/apps/billing/services/stripe_service.py)) read it per plan.
   - Starter and Pro get 7 days. Team gets 0 because its CTA is "Book a demo".
3. **Team seats:**
   - Support `quantity = seats` in checkout; it is hardcoded to `quantity: 1` today.
   - Handle proration when the seat count changes.
4. **RevenueCat:**
   - Map the new store products in `_PRODUCT_ALIASES` ([revenuecat_service.py](../backend/apps/billing/services/revenuecat_service.py)).
   - Set up mobile trials as intro offers in App Store Connect and Play Console.
5. **Env:** add the new keys to `STRIPE_PRICE_LOOKUP_KEYS`.

### Phase 5 — Add gates (all ungated today)

Every one of these needs `always_enforce=True`:

| Feature | Where | Minimum plan |
|---|---|---|
| Import / Export | `BulkLeadImportView`, `LeadExportView` ([leads/views.py](../backend/apps/leads/views.py)) | Starter |
| Calendar sync (Google / Outlook) | integrations calendar connect | Starter |
| Lead capture form on card | saving `BusinessCard.lead_capture_config` | Starter |
| Custom design / colours / logo / QR | business card update API | Starter (Free is forced to the default template) |
| Pana branding | card render (`share/card-render/olai`) | "Powered by Pana" shown on Free only |
| Custom signature / background | `apps/users/api/business_card.py` | Starter |
| Lead source analytics | insights API | Pro |
| CRM, Calendly, HubSpot Meetings, Zapier / webhooks | `apps/integrations` connect endpoints | Team |
| Admin templates, bulk cards, roles, team dashboard | team / workspace APIs | Team |

**On downgrade:** don't disconnect an existing CRM connection. Pause sync and show a banner instead.

---

## 4. Frontend (olai-frontend)

1. **[pricingPlans.ts](../olai-frontend/lib/pricingPlans.ts):**
   - Rewrite `PRICING_PLANS` as 5 plans: free, starter, pro, team, enterprise.
   - Encode the sheet's detailed comparison as `ComparisonRow[]`.
   - Update `stripeLookupKeyForPlan` and `guessPlanIdFromLookupKey`. The current `includes("pro")`-style matching will misclassify `olai_pro`, so fix it.
   - `individualCheckoutPlans()` returns only Solo today. Change it to return Starter, Pro and Team.
2. **`settings/plans/index.tsx`:**
   - Monthly / Yearly toggle ("2 months free") and INR / USD switch.
   - CTAs: "Start 7-day trial" on Starter and Pro, "Book a demo" on Team, "Contact us" on Enterprise.
3. **`settings/billing.tsx`:**
   - Usage meters for card scans (e.g. X/100) and AI credits.
   - On Free, a countdown showing when the 20 credits expire.
4. **New `UpgradePrompt` component:** a generic upgrade modal shown whenever the API returns a 403 (`feature_not_entitled` / `quota_exceeded` / `insufficient_credits`). Only `IndividualContactsLimitDialog` exists today; generalise it.
5. **Lock icons:** show them on the import/export, integrations and analytics tabs, based on the entitlements payload.

---

## 5. Tests

Add tests in `backend/apps/billing/tests` for:

- a catalog snapshot
- card quota vs badge credits
- Free one-time grant expiry
- Team per-seat credits
- per-plan gates (403 codes)
- checkout `trial_days`

There are already about 48 failing tests on `main`, so run the new tests on their own.

---

## 6. Order of work (suggested PRs)

1. **PR1:** Catalog, feature keys, CSV and Stripe seed. Dark launch, not shown in the UI yet.
2. **PR2:** Card/badge scan split, `UsageCounter` and the Free one-time credits.
3. **PR3:** Gates for import/export, calendar, card design, branding and integrations.
4. **PR4:** Trials, Team seat quantity, INR credit packs and RevenueCat mapping.
5. **PR5:** Frontend: pricing data, plans page, billing page and `UpgradePrompt`.
6. **PR6:** A migration script for existing subscribers, to grandfather or remap the old Lite / Pro / Elite users.

---

## 7. Open decisions

1. **Is Team ₹999 a flat price for 3 users, or per seat?** The sheet says both ("For 3 users" and "250 / month per seat"). This decides how the Stripe quantity works.
2. **Contact limits:** Free has a 10-contact cap today and individual plans have a 1,000 cap. The sheet doesn't mention contact limits. Should they be removed?
3. **Old Lite / Pro / Elite subscribers:** grandfather them or migrate them to the new plans?
4. **UPI:** Stripe India has limitations on UPI for subscriptions. Is Razorpay needed, or are Stripe cards plus RevenueCat on mobile enough?
5. **"Proposed" rows:** are the placements marked "Proposed" in the sheet (Wallet, branded QR, priority support and others) confirmed?
