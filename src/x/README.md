# X adapter

This isolated adapter supports OAuth 2.0 authorization-code flow with PKCE
for a confidential X application, current-user discovery, token refresh, and
text or one still-image publication. Registration is opt-in; it is not yet
connected to the publication worker, and no live X app, credentials, account,
quota or test post have been exercised.

Set `SOCIAL_ACCOUNTS_ENABLED=true` and `X_ENABLED=true` to register it. Supply
the confidential application's client ID and secret from
server-side secrets; enable OAuth 2.0 and register the exact HTTPS callback.
The requested scopes are `tweet.read`, `tweet.write`, `users.read`,
`offline.access` and `media.write`. An access token normally lasts around two
hours; `offline.access` permits refresh. The caller must serialize refreshes,
atomically persist any rotated replacement refresh token and handle an ambiguous
refresh outcome without blindly replaying it. The existing social-account
service does not yet provide this token-rotation integration.

`publish` receives an authorized account's server-side user token and approved
content. The image path uploads one ready, authorized JPEG, PNG or WebP through
`POST /2/media/upload`, then references its media ID in `POST /2/tweets`.
The documented `tweet_image` limit is 5 MB; the adapter conservatively caps
input at 5,000,000 bytes. The caller must validate image contents and ownership.
Animated GIF, video and multiple attachments are outside this adapter. The
25,000-character input guard is an application bound, not X's weighted post
length calculation; the provider may reject text earlier.

The caller must persist publication attempt state, fence concurrent workers
and prevent duplicate dispatch. A timeout or server error while creating a
post is `UNKNOWN_OUTCOME` and is not automatically retryable. Reconcile using
the granted API capabilities or require manual resolution; the API does not
offer an assumed exactly-once guarantee. If media upload returns pending
processing, the adapter returns `MEDIA_PROCESSING` with its media ID and does
not publish; status polling and resuming with that existing ID must be added to
the shared publication workflow. A 401/403 indicates the caller should check
token validity, scopes and account entitlement; not every 403 means an expired
token. Explicit 429 responses expose a positive Retry-After value in seconds.
The feed link is derived from the returned post ID and needs live verification.

As of the research date, X documents a credit-based pay-per-use API; its pricing
page lists $0.015 per ordinary post-create request and $0.200 for a post create
with a URL. Other endpoints and conditions may incur charges, and prices,
limits, account entitlements and product access can change. Check the actual
Developer Console and approve budget/limits before enabling it. Do not assume
that plan access or media upload entitlement is available for this project.

For a smoke test, configure an approved app, callback and server-side secrets,
connect a dedicated authorized X user, then explicitly approve one text post
and one still-image post. Confirm scopes, credit consumption, returned IDs,
permalinks, visibility, token refresh and revocation behavior. This uses a live
account and may incur charges.

References: [OAuth 2.0 PKCE](https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code),
[current user](https://docs.x.com/x-api/users/get-my-user),
[media upload](https://docs.x.com/x-api/media/upload-media),
[post creation](https://docs.x.com/x-api/posts/create-post),
[media limits](https://docs.x.com/x-api/media/quickstart/best-practices),
and [pricing](https://docs.x.com/x-api/getting-started/pricing).
