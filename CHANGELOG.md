# Changelog

Notable changes to the PostPilotR backend are recorded here. Entries are added under `Unreleased` for every substantive codebase change, including bug fixes, features, tests, infrastructure, documentation, and maintenance. Client release versions and release notes are generated from Conventional Commits by semantic-release.

## Unreleased

### Added

- Added tested analytics aggregation for authorized brand snapshots, explicit missing/partial data and local-date boundaries; provider collection and the overview endpoint remain unimplemented.
- Added brand-authorized generation status and cancellation routes with persistent stage state; generation submission and AI execution remain unavailable.
- Added brand-scoped publication listing, retrieval and pre-dispatch cancellation with policy checks; scheduling and retry explicitly remain unavailable until provenance, quotas and dispatch are integrated.
- Added publication persistence and draft content-snapshot fields for independent social-account attempts; safe scheduling and provider execution remain outstanding.
- Added campaign planning draft retrieval and replacement, stable item IDs, ownership checks and idempotent approval that creates planned posts; AI generation remains unavailable.
- Added PostgreSQL planning persistence and tests for brand isolation, concurrent approval, planned-post creation and subsequent post transitions.
- Added an OpenAI SDK adapter for validated structured text and image generation or editing with sanitized errors and no implicit SDK retries; asset storage, budget controls and orchestration remain to be integrated.
- Added strict JSON Schema validation and an opt-in AI provider module with an injected asset-store boundary; no paid provider calls are made by tests.
- Added generation request snapshots and durable effect markers, plus separate text-provider configuration and explicit input/output limits; paid execution remains disabled pending budget reservations and worker integration.
- Documented the account-wide free tier (two distinct social platforms, three posts per calendar month in the user's timezone counted at first successful publication and no campaigns), non-production bypass and three environment-configured paid prices and quotas; billing and quota enforcement are not yet implemented.
- Added tested pure plan-configuration and entitlement decisions, including frozen per-post billing periods and fail-closed environment names; transactional quota reservation and payment integration are still required.
- Added a tested quota reservation coordinator for shared post attempts, uncertain outcomes and monthly boundaries; durable storage, cross-process locking and enforcement remain outstanding.
- Added an opt-in TikTok photo adapter and creator-info endpoint with explicit privacy, consent and disclosure inputs; publication orchestration, provider audit and live verification remain outstanding.
- Added an isolated Instagram image publishing adapter with mocked HTTP tests; OAuth exchange, professional account selection and live verification remain outstanding.
- Added versioned layered design document retrieval and replacement with strong ETags, transactional stale-write rejection and same-brand ready asset validation.
- Preserved design-version asset references and added PostgreSQL and HTTP tests for concurrent edits and `If-Match` handling; asynchronous preview rendering remains unavailable.
- Added a tested Sharp preview renderer for supported raster, rectangle and text layers; queue, generation and stored-preview integration remain outstanding.
- Added post draft creation, retrieval, cursor/date/status filtering, updates and draft deletion with brand isolation and status transition checks.
- Added transactional validation and persistence of same-brand ready reference assets and campaign links, with PostgreSQL ownership and lifecycle tests.
- Prevented deletion of assets referenced by posts and clear a brand kit logo reference transactionally when its asset is deleted.
- Added an opt-in Pinterest OAuth and image publishing adapter and an authorized, paginated board discovery endpoint; token rotation, publication orchestration and live verification remain outstanding.
- Added an opt-in X OAuth and text/image publishing adapter with mocked HTTP tests and documented per-post pricing; token rotation, publication orchestration and live verification remain outstanding.
- Added brand kit retrieval and full replacement for colors, fonts and visual guidelines, including transactional verification of ready, same-brand logo assets.
- Added PostgreSQL brand kit persistence, migration and tests for input validation, logo ownership/readiness and brand isolation.
- Added an unregistered Facebook Page OAuth and text/photo adapter with simulated HTTP tests; token exchange compatibility and live provider verification remain unresolved.
- Added an opt-in LinkedIn member OAuth and text/image publication adapter with mocked HTTP tests and documented permissions; publication orchestration and live verification remain outstanding.
- Added social OAuth groundwork with one-use state, PKCE, allowlisted redirects, encrypted tokens, brand isolation and local disconnect; provider registration, token refresh and remote revocation remain outstanding.
- Added a Backblaze B2 storage adapter for object-scoped signed uploads, version-specific reads, metadata checks and paginated deletion of object versions.
- Added opt-in queue and Assets modules, including image metadata inspection, WebP variants, durable processing, deferred deletion and recurring cleanup of late uploads; real Redis/B2 verification remains outstanding.
- Added opt-in social account routes with encrypted OAuth state and token storage; provider registration and remote token lifecycle remain outstanding.
- Added named BullMQ producer foundations for AI, design, assets and publishing, with identifier-only payloads, retry policies and cancellation signals.
- Added PostgreSQL job reservation, idempotency conflict detection, fenced worker leases, recovery queries and atomic cancellation state changes; Redis recovery testing remains outstanding.
- Documented official OAuth, publishing, format, permission and review requirements for all six social providers, including TikTok consent and Pinterest board-selection gaps.
- Added campaign creation, listing, retrieval, updates and archival with cursor pagination, brand authorization and stable response mapping.
- Added campaign input, date range, platform and status validation, PostgreSQL persistence and migration, including isolated ownership and archive conflict tests.
- Documented initial platform-managed text and image provider choices, alternatives, pricing assumptions, data controls, adapter contracts and outage handling.
- Added brand context retrieval and full replacement for the authenticated brand owner or platform administrator.
- Persisted brand audience, voice, objectives, messages, competitors, products, services, summaries and source notes with a reviewed Prisma migration.
- Added context input validation, stable empty collection defaults and PostgreSQL tests for isolation, replacement and persistence.
- Added brand creation, access, updates, archival and cursor pagination with owner isolation and platform administrator moderation.
- Added Supabase JWT verification, platform roles, identity synchronization and current-user profile routes, with a durable signed identity-event relay.
- Documented public identity-webhook and social OAuth callback contracts and regenerated the TypeScript client.

- Added a temporary migration probe table and initial Prisma migration to exercise database checks.
- Added validated application configuration, a shared Prisma runtime with graceful shutdown, and RFC 9457 HTTP errors.
- Established feature-first NestJS organization, added the core module scaffold, and reserved the Prisma 8 contract and `migrations/app` paths without feature-level entity folders.
- Updated the publication API contract for all-or-nothing multi-account scheduling, per-account results, and separate retries; regenerated the TypeScript client.
- Added a frontend handoff guide for the post creation, asynchronous generation, scheduling, and social publication lifecycle.
- Established a project-wide changelog policy and required release-note checks for backend changes and API/client changes.
- Added an OpenAPI placeholder and generated TypeScript client workspace for GitHub Packages.
- Documented the v1 API endpoints and regenerated the TypeScript client to match the contract.
- Excluded compiled client build output from version control while retaining generated TypeScript sources.
- Added production Docker image build and repository setup documentation for CI, client consumption, releases, and GHCR.

### Changed

- Documented x responsibilities and behavior.

- Documented tiktok responsibilities and behavior.

- Documented social-accounts responsibilities and behavior.

- Documented queues responsibilities and behavior.

- Documented publications responsibilities and behavior.

- Documented posts responsibilities and behavior.

- Documented planning responsibilities and behavior.

- Documented pinterest responsibilities and behavior.

- Documented linkedin responsibilities and behavior.

- Documented instagram responsibilities and behavior.

- Documented generations responsibilities and behavior.

- Documented facebook responsibilities and behavior.

- Documented designs responsibilities and behavior.

- Documented core responsibilities and behavior.

- Documented campaigns responsibilities and behavior.

- Documented brands responsibilities and behavior.

- Documented brand-kit responsibilities and behavior.

- Documented brand-context responsibilities and behavior.

- Documented billing responsibilities and behavior.

- Documented assets responsibilities and behavior.

- Documented ai-providers responsibilities and behavior.

- Documented account responsibilities and behavior.

- Separated X token lifetime and media processing checks.

- Separated TikTok response error and data checks.

- Reused bounded provider identity and token checks.

- Reused Pinterest account and board field checks.

- Reused Facebook Page publishing task validation.

- Separated original storage object metadata validation.

- Separated planning item identifier validation.

- Clarified Pinterest board page size parsing.

- Separated Pinterest token lifetime validation.

- Separated preview image loading and overlay rendering.

- Separated design layer content and asset checks.

- Clarified campaign list validation.

- Separated first-success quota consumption.

- Separated terminal asset processing failure handling.

- Separated post listing date range validation.

- Reused bounded design layer text and canvas dimension checks.

- Clarified post creation format and brief validation.

- Separated Facebook publication result and link validation.

- Separated encrypted token envelope validation.

- Clarified Pinterest retry and board response parsing.

- Separated Instagram response decoding.

- Separated generation target layer validation.

- Separated Observe and Supabase configuration checks.

- Clarified campaign text and calendar validation.

- Separated brand pagination limit validation.

- Separated exact-key object version collection.

- Mapped supported asset MIME types to filename extensions.

- Documented identity webhook signature verification.

- Separated TikTok HTTP error classification and response decoding.

- Separated planning transition and approved post edit rules.

- Separated Instagram Page validation and publishing eligibility.

- Separated AI image reference loading and result decoding.

- Separated X media, publication and response checks.

- Clarified OAuth callback fields and provider avatar validation.

- Separated queue cancellation and failure completion.

- Separated planning platform, type and identifier checks.

- Separated LinkedIn upload, publication and response checks.

- Clarified Facebook response decoding and retry handling.

- Separated design layer content and asset validation.

- Separated brand kit logo and guideline checks.

- Separated quota outcome and transition validation.

- Clarified durable queue recovery cursor handling.

- Separated authorized publication record loading.

- Separated publication integration fixture cleanup.

- Separated publication destination option checks.

- Documented the bounded post query filter exception.

- Clarified Pinterest OAuth configuration and URL checks.

- Clarified provider timeout validation and error status handling.

- Separated X provider profile validation.

- Clarified TikTok creator, media and profile validation.

- Clarified OAuth selection and connected account checks.

- Separated Facebook Page selection input validation.

- Separated waiting job removal from durable cancellation.

- Separated publication retry eligibility checks.

- Clarified destination and consent validation.

- Separated post reference asset validation.

- Clarified post input and filter validation.

- Clarified planning date parsing.

- Separated Pinterest board pagination validation.

- Separated Pinterest profile validation.

- Clarified Instagram configuration and container status checks.

- Separated generation cancellation reconciliation.

- Clarified preview image signatures and layer rendering.

- Separated design asset validation and reference creation.

- Clarified campaign edit and date rules.

- Documented campaign persistence defaults.

- Clarified brand pagination and role mapping.

- Separated quota isolation and consumed post checks.

- Clarified asset identifiers, derivatives and missing object handling.

- Clarified uploaded object and cleanup intent checks.

- Clarified asset cleanup intent validation.

- Clarified AI provider token usage validation.

- Configured ECMAScript module parsing for repository analysis.

- Separated LinkedIn token and profile validation.

- Clarified Instagram Page selection and pagination.

- Clarified Facebook Page selection and pagination.

- Separated TikTok publication and token validation.

- Separated Pinterest token and board validation.

- Separated queue failure and cancellation handling.

- Clarified durable job idempotency and cancellation decisions.

- Separated B2 endpoint and configuration checks.

- Separated image format and dimension checks.

- Separated asset list filter validation.

- Clarified active cleanup job validation.

- Documented generation request validation and defaulting rules.

- Isolated validation of short-lived Facebook Page selection credentials.

- Isolated Instagram image URL allowlist validation.

- Clarified generation cancellation status decisions.

- Reused campaign platform and date checks when saving and approving plans.

- Separated first-success billing period calculation from input validation.

- Separated preview layer property validation from geometry scaling.

- Separated image variant creation from asset processing and persistence.

- Separated LinkedIn HTTP failure classification from request execution.

- Separated X HTTP failure classification from request execution.

- Isolated social connection request validation from OAuth state setup.

- Named durable queue state access and its error boundary.

- Named and documented publication date filter parsing.

- Reused AI provider key validation in text-only and image module setup.

- Separated Instagram HTTP error classification from request execution.

- Separated X token response validation from token requests.

- Separated exact-key version collection from asset deletion.

- Separated Facebook text and photo request preparation from publication.

- Separated Facebook Page eligibility checks from pagination.

- Separated Instagram Page eligibility checks from pagination.

- Separated TikTok response envelope validation from network requests.

- Separated Pinterest response error classification from request handling.

- Separated post transition and edit rules from persistence updates.

- Clarified queue intent validation for identifiers, operation and schedule.

- Clarified brand input rules and separated website URL validation.

- Separated publication destination and scheduled time validation.

- Separated Pinterest publication input validation from provider calls.

- Clarified required and optional planning text validation.

- Separated individual planning item validation from document parsing.

- Isolated OAuth callback parameter validation before single-use state consumption.

- Separated X media upload and processing checks from post creation.

- Separated LinkedIn image validation and upload from post creation.

- Separated Redis address and numeric connection validation.

- Isolated TikTok consent and commercial disclosure checks.

- Isolated TikTok photo media validation from publication setup.

- Separated database and Supabase issuer startup configuration checks.

- Isolated Facebook response error classification from request handling.

- Documented asynchronous social-accounts error behavior.

- Documented asynchronous queues error behavior.

- Documented asynchronous instagram error behavior.

- Documented asynchronous storage error behavior.

- Documented asynchronous assets error behavior.

- Documented async test doubles for account.

- Documented async test doubles for social-accounts.

- Documented async test doubles for facebook-selection.

- Documented async test doubles for tiktok.

- Documented async test doubles for queues.

- Documented async test doubles for pinterest.

- Documented async test doubles for designs.

- Documented async test doubles for brands.

- Documented async test doubles for billing.

- Documented async test doubles for assets.

- Documented asynchronous storage mocks in asset integration tests.

- Documented x provider asynchronous error contracts.

- Documented tiktok provider asynchronous error contracts.

- Documented pinterest provider asynchronous error contracts.

- Documented linkedin provider asynchronous error contracts.

- Documented instagram provider asynchronous error contracts.

- Documented Facebook provider asynchronous error contracts.

- Clarified validation of provider permissions and account handles.

- Documented TikTok creator lookup async error behavior.

- Documented Pinterest board discovery async validation behavior.

- Documented asynchronous publication service error contracts.

- Documented asynchronous post service error behavior for DeepSource.

- Clarified post creation validation for platforms and reference assets.

- Documented asynchronous campaign validation contracts for DeepSource.

- Documented asynchronous brand service contracts for DeepSource analysis.

- Isolated validation of OAuth provider tokens and expiry before persistence.

- Separated queue job envelope validation from lease and handler execution.

- Separated brand kit color and font validation into named functions.

- Separated brand context list validation from free-text note validation.

- Clarified analytics date, timezone, snapshot and coverage validation.

- Documented OAuth token encryption, redirect validation and PKCE helpers.

- Isolated bounded original image reads in the asset processor.

- Separated editable design layer validation from document validation.

- Documented campaign input rules and separated platform list validation.

- Clarified pending publication handling in quota reservations.

- Clarified validation of immutable monthly billing consumption records.

- Clarified AI text input size checks independently from output schema validation.

- Isolated image generation request validation from asset loading and provider calls.

- Separated AI text request validation from provider invocation.

- Clarified asset upload validation with named filename and image property checks.

- Corrected the targeted pagination test exception for required undefined arguments.

- Corrected targeted DeepSource exceptions for Nest dynamic module declarations.

- Clarified publication destination validation and its error-only paths.

- Clarified identity webhook validation with separate envelope and email checks.

- Simplified account profile validation with named, documented checks while preserving existing errors.

- Removed redundant async wrappers where services directly return an existing asynchronous authorization operation.
- Separated post update validation into focused checks while preserving nullable fields and scheduling rules.
- Extracted design layer metadata validation while retaining the editable-layer contract.
- Split brand input validation into focused checks while preserving update and URL rules.
- Split generation request validation into focused checks while preserving editable-layer options and defaults.
- Simplified the social-account access callback while retaining its asynchronous contract.
- Separated publication destination-choice validation from scheduling input parsing.
- Clarified fixture and variable names in billing, publication, AI validation and TikTok tests.
- Clarified layer property and geometry names in the design preview renderer.
- Clarified identity webhook and TikTok URL validation variable names.
- Clarified intentionally pending and immediately resolved promises in AI and HTTP test fixtures.
- Declared ECMAScript module parsing for the identity relay's JavaScript files.
- Documented test-only analyzer exceptions where explicit undefined arguments exercise an API contract or satisfy mock typing.
- Added explicit persisted-job and cleanup-record assertions to asset integration tests before using their identifiers.
- Added explicit OAuth state and encrypted credential assertions in social-account integration tests.
- Asserted pagination cursors and account records explicitly in brand and campaign integration tests.
- Separated campaign creation and update validation into focused checks without changing input rules.
- Documented the module-scoped TypeScript exception for the global-declaration analyzer rule.
- Clarified boolean and timezone-validation expressions while preserving authorization, persistence and input-validation behavior.
- Validate required brand and campaign creation fields before persistence and retain a narrowed publication success time in quota calculations.
- Separated analytics query, snapshot, count and conflict validation from aggregation.
- Split layered design preview geometry and image, text and shape rendering into focused helpers.
- Set the JavaScript analyzer's documented high complexity threshold explicitly to focus reviews on high-risk functions.
- Refined DeepSource test and generated-file patterns and replaced credential-like configuration examples with an empty placeholder and per-run test values.
- Reused the validated queue job identifier across lease and completion operations without non-null assertions.
- Documented targeted DeepSource exceptions for framework-required NestJS module classes.
- Clarified invalid TikTok avatar handling and the malicious URL fixture used to test brand input validation.
- Extracted account, role authorization, brand, brand context, brand kit, campaign, post, planning, design, generation, publication, social account and asset persistence into feature-owned repositories while preserving transaction boundaries, row locks and job leases.
- Validate account timezones before persisting profile changes so future monthly quotas can use a valid calendar timezone.
- Allowed planned posts to omit their not-yet-selected content type and visual format as null; these values must be chosen before content generation or publication.
- Allowed selecting a planned post's content type and visual format during update before changing its status.
- Documented design ETag responses, `If-Match: "0"` for first creation and explicit 428/501 responses; layer-specific schemas and preview rendering remain to be completed.
- Corrected the brand kit input contract to omit server-managed fields and regenerated client types.
- Extended publication scheduling inputs with explicit Pinterest board and TikTok privacy, comment, promotional disclosure and consent choices; provider-side validation and delivery remain to be implemented.
- Added Pinterest board discovery and TikTok creator-info endpoints with brand and connected-account authorization, without exposing provider tokens.
- Added explicit Facebook Page selection using a short-lived user- and brand-bound continuation, with encrypted pending credentials and single-use confirmation; Meta token exchange compatibility and live verification remain outstanding.
- Added optional same-brand reference asset IDs to post creation and regenerated the TypeScript client.
- Corrected the brand context input contract so clients need not provide server-managed brand ID or update time; regenerated the TypeScript client.
- Reused locked brand authorization transactions for feature access, preventing concurrent archival or permission changes from bypassing context checks.

- Documented the Prisma 8 contract at `src/prisma/contract.prisma` and versioned migration packages under `migrations/app` with snapshots under `migrations/snapshots`, replacing the retired `migrations/prisma` layout.
- Updated the documented Vitest test filename conventions to `.test.ts`, `.integration-test.ts`, and `.e2e-test.ts`.

### Infrastructure

- Suppressed the empty-class false positive for the NestJS core module.
- Excluded generated migration packages from DeepSource analysis.
- Removed an unnecessary non-null assertion from the Prisma CLI configuration.
- Removed agent skill directories from version control and ignored local agent configuration.
- Added PostgreSQL CI checks for Prisma migration integrity, fresh installs, and upgrades from the target branch.
- Split unit, integration, and e2e test commands and added an application-module integration check.
- Added pull request policy checks, independent GitHub Actions test and quality jobs, Prettier pre-commit formatting, and DeepSource configuration.
- Required scopes on Conventional Commit pull request titles and tested client release rules so backend-only scopes never trigger a client release.
- Added Conventional Commit based private client releases on merged `preproduction`/`production` pull requests, plus GHCR backend image publishing. The preproduction npm dist-tag works before the production branch exists; production promotes versions to `latest`.
- Added deterministic Prettier formatting to generated SDK output and a CI check that generated sources match `API.yml`.
- Fixed release-policy tests to use the semantic-release analyzer's public API and configured parser support for breaking `!` headers.
- Fixed the PR policy workflow dependency setup and addressed DeepSource findings in release-policy tests.
- Fixed the merged-container validation checkout to fetch the merge commit's parent for changelog and title checks.
