# PostPilotR API

NestJS 12 backend for PostPilotR. `API.yml` defines the intended API contract;
its operations are not necessarily implemented in the backend yet.

## Database foundation

Copy `.env.example` to `.env` and set `DATABASE_URL` to a PostgreSQL connection
for the intended environment. The application validates its configuration at
startup and closes the shared Prisma 8 client during shutdown. Keep credentials
outside version control. For Supabase, use a connection compatible with the
deployment's pooling and networking configuration.

The contract lives in `src/prisma/contract.prisma` and the Prisma CLI config in
`prisma.config.ts`. The initial migration creates a temporary `MigrationProbe`
table to exercise the migration pipeline; Prisma tracks migration history in its
own metadata. The business data model will be introduced incrementally. For a
new database, emit and review a migration before applying it:

```bash
npx prisma contract emit
npx prisma migration plan --name init
npx prisma db migrate
```

Run the final command only against the intended database after reviewing the
generated migration. Commit migration packages in `migrations/app` and their
snapshots in `migrations/snapshots`. Apply migrations as a deployment step,
not automatically when application instances start. For subsequent plans,
check the origin and `db` ref: planning does not automatically use the most
recent migration on disk. An existing database needs a separately reviewed
adoption process; never assume its schema is empty.

## Development

Set `SUPABASE_JWT_ISSUER` to the HTTPS Auth issuer without a trailing slash,
`SUPABASE_JWT_AUDIENCE` to the expected audience, and
`SUPABASE_WEBHOOK_SECRET` to a random secret of at least 32 bytes. The API
validates Supabase JWTs with the issuer's JWKS and requires an active business
identity on protected routes. `/me` reads and updates the caller's profile.

### Identity event relay

Supabase database webhooks do not provide the signing and ordering protocol
used by this API. The relay in `ops/identity-relay` supplies it through an
outbox written transactionally by a trigger on `auth.users`. Review
`ops/identity-relay/install.sql`, then have an authorized database operator
apply it to the Supabase database. After installation, the operator runs
`SELECT postpilot_identity.enqueue_existing();` once to enqueue existing
users. The trigger records subsequent changes, including deletions.

Create a dedicated relay database role and grant it only `USAGE` on schema
`postpilot_identity` and `SELECT`, `UPDATE`, `DELETE` on its `outbox` table.
Run `node ops/identity-relay/relay.mjs` as a continuously supervised process,
using the backend image with its command overridden. Set
`IDENTITY_RELAY_DATABASE_URL`, `IDENTITY_RELAY_ENDPOINT` (the HTTPS URL
ending in `/webhooks/supabase`), and the same `SUPABASE_WEBHOOK_SECRET` as the
API. Use a TLS database connection, protect the credentials, and monitor the
outbox backlog and `attempts`. Failed deliveries remain queued for retry.
The first release expects email-bearing identities; events without an email
remain queued until the identity or integration is corrected. Do not reset the
outbox sequence: versions must remain increasing after backup and restore.
The webhook contract is a relay protocol, not Supabase's native webhook format.

Platform roles are stored on the business user, independently of brand roles.
New users receive `USER`. To provision or revoke an `ADMIN`, an authorized
operator must update `public."BusinessUser"."role"` directly through a
controlled database administration procedure, identify the row by its verified
`subject`, and audit the change. Never expose this operation to self-service
profile updates. Platform analytics, sales statistics, and brand access rules
are implemented in their respective later stories.

The shared social account module is disabled by default. To enable its routes,
set `SOCIAL_ACCOUNTS_ENABLED=true`, a canonical base64-encoded 32-byte
`SOCIAL_TOKEN_ENCRYPTION_KEY`, an HTTPS `SOCIAL_OAUTH_CALLBACK_URL`, and
comma-separated exact HTTPS `SOCIAL_OAUTH_REDIRECT_URLS`. LinkedIn member OAuth
can be registered with `LINKEDIN_ENABLED=true`, `LINKEDIN_CLIENT_ID`,
`LINKEDIN_CLIENT_SECRET` and `LINKEDIN_API_VERSION`; unregistered platforms
return 501. X can be registered with `X_ENABLED=true`, `X_CLIENT_ID` and
`X_CLIENT_SECRET` (check its current paid access and usage limits). Pinterest
can be registered with `PINTEREST_ENABLED=true`, `PINTEREST_CLIENT_ID` and
`PINTEREST_CLIENT_SECRET`. TikTok can be registered with `TIKTOK_ENABLED=true`,
`TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` and a TikTok-verified HTTPS
`TIKTOK_VERIFIED_MEDIA_PREFIX`. Token
refresh, remote revocation and publication orchestration
remain unimplemented. Do not enable this module for production until those
integrations are complete and reviewed.

The queue and Assets modules are disabled by default. `QUEUES_ENABLED=true`
enables the four queues and requires `REDIS_URL`. `ASSETS_ENABLED=true` enables
the Assets module and queues together; it additionally requires `B2_ENDPOINT`,
`B2_REGION`, `B2_BUCKET`, `B2_KEY_ID` and `B2_APPLICATION_KEY`. The initial
media processor accepts JPEG, PNG and WebP images for image, logo and
illustration assets. Redis recovery and Backblaze integration have not been
verified against live services. Deleted assets are checked repeatedly to remove
uploads that arrive after the first cleanup; this retains tombstones and job
history indefinitely and creates ongoing storage API calls. Review its
operational cost and retention policy before production use; see
`src/assets/README.md`.

Brands are created with one owner membership in the same transaction. A
`USER` can access and change only their own active brands; a platform `ADMIN`
can list, read, update and archive all active brands for moderation. Brand
membership roles are distinct from the platform role. Archiving is logical and
does not remove membership or historical data. Member invitations and additional
active memberships are outside v1.

```bash
npm ci
npm run start:dev
```

The application listens on port 3000 by default. Set `PORT` to override it.
Use `npm run build` and `npm run start:prod` for a production build.

## Checks and tests

| Command                          | Purpose                                                                           |
| -------------------------------- | --------------------------------------------------------------------------------- |
| `npm run test:unit`              | Unit tests named `*.test.ts`                                                      |
| `npm run test:integration`       | Nest module integration tests named `*.integration-test.ts`                       |
| `npm run test:identity-relay`    | Relay tests; set `IDENTITY_TEST_DATABASE_URL` to a disposable PostgreSQL database |
| `npm run test:e2e`               | HTTP end-to-end tests named `*.e2e-test.ts` in `test/`                            |
| `npm run test:policy`            | Tests for PR title/changelog policy                                               |
| `npm run lint`                   | Oxlint checks                                                                     |
| `npm run format:check`           | Prettier check without writing files                                              |
| `npm run build`                  | Backend TypeScript build                                                          |
| `npm run client:build`           | Generate the TypeScript client and compile it                                     |
| `npm run client:check-generated` | Check that committed client sources match `API.yml`                               |

`npm test` runs unit tests. Husky and lint-staged format staged supported files
before each commit. Pull requests must use a scoped Conventional Commit title and add
a new bullet under `Unreleased` in `CHANGELOG.md` for every substantive change.
Changes to `API.yml` or `packages/typescript-client/` require the `api` or
`client` title scope. Use squash merges so the pull request title becomes the
release commit message.

## TypeScript client releases

The generated workspace is `@tsanta22kyle/postpilotr-client`. Run
`npm run client:generate` after editing `API.yml`, and review the generated
changes along with the contract. The package is published to GitHub Packages
only after a PR is merged into `preproduction` or `production`:

- `feat(api):` / `feat(client):` creates a minor release.
- `fix(...)` and `perf(...)` with either scope create a patch release.
- A breaking change (`!` or `BREAKING CHANGE`) creates a major release.
- Other scopes do not publish the client.

`preproduction` publishes SemVer versions on npm dist-tag `preproduction`;
`production` publishes/promotes versions on `latest`. This lets `preproduction`
release before the `production` branch exists. These are separate npm
channels, not `-preproduction.N` SemVer prereleases. GitHub Releases and tags
use `typescript-client-v<version>`.

Frontend setup for GitHub Packages (use a read-only token with access to this
package):

```ini
# .npmrc
@tsanta22kyle:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
```

```bash
npm install @tsanta22kyle/postpilotr-client
```

Then import `createPostPilotRClient` from the package. The token should be
provided through the developer's environment or CI secret, not committed.

## Backend image

Merged PRs to `preproduction` and `production` publish
`ghcr.io/tsanta22kyle/postpilotrapi` with an immutable commit SHA tag and a
moving `preproduction` or `latest` channel tag, after backend checks pass.

## Repository setup required

- Create `preproduction`; create `production` when ready. Both branch names are
  already configured in release workflows.
- Require the CI checks and DeepSource status in branch protection, and enable
  squash merging.
- Activate this repository in DeepSource and enable its JavaScript/TypeScript
  and Docker analyzers. The committed `.deepsource.toml` supplies analyzer
  configuration; the GitHub integration must be enabled by an owner.
- Give frontend developers or their CI a token with read access to the private
  GitHub package. Publishing uses the workflow's `GITHUB_TOKEN`.
- Grant repository Actions permission to create releases and publish packages.
  GHCR package visibility/access may need to be set to match the intended
  consumers.

## Observability

The app is instrumented with NestJS Observe. Run `npx @nestjs/observe link` and
approve the browser code to write `OBSERVE_APP_KEY` and `OBSERVE_APP_SECRET` to
`.env`; production should receive them as environment variables.
