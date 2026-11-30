# Post Creation and Publication Lifecycle

This document explains how the Next.js frontend and the NestJS backend cooperate from creating a post draft through publishing it to social networks. It reflects the current `API.yml` contract and the planned backend architecture. It is a frontend handoff, not a claim that every backend operation is already implemented.

## Responsibilities

| Component                                          | Responsibility                                                                                                                                                                                                                                                                    |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Next.js frontend**                               | Collects user input, edits copy and design, uploads files using temporary URLs, starts asynchronous operations, displays their progress, and lets the user schedule or cancel publication. It never talks directly to Redis, BullMQ, social network APIs, or storage credentials. |
| **NestJS API**                                     | Authenticates the user's Supabase JWT, checks brand access, validates requests, persists posts and publication records in Supabase Postgres, issues temporary Backblaze B2 upload URLs, and enqueues background work.                                                             |
| **BullMQ consumers inside the backend deployment** | Process queued work. The planned logical consumers are AI, Design, Assets, and Publishing. They can run in the same backend deployment; these names describe responsibilities, not separate frontend services.                                                                    |
| **Supabase Postgres**                              | Source of truth for business records and user-visible status: posts, designs, connected social accounts, generations, and publications.                                                                                                                                           |
| **Redis / BullMQ**                                 | Queue and execution runtime for background jobs, retries, and delayed execution. The frontend does not read or write Redis.                                                                                                                                                       |
| **Backblaze B2**                                   | Stores uploaded media and generated/exported assets. The browser uploads directly with a short-lived, file-scoped presigned URL returned by NestJS.                                                                                                                               |
| **Social platform APIs**                           | Receive publishing requests from the backend Publishing consumer. OAuth credentials remain on the backend.                                                                                                                                                                        |

## End-to-end flow

### 1. Prepare a draft

The frontend collects the brand, target platforms, post type, format, brief, and optionally a campaign or planned date. It creates the post through `POST /posts` (`createPost`). The API returns a `Post`, including its ID and current status.

The frontend can also load or update it with `GET /posts/{postId}` and `PATCH /posts/{postId}`. The draft is persisted in Postgres; it is not a BullMQ job yet.

### 2. Add reference or user-provided media (optional)

For each file, the frontend:

1. Calls `POST /brands/{brandId}/assets` (`requestAssetUpload`) with its filename, MIME type, size, and asset type.
2. Uploads the bytes directly to the returned `uploadUrl` using the returned HTTP method and headers. The URL is short-lived and scoped to that upload.
3. Calls `POST /brands/{brandId}/assets/{assetId}/complete-upload` (`completeAssetUpload`).

The API accepts the completion request with `202`. The Assets consumer then validates/processes the file, creates derivatives such as thumbnails, stores the media and metadata, and makes the resulting asset available to the post workflow. The frontend should use the API's asset metadata and URLs; it should not construct B2 paths itself.

The post contract includes `referenceAssetIds` on create/generation requests. The design document can also contain layers referring to assets. The precise association of final rendered assets with a post should follow the API response rather than guessed storage conventions.

### 3. Generate copy or visuals (optional, asynchronous)

The frontend starts or reruns generation with `POST /posts/{postId}/generations` (`generatePost`). It sends a `scope` such as `FULL_CONTENT`, `COPY`, `DESIGN`, `IMAGE`, `ILLUSTRATIONS`, `TYPOGRAPHY`, `EFFECTS`, `LAYOUT`, or `QUALITY_REPAIR`. It may also provide instructions, reference asset IDs, a target layer, candidate count, and whether approved layers should be preserved.

The API responds with `202 Accepted` and a `GenerationAccepted` containing `generationId`, `status`, and `statusUrl`. This means the work was accepted, not that the content is ready. The frontend should show a pending/progress state and poll `GET /generations/{generationId}` (or use `statusUrl`) until a terminal status:

- `COMPLETED`: display the returned generation and refreshed post/design data.
- `FAILED`: show the safe error message and offer a retry when appropriate (`error.retryable`).
- `CANCELLED`: stop the progress UI.
- `CANCELLATION_REQUESTED`: show that cancellation is still in progress.

The `Generation` response includes overall `progress`, `currentStage`, stage statuses/progress, timestamps, optional `resultPost`, and optional `error`. Stages include brief analysis, copywriting, image generation, art direction, composition, rendering, quality check, and finalization. The frontend should render progress from these fields instead of assuming fixed durations or hard-coding a particular consumer sequence.

The planned backend flow is: NestJS persists a generation record, enqueues a job, and consumers perform the required steps. The AI consumer creates copy/art direction or raw generated images; Assets processes and stores image files; Design composes editable layers and renders output. NestJS updates the persisted generation state as work progresses. The actual job payloads and consumer implementation are backend details.

Cancellation is requested through `POST /generations/{generationId}/cancel`. Because work may already be running at an external provider, a `202` response is not proof that cancellation has completed; continue reading the generation status.

### 4. Review and edit the post

The frontend loads and saves the post design through:

- `GET /posts/{postId}/design` (`getPostDesign`)
- `PUT /posts/{postId}/design` (`savePostDesign`)
- `POST /posts/{postId}/design/preview` (`renderDesignPreview`)

Saving a design uses the `If-Match` header when supplied by the API and handles `412 Precondition Failed` as a concurrent-edit conflict. Preview rendering is asynchronous and returns a generation resource; poll it like other generation work.

The frontend lets the user review and edit caption, hashtags, call to action, title, and design. It can update supported post fields using `PATCH /posts/{postId}`. The `PostStatus` contract includes `DRAFT`, `IN_REVIEW`, `APPROVED`, and other lifecycle values; the update request permits selected transitions. The exact business rules for which statuses are publishable must be enforced by the backend and clarified in the API contract.

### 5. Connect and select social accounts

The frontend loads brand accounts with `GET /social-accounts?brandId=...` (`listSocialAccounts`). If the desired account is not connected, it starts OAuth with `POST /social-accounts/connect` and redirects the user to the returned `authorizationUrl`. OAuth secrets and tokens are handled by NestJS, not by the browser.

Before scheduling, the frontend should let the user select one or more connected social account IDs. The API's publication request is account-based: one request may target multiple accounts, and the backend creates/returns publication records for the selected destinations.

### 6. Schedule or publish now

The frontend calls `POST /posts/{postId}/publications` (`schedulePostPublication`) with:

```json
{
  "socialAccountIds": ["<social-account-id>"],
  "scheduledAt": "2030-05-20T14:30:00Z",
  "captionOverride": "Optional caption for this publication"
}
```

`scheduledAt` is an ISO date-time. The contract says to set it to the current time for immediate publication. The endpoint responds with `202 Accepted` and one `Publication` resource per selected social account. Treat this as accepted/scheduled work, not confirmation that the social network has published it. All destinations use the same approved post content and media in v1.

The request is all-or-nothing. The post must be generated and approved, and every selected account must belong to the post's brand and be connected. If one selected account is invalid or disconnected, the API returns `409 Conflict`, identifies the affected account(s), and creates no publication records or jobs. The frontend should keep the user's form values, let them reconnect the account, and resubmit without making them fill out the form again.

The backend validates the post and selected accounts, persists publication state in Postgres, and enqueues work in BullMQ. Redis delayed jobs can trigger work near the requested time, but exact-to-the-second execution is not guaranteed. The Publishing consumer then calls the relevant platform adapter, records success or failure in Postgres, and stores the remote permalink when available. Retry behavior must be idempotent so a retried job does not create duplicate posts on a platform.

For immediate publication, the same asynchronous flow applies; the job is queued to run as soon as available.

### 7. Track, cancel, or retry

The frontend can:

- List publications with `GET /publications?brandId=...`, optionally filtering by status and date range.
- Refresh one publication with `GET /publications/{publicationId}`.
- Show `SCHEDULED`, `QUEUED`, `PUBLISHING`, `PUBLISHED`, `FAILED`, or `CANCELLED` as returned by the API.
- Display `publishedAt`, `permalink`, and `error` when present.
- Cancel a scheduled publication with `DELETE /publications/{publicationId}`. The contract allows cancellation only while it is scheduled and has not yet been dispatched; a successful `204` has no response body.
- Retry a failed publication with `POST /publications/{publicationId}/retry`. This creates a new publication for the same post and account, links it to the failed attempt, and leaves the failed record visible and unchanged.

The frontend should not infer publication success from a completed BullMQ job or from the original `202`. The API's publication record is the user-visible source of truth.

The v1 API does not provide server-sent events (SSE). The frontend can poll generation and active publication status every few seconds, stopping when the status is final. A publication scheduled for later does not need continuous polling; refresh when the user returns to the screen or near its scheduled time.

## Publication rules in v1

- One publication record is returned for each selected social account. Each record has its own status; a result for one network does not determine another network's result.
- The same post content and media are used for all selected networks. Per-network variants are out of scope for v1.
- Scheduling requires an approved, generated post and connected selected accounts. If any selected account is invalid, the entire request is rejected and no publication is created. The frontend retains the form so the user can reconnect and resubmit.
- Retrying a failed publication creates a separate record and keeps the previous failure visible.
- Status updates use polling; the v1 API has no SSE endpoint.

## Frontend interaction summary

```text
Next.js browser
  ├─ REST + Supabase JWT ───────────────> NestJS API
  ├─ file bytes + short-lived URL ──────> Backblaze B2
  └─ poll generation/publication status <─ NestJS API

NestJS API
  ├─ business records and statuses ─────> Supabase Postgres
  ├─ background jobs ───────────────────> BullMQ / Redis
  └─ OAuth and publish calls <──────────> Social platform APIs

BullMQ consumers in the backend deployment
  ├─ AI: copy, art direction, raw image generation
  ├─ Assets: validate, transform, store media
  ├─ Design: compose layers and render output
  └─ Publishing: publish at the requested time
```

## API operations referenced

`createPost`, `getPost`, `updatePost`, `requestAssetUpload`, `completeAssetUpload`, `generatePost`, `getGeneration`, `cancelGeneration`, `getPostDesign`, `savePostDesign`, `renderDesignPreview`, `listSocialAccounts`, `startSocialAccountConnection`, `schedulePostPublication`, `listPublications`, `getPublication`, `cancelScheduledPublication`, and `retryPublication`.
