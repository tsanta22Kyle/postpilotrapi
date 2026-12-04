# Facebook Page adapter

This isolated adapter implements the shared `SocialProvider` interface and
member-authorized Page `TEXT` and single `IMAGE` publication requests. It is
not registered or connected to the publication workflow. No real Meta app,
account, Page or permission has been tested.

Supply an app ID and app secret through server-side secrets, and a supported
Graph API version such as `v27.0`; verify the version again before deployment.
Register the exact HTTPS callback URI with Facebook Login. Page operations need
the permissions `pages_show_list`, `pages_read_engagement` and
`pages_manage_posts`, plus the Page's `CREATE_CONTENT` or equivalent task.
Standard versus Advanced Access and App Review depend on the registered app and
intended users. The adapter reads granted permissions and obtains a **Page**
token on the backend; tokens must never reach the browser, logs or job payloads.

The OAuth callback creates an expiring, single-use Page-selection state bound to
the initiating user and brand. The provider's user token is encrypted on the
server. The client lists only eligible Page IDs and names, then explicitly
selects one Page; its permissions, identity and task are checked again before
its Page token is encrypted and stored. Provider pagination uses cursor values
against the fixed Graph host and never follows a provider-supplied URL. The
client receives no user or Page token. The adapter's ordinary `exchange` method
refuses implicit selection.

**OAuth compatibility is not verified:** Meta's
[manual login guide](https://developers.facebook.com/docs/facebook-login/guides/advanced/manual-flow/)
documents a GET token exchange with the app secret in the query string; this
adapter currently sends a POST form to avoid emitting the secret in a URL.
The guide does not document PKCE for this web flow, although the adapter sends
the shared PKCE values. Confirm Meta's current supported POST and PKCE behavior
with the actual app before registering the adapter. If a GET with secret-bearing
query parameters is required, ensure every HTTP tracing, proxy and error path
redacts the query before using it. Do not enable this adapter until these
questions are resolved. Token refresh, long-lived
Page token exchange, token expiry inspection, provider revocation and automatic
reconnection remain to be implemented.

`publish` accepts an authorized Page ID, its server-side Page token, approved
text and optional bytes from a ready authorized asset. Image publication uses
multipart upload, accepts JPEG, PNG, GIF, BMP or TIFF, and enforces the
documented 10 MB maximum. The caller must verify file content and asset
ownership before supplying bytes. Never automatically retry an uncertain post
creation: a network failure or server error during submission is classified as
`UNKNOWN_OUTCOME`; reconcile where supported or require manual resolution.
The surrounding publication worker must persist attempt state and prevent
duplicate sends. The feed/photo permalink is derived from the returned ID and
needs live verification.

For a manual smoke test, configure a reviewed test app and dedicated Page,
authorize one eligible Page, verify the resulting Page token and granted
permissions, then explicitly approve and publish one text and one image post.
Inspect the returned IDs, links, Page visibility and token expiry; test revoked
permissions and rate limiting without exposing secrets. This uses live provider
resources and requires operator-provided access.

Sources: [Facebook Login](https://developers.facebook.com/docs/facebook-login/guides/advanced/manual-flow/),
[Page access tokens](https://www.postman.com/meta/facebook/request/bqfxwbp/get-access-tokens-of-pages-you-manage),
[Page feed](https://developers.facebook.com/docs/graph-api/reference/page/feed/),
[Page photos](https://developers.facebook.com/docs/graph-api/reference/page/photos/),
[token lifetimes](https://developers.facebook.com/docs/facebook-login/guides/access-tokens/get-long-lived/),
and [error handling](https://developers.facebook.com/docs/graph-api/guides/error-handling).
