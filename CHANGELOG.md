# Changelog

Notable changes to the PostPilotR backend are recorded here. Entries are added under `Unreleased` for every substantive codebase change, including bug fixes, features, tests, infrastructure, documentation, and maintenance. Client release versions and release notes are generated from Conventional Commits by semantic-release.

## Unreleased

### Added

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
