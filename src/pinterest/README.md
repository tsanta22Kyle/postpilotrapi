# Pinterest adapter

The adapter implements Pinterest's confidential authorization-code flow with
platform-owned `PINTEREST_CLIENT_ID` and `PINTEREST_CLIENT_SECRET`, server-side
token exchange and refresh. It requests `user_accounts:read`, `boards:read`,
`boards:write`, `pins:read` and `pins:write`: the current Pinterest OpenAPI
lists the latter four for Pin creation. The shared social-account service owns
the callback, state validation, encryption and brand authorization; never send
provider tokens to the browser or put them into queue payloads. Pinterest's
published authorization-code guide does not document PKCE parameters; this
adapter uses that confidential flow and does not claim PKCE protection. State
must still be single-use and bound to the approved callback by the caller.

`listBoards` exposes one bounded provider page and its opaque bookmark for an
explicit user selection. `publish` requires that exact board ID, verifies it
with the account token, and creates a single image Pin using a provider-fetchable
HTTPS image URL. The caller must ensure that the asset belongs to the brand,
is ready, and remains available to Pinterest for the fetch. Bare text posts,
video, ad-only boards and implicit/default board selection are unsupported.
The Pinterest `link` field is a user-supplied destination, not the resulting Pin
permalink; the adapter constructs the latter from the returned Pin ID.

The adapter does not implement durable scheduling, per-brand board-discovery
routes, token refresh persistence, publication idempotency, delivery fencing,
provider reconciliation, or a live sandbox test. The calling publication module
must persist the attempt before dispatch, prevent concurrent/repeated sends and
must not blindly retry `UNKNOWN_OUTCOME`: a timeout, server error or malformed
success after `POST /pins` can mean a Pin was already created. HTTP 429 is
reported as retryable with a bounded `Retry-After` when present; authentication
or access failures require reconnecting or checking Pinterest permissions.
Provider failures are sanitized and do not include tokens, signed URLs or
response bodies. Token exchange/refresh network failures are also treated as
unknown outcomes because a one-time grant or rotating token may be consumed.

For release, register the app and exact callback, configure the two secrets via
the deployment environment, and confirm granted scopes and access tier. The
official sandbox documents Pin and board endpoints, but the project has not
verified credentials, app approval, live rate limits, supported media size or a
real account. A manual smoke test should connect a permitted test account,
page through its boards, explicitly select one, publish a permitted image once,
inspect the returned Pin and confirm rate-limit/permission handling without
exposing secrets. Do not enable production dispatch before those checks.

References: [Pinterest authentication](https://developers.pinterest.com/docs/getting-started/set-up-authentication-and-authorization/),
[official v5 API description](https://github.com/pinterest/api-description/blob/main/v5/openapi.yaml),
[boards and Pins](https://developers.pinterest.com/docs/work-with-organic-content-and-users/create-boards-and-pins/),
[pagination](https://developers.pinterest.com/docs/reference/pagination/), and
[sandbox](https://developers.pinterest.com/docs/developer-tools/sandbox/).
