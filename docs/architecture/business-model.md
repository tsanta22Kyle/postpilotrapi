# Initial commercial model

Decision recorded on 2026-12-04. The following is a product specification, not
an assertion that billing, subscriptions, quotas or sales analytics have been
implemented.

- The free tier permits two distinct social platforms and three posts published per month across all brands of the account. A post counts once at its first successful publication, even when published to multiple accounts or platforms.
- Campaigns are unavailable on the free tier in production.
- These restrictions are disabled in non-production environments.
- Three paid subscription prices and each tier's monthly post and distinct
  platform limits will be supplied through environment variables. Actual
  amounts, currency and billing provider require a separate decision before
  checkout is enabled.
- The preliminary policy names are `BILLING_PLAN_1_PRICE`,
  `BILLING_PLAN_2_PRICE`, `BILLING_PLAN_3_PRICE`, and each plan's matching
  `BILLING_PLAN_n_PLATFORM_LIMIT` and `BILLING_PLAN_n_POST_LIMIT`. A limit may
  be a positive integer or `unlimited`; prices are positive decimal strings.
  These names are not a payment integration or an active enforcement switch.

## Implementation requirements

- Define a trusted production environment indicator at startup; never let a
  client request disable enforcement. Fail closed on ambiguous production
  configuration.
- Associate entitlements with an authorized account and check limits on the
  server before creating or scheduling protected resources. Enforce quotas
  atomically under concurrent requests, and preserve durable usage history.
- Apply calendar-month boundaries in the account owner's configured timezone.
  Failed or cancelled attempts that never publish successfully do not count;
  retries and later successful destinations of an already counted post do not
  consume another unit. Persist the timezone and period used for each charge
  so changing the profile timezone cannot rewrite historical usage.
- Reserve quota atomically before provider dispatch to prevent concurrent
  successes from exceeding the allowance, then convert the reservation on the
  first confirmed success. Destinations of the same post share one reservation.
  Do not release an unknown provider outcome without reconciliation. Handle
  a provider response that crosses a month boundary before enabling the flow.
- Add a billing-provider integration, verified webhooks, subscription state,
  payment lifecycle and reconciliation before calculating revenue or exposing
  administrator sales metrics. A configured price is not evidence of a sale.
- Validate configured amounts and currency at startup, keep credentials in
  secrets, and record plan changes and entitlement decisions without exposing
  payment details to ordinary users.
- Test free-tier enforcement in production mode, non-production bypass,
  concurrent quota boundaries, monthly rollover, cancellations, plan changes
  and payment webhook replay before enabling the commercial model.
