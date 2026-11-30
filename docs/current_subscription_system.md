# Current Subscription System

How plans, subscriptions, entitlements and AI credits work today (Nov 2026). This describes the code as it is, before the Olai pricing changes in [olai-pricing-implementation-plan.md](olai-pricing-implementation-plan.md).

Everything lives in the `billing` Django app: [backend/apps/billing/](../backend/apps/billing/). Pana Outbound (`frontend/`) and Pana Olai (`olai-frontend/`) share this backend and the same plan catalog.

---

## 1. Overview

```mermaid
flowchart LR
    Web[Web checkout<br/>olai-frontend / frontend] -->|Checkout Session| Stripe
    App[Mobile app] -->|In-app purchase| RC[RevenueCat]
    Stripe -->|webhook| SW[stripe_webhook_view]
    RC -->|webhook| RW[revenuecat_webhook_view]
    SW --> WS[(Workspace<br/>plan_tier, subscription_status, ...)]
    RW --> WS
    WS --> RES[Entitlements resolver]
    OV[(WorkspacePlanOverride)] --> RES
    CAT[PLAN_CATALOG] --> RES
    RES --> GATES[Gates<br/>feature / quota / seats / contacts]
    RES --> GRANT[Monthly credit grant]
    GRANT --> LEDGER[(Credit ledger + balance)]
    GATES --> API[Product APIs<br/>OCR, leads, emails, invites]
    API -->|charge credits| LEDGER
```

Main ideas:

- **The workspace is the billing unit.** Subscription state is stored on the `Workspace` row, not on the user.
- **Two payment sources:** Stripe (web) and RevenueCat (iOS/Android in-app purchases). `Workspace.billing_source` records which one owns the subscription.
- **Plan tier → entitlements.** A workspace's `plan_tier` maps to a code-defined plan (features + limits). An admin override can change the tier or individual values.
- **AI credits** are a separate ledger: a monthly plan grant plus purchased top-up packs.

---

## 2. Data model

### Workspace billing fields
Defined in [workspaces/models/workspace.py](../backend/apps/workspaces/models/workspace.py):

| Field | Meaning |
|---|---|
| `billing_source` | `''`, `stripe` or `revenuecat`: which system owns the subscription |
| `stripe_customer_id`, `stripe_subscription_id` | Stripe ids |
| `revenuecat_app_user_id` | RevenueCat app user id |
| `billing_price_id` | Stripe lookup key or price id of the current plan |
| `billing_currency` | `USD` / `INR` |
| `plan_tier` | Catalog tier, e.g. `free`, `individual_solo`, `team_business` (default `free`) |
| `plan_segment` | `individual` / `team` |
| `subscription_status` | Stripe-style status (`active`, `trialing`, `past_due`, `canceled`, …) |
| `subscription_trial_end`, `subscription_current_period_end` | Dates from Stripe/RevenueCat |
| `subscription_auto_renew` | `False` when a cancel is scheduled at period end |

### Billing models
Defined in [billing/models.py](../backend/apps/billing/models.py):

| Model | Purpose |
|---|---|
| `WorkspacePlanOverride` | Admin override: `effective_plan_tier`, `feature_overrides`, `limit_overrides`, `expires_at`, `enabled` |
| `WorkspaceCreditBalance` | Cached balance: `balance`, `plan_balance`, `purchased_balance`, `plan_period_key`, lifetime totals |
| `CreditLedgerEntry` | Append-only ledger of every credit and debit, unique `idempotency_key` |
| `StripeWebhookEvent`, `RevenueCatWebhookEvent` | Processed webhook ids, for idempotency |

---

## 3. Plan catalog

There are **two catalogs** that must stay in sync:

1. **Entitlements catalog:** [entitlements/catalog.py](../backend/apps/billing/entitlements/catalog.py), `PLAN_CATALOG`. Defines each tier's **features** (bool or level such as `basic` / `advanced`) and **limits** (int, or `None` = unlimited). This is what the gates read.
2. **Stripe price catalog:** [data/stripe-product-catalog.csv](../backend/apps/billing/data/stripe-product-catalog.csv), loaded by [billing/catalog.py](../backend/apps/billing/catalog.py). One row per Stripe price `lookup_key`, with amount, currency, interval and credits. Pushed to Stripe with `python manage.py seed_stripe_catalog`.

### Tiers

| Tier | Segment | Price (CSV) | Seats | Contacts | Badge scans | AI credits / mo | Notes |
|---|---|---|---|---|---|---|---|
| `free` | individual | — | 1 | 10 | 10 | 0 | |
| `individual_solo` | individual | $1 / mo, $10 / yr (multi-currency, ₹99 / ₹990) | 1 | unlimited* | unlimited | 100 | Only individual plan offered in checkout today |
| `individual_lite` | individual | $6 / ₹599 | 1 | 250 | 50 | 100 | |
| `individual_pro` | individual | $19 / ₹1,499 | 1 | 1,000 | 100 | 500 | |
| `individual_elite` | individual | $49 / ₹3,999 | 1 | 1,000 | unlimited | 1,000 | Email sequences, 5 mailboxes |
| `individual_host` | individual | $99 | 1 | 1,000 | unlimited | 2,000 | Roadmap ("coming soon") |
| `team_professional` | team | $299 | 5 | 25,000 | unlimited | 5,000 | |
| `team_business` | team | $699 | 10 | 100,000 | unlimited | 10,000 | Adds API access and webhooks |
| `team_growth` | team | $999 | 20 | 250,000 | unlimited | 20,000 | Adds SSO (optional) and audit logs |
| `team_enterprise` | team | custom | unlimited | unlimited | unlimited | unlimited | Not in the CSV; set through an override |

\* Individual plans are hard-capped at **1,000 contacts** (`INDIVIDUAL_CONTACTS_CAP` in [usage.py](../backend/apps/billing/entitlements/usage.py)), whatever the catalog says.

Known drift: the CSV row for `individual_solo` says 50 credits / 50 contacts, while `PLAN_CATALOG` says 100 credits and unlimited contacts. **`PLAN_CATALOG` wins**, because entitlements read from it.

### Tier resolution
`normalize_plan_tier()` maps aliases (`solo`, `starter`, `pro`, `teams`, …) and lookup keys (`team_business_usd_monthly` → `team_business`) to a tier. Unknown values fall back to `free`. `PLAN_TIER_RANK` decides whether a change is an upgrade or a downgrade.

### Add-ons (CSV)
- **Credit packs** (one-time, USD only): 100 / 500 / 1,000 / 5,000 / 10,000 credits for $5 / $19 / $29 / $129 / $299.
- **Extra user** and **extra event workspace** (team): in the CSV, but there is no purchase UI ("contact support").

---

## 4. Entitlements resolution

[entitlements/resolver.py](../backend/apps/billing/entitlements/resolver.py), `get_workspace_entitlements(workspace)`:

1. **Source tier:** `workspace.plan_tier` if set. Otherwise, if `subscription_status` is active, the tier is derived from `billing_price_id`. Otherwise it is `free`.
2. **Override:** if an enabled, non-expired `WorkspacePlanOverride` exists, its `effective_plan_tier` replaces the tier.
3. Load the plan definition, then apply the override's `feature_overrides` and `limit_overrides` (`null` / `"unlimited"` → unlimited).
4. Return a `ResolvedEntitlements` (`plan_tier`, `segment`, `label`, `features`, `limits`, `override_active`, `enforcement_mode`).

**Active statuses:** `active`, `trialing`, `in_trial`, `past_due`, `paused`, `non_renewing`, `future`.

---

## 5. Gates and enforcement

[entitlements/gates.py](../backend/apps/billing/entitlements/gates.py)

| Function | Checks |
|---|---|
| `check_feature` / `assert_feature` | Feature flag is truthy |
| `check_quota` / `assert_quota` | `used + delta <= limit` |
| `check_seats` / `assert_seats` | Active members (pending invites don't count; platform staff are excluded) |
| `check_contacts` / `assert_contacts` | Lead count vs limit (individual capped at 1,000) |
| `check_digital_cards` / `assert_digital_cards` | Business cards (unlimited on individual plans) |

`assert_*` raises `PlanGateError`. Views return it as **HTTP 403** with `{error, code, feature, limit_key, limit, used, plan_tier}`. Codes are `feature_not_entitled`, `quota_exceeded` and `insufficient_credits`.

### Enforcement mode
The `PLAN_ENFORCEMENT_MODE` env var (default **`off`**):

| Mode | Behaviour |
|---|---|
| `off` | Denials are ignored (allowed) |
| `soft` | Allowed, but logged as `plan_gate soft deny` |
| `hard` | Denied |

**`always_enforce=True` ignores the mode.** It is used for limits that define the product: seats on individual plans, contacts, digital cards, and email templates on Free.

⚠️ **The credit-balance check (`assert_product_credits_available`) also returns early when the mode is `off`.** With the default setting, a workspace with no credits can still run OCR and enrichment, and the balance can go negative.

### Where gates are used today

| Gate | Call site |
|---|---|
| Contacts | lead create / import |
| Seats | invite create and invite accept (`apps/users/api/auth_invite.py`, `workspaces/services/workspace_invite.py`) |
| Digital cards | business card create |
| Email templates | `apps/emails/api/views.py` (`assert_feature`) |
| Email sends / campaigns | `email_campaigns/services/send_orchestrator.py`, `billing_gate.py` |
| OCR credits / badge-scan quota | `leads/views.py` (`LeadOcrView`), `leads/services/lead_card_scan_service.py` (quick lead + bulk scan) |

**Not gated:** CRM and calendar integrations, import/export, card design and branding, analytics.

### Individual paywall
[services/subscription_access.py](../backend/apps/billing/services/subscription_access.py): `individual_requires_subscription(workspace)` is true for an individual workspace without an active subscription. The onboarding status API and the workspace serializer expose it, and the frontend shows `IndividualPlanPaywall`. Team workspaces have no paywall.

---

## 6. AI credits

Code: [services/credits/](../backend/apps/billing/services/credits/).

### Two pools
- **Plan pool** (`plan_balance`): the monthly grant. Leftovers **expire** when the billing period changes.
- **Purchased pool** (`purchased_balance`): top-up packs. These **never expire**.

Debits use the plan pool first, then the purchased pool (`POOL_AUTO` in [ledger.py](../backend/apps/billing/services/credits/ledger.py)). Every movement is a `CreditLedgerEntry` with an idempotency key.

### Monthly grant
`ensure_period_credit_grant(workspace)` ([grants.py](../backend/apps/billing/services/credits/grants.py)):

- **Period key:** the date of `subscription_current_period_end` if set, otherwise the UTC calendar month (`YYYY-MM`).
- **When the period changes:** remaining plan credits are expired (`plan_expire` debit), then `ai_credits_month` is granted (`plan_grant`).
- **Mid-period upgrades:** a higher cap only tops up the difference.
- **Unlimited plans** (`ai_credits_month = None`) get no grant, and debits don't check balance.

It runs from:
- the Stripe subscription sync
- the credit balance API
- the daily Celery beat task `ensure_all_plan_credit_grants` (01:00 UTC; see [tasks.py](../backend/apps/billing/tasks.py))

### Product rate card
Flat credits per action, from `CREDIT_RATES` in [settings/base.py](../backend/project/settings/base.py). Charged through [product.py](../backend/apps/billing/services/credits/product.py):

| Action | Credits |
|---|---|
| `lead_ocr_card` (business card OCR) | 1 |
| `lead_ocr_badge` (event badge OCR) | 2 |
| `lead_enrich` | 3 |
| `lead_enrich_phone` | 10 |
| `event_discovery` | 5 |

**Badge vs card is decided after OCR**, from the detected `card_type`. The pre-check always uses the card cost (1).

`PRODUCT_CREDITS_PRIMARY` (default `True`) makes these flat rates the customer-facing charge. Vendor costs (Apollo, OpenAI, Apify) are still logged for COGS, but don't debit the customer inside these features.

### Top-ups
- **Web:** Stripe one-time Checkout (`credit-packs/checkout/`). Credits are added by the `checkout.session.completed` webhook, or by `credit-packs/confirm/` as a fallback when the user returns.
- **Mobile:** RevenueCat `NON_RENEWING_PURCHASE` with product ids like `addon_credits_500` or `ai_credits_500`.

---

## 7. Stripe flow

Code: [services/stripe_service.py](../backend/apps/billing/services/stripe_service.py), [webhooks.py](../backend/apps/billing/webhooks.py).

### Checkout
`create_checkout_session`:
- Accepts a lookup key or a price id.
- Ensures a Stripe customer exists.
- Creates a subscription Checkout Session in **hosted** or **embedded** mode.
- Quantity is always 1, and promotion codes are allowed.
- **Trials:** only when `STRIPE_TRIAL_DAYS > 0` and `skip_trial` is false. The default is 0, and the frontend always sends `skip_trial=true`, so **trials are effectively off**.
- **Checkoutable keys:** anything in `STRIPE_PRICE_LOOKUP_KEYS`, plus any recurring individual or team row in the CSV.

### Webhooks
Endpoint `/api/v1/billing/stripe/webhook/` handles:
- `customer.subscription.created / updated / deleted / paused / resumed`
- `checkout.session.completed` (subscription or credit pack)
- `customer.deleted`

`sync_workspace_from_subscription` writes these workspace fields:
- status and dates
- `billing_price_id`, `plan_tier`, `billing_currency`
- `billing_source = stripe`

It then runs the credit grant. Duplicate events are skipped through `StripeWebhookEvent`.

### Plan changes
`change_subscription_plan` (`billing/change-plan/`):
- **Upgrade:** price changes immediately, with Stripe proration.
- **Downgrade:** a Subscription Schedule applies the change at period (or trial) end. Current entitlements stay until then, and the pending change is stored and returned as `pending_plan_change`.
- **Same plan:** clears any pending downgrade.
- **Blocked** when the workspace is billed through RevenueCat.

### Self-heal and portal
- Loading the billing page calls `maybe_refresh_workspace_subscription`, which re-reads the subscription from Stripe in case a webhook was missed.
- `billing/portal/` opens the Stripe Customer Portal for card changes, invoices and cancellation.

---

## 8. RevenueCat flow (mobile)

Code: [services/revenuecat_service.py](../backend/apps/billing/services/revenuecat_service.py), endpoint `/api/v1/billing/webhooks/revenuecat/` (auth header checked).

**Workspace lookup:** `app_user_id` → workspace.

**Products:** `_PRODUCT_ALIASES` maps store products to tiers. Today only `solo_monthly_usd` and `solo_annual_usd` → `individual_solo`. Other ids fall back to matching CSV lookup keys or tokens (`lite`, `pro`, `elite`, …).

**Events:**

| Event | Effect |
|---|---|
| `INITIAL_PURCHASE`, `RENEWAL`, `PRODUCT_CHANGE`, `UNCANCELLATION` | Set the plan and status, and grant credits |
| `CANCELLATION`, `BILLING_ISSUE` | Keep access until expiry |
| `EXPIRATION` | Revoke; tier goes back to `free` |
| `NON_RENEWING_PURCHASE` | Grant a credit pack |

**Source conflict:** if the other source (Stripe) is active, the event is ignored (`ignored_other_source`).

Billing events also feed Olai lifecycle signals (`record_billing_signals`).

---

## 9. API reference

All workspace endpoints need authentication and workspace membership. Checkout, change-plan, credit-pack and portal calls need a workspace admin.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/v1/workspaces/{id}/billing/` | Billing summary: plan, status, plans, credits, credit packs, entitlements, usage, pending change |
| POST | `/api/v1/workspaces/{id}/billing/checkout/` | Start subscription checkout |
| POST | `/api/v1/workspaces/{id}/billing/change-plan/` | Upgrade or schedule a downgrade |
| POST | `/api/v1/workspaces/{id}/billing/credit-packs/checkout/` | Buy a credit pack |
| POST | `/api/v1/workspaces/{id}/billing/credit-packs/confirm/` | Confirm a pack after redirect |
| POST | `/api/v1/workspaces/{id}/billing/portal/` | Stripe Customer Portal link |
| GET | `/api/v1/{workspace_id}/credits/balance/` | Credit balance (also runs the period grant) |
| GET | `/api/v1/{workspace_id}/credits/ledger/` | Credit ledger |
| POST | `/api/v1/billing/stripe/webhook/` | Stripe webhook |
| POST | `/api/v1/billing/webhooks/revenuecat/` | RevenueCat webhook |

Platform admin endpoints (`/api/v1/platform/credits/…`, workspace inspect and provision) are in `apps/platform`.

### `usage` block in the billing summary
From `usage_snapshot()` in [usage.py](../backend/apps/billing/entitlements/usage.py):
- `seats` (used, limit, pending invites)
- `contacts`
- `emails_month`
- `badge_scans` (card + badge OCR this UTC month)
- `digital_cards`
- `ai_credits` (balance, plan / purchased split, monthly grant, plan spent)

---

## 10. Frontend

Both apps have the same structure; Olai paths are shown.

| File | Role |
|---|---|
| [olai-frontend/lib/pricingPlans.ts](../olai-frontend/lib/pricingPlans.ts) | Static plan cards, comparison tables, credit packs, `stripeLookupKeyForPlan`, `planIdFromBilling` |
| `olai-frontend/pages/events/[workspaceId]/settings/plans/index.tsx` | Plans page: segment / region / interval tabs, checkout and change plan |
| `olai-frontend/pages/events/[workspaceId]/settings/billing.tsx` | Current plan, usage, credits, top-ups, portal |
| `olai-frontend/lib/apiClient.js` | Billing API calls |
| `components/onboarding/IndividualPlanPaywall.tsx` | Paywall for individual workspaces without a subscription |
| `components/leads/IndividualContactsLimitDialog.tsx` | Contacts-limit upgrade prompt (the only plan-limit dialog) |

`individualCheckoutPlans()` returns **Solo only**, so Lite, Pro, Elite and Host are shown but can't be bought from the individual flow.

---

## 11. Configuration

| Setting | Default | Purpose |
|---|---|---|
| `STRIPE_SECRET_KEY`, webhook secret | — | Stripe enabled when set |
| `STRIPE_PRICE_LOOKUP_KEYS` | `team_business_usd_monthly` | Offerable plans; the first is the default |
| `STRIPE_TRIAL_DAYS` | `0` | Trial length (off) |
| `PLAN_ENFORCEMENT_MODE` | `off` | `off` / `soft` / `hard` |
| `PRODUCT_CREDITS_PRIMARY` | `True` | Flat product credit charges |
| `CREDIT_RATES` | see §6 | Credits per action and vendor rates |
| RevenueCat secret / auth header | — | RevenueCat enabled when set |

See also [RAILWAY_ENV_VARS.md](../RAILWAY_ENV_VARS.md) and [helpdocs/docs/api/billing-onboarding.md](../helpdocs/docs/api/billing-onboarding.md).

---

## 12. Known gaps and gotchas

1. **Enforcement is off by default.** Only `always_enforce` gates block. The credit-balance check is skipped as well.
2. **Card OCR costs credits**, and `badge_scans` counts card and badge scans together.
3. **The CSV and `PLAN_CATALOG` disagree** for `individual_solo` (credits and contacts).
4. **Credit packs are USD only.** The INR fallback in the billing summary returns the USD ladder.
5. **No trials** in practice, and **no seat quantity** in checkout (always 1).
6. **Team add-ons** (extra user, extra event workspace) are in the CSV but can't be bought.
7. **Many features are ungated:** CRM, calendar, import/export, card branding and design, analytics.
8. **RevenueCat maps only the Solo products** explicitly. Other mobile products rely on token matching.

---

## 13. Tests

[backend/apps/billing/tests/](../backend/apps/billing/tests/) covers:
- entitlements and gates
- Stripe webhooks, customers, checkout onboarding and change plan
- RevenueCat webhooks
- the credit ledger, pools, grants, packs, rates and product credits
- phase 2 / 3 quotas

Related tests live in `leads/tests` (card scan, contacts limit), `users/tests` (seat and card limits), `onboarding/tests` (individual paywall) and `platform/tests` (credits).
