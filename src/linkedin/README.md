# LinkedIn adapter

This adapter implements the shared `SocialProvider` OAuth interface for a
LinkedIn **member** and an independent publication method for member text and
single-image posts. Registration is opt-in; no live provider or credentials
have been exercised.

Set `SOCIAL_ACCOUNTS_ENABLED=true` and `LINKEDIN_ENABLED=true` to register the
adapter. Supply the LinkedIn application client ID and secret from secrets,
and a currently supported `YYYYMM` API version. The registered callback must
exactly match the API's configured HTTPS callback. Request LinkedIn's Sign In
with LinkedIn using OpenID Connect and Share on LinkedIn products, granting
`openid`, `profile` and `w_member_social`. Product access and app approval must
be checked in the LinkedIn developer portal. Do not put credentials in logs,
client responses or job payloads.

`publish` takes an authorized member ID, a token loaded by trusted server-side
code, text, and optionally bytes and metadata for a ready, authorized asset.
It supports JPEG, PNG and GIF with fewer than 36,152,320 pixels; the additional
20 MiB byte limit is an application limit, not a statement of a LinkedIn limit.
The caller must validate that asset bytes and dimensions match the verified
stored asset. Upload URLs are restricted to LinkedIn's documented HTTPS upload
host and redirects are refused. The response includes the provider URN and a
feed URL derived from that URN; verify the URL in the live smoke test.

The adapter performs no automatic post retry. Persist a publication attempt and
use the shared queue's fencing/idempotency controls before invoking it. A
transport failure or server error during post creation is `UNKNOWN_OUTCOME`
and must not be blindly retried: reconcile if the account's granted permissions
support it, otherwise surface the uncertainty for manual handling. Explicit 429
responses expose Retry-After when it is a positive number of seconds. Token
expiry and revoked permissions surface as `UNAUTHORIZED`; the caller must mark
the account for reconnection. The adapter does not implement token refresh,
organization page selection/permissions, analytics, status polling for a
pending image, or provider-side duplicate detection. Those remain necessary to
complete US #22 and integrate publication end to end.

For a manual smoke test, use an approved LinkedIn developer app and a dedicated
authorized test member, configure the matching HTTPS callback and application
secrets, connect the member, then publish one explicitly approved text post and
one small approved image. Confirm returned URNs, feed links and expected account
visibility, then revoke access and confirm failures are surfaced without
leaking tokens. This uses real provider resources and must be run only when the
operator supplies appropriate access.

References: [OAuth authorization code flow](https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow),
[PKCE](https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow-native),
[Posts API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api),
[Images API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api),
and [access tiers](https://learn.microsoft.com/en-us/linkedin/marketing/increasing-access).
